
import os
from functools import wraps

from flask import (
    Flask,
    request,
    jsonify,
    render_template,
    redirect,
    url_for,
    flash,
    session
)

from flask_sqlalchemy import SQLAlchemy

from flask_login import (
    LoginManager,
    UserMixin,
    login_user,
    logout_user,
    current_user
)

from werkzeug.security import (
    generate_password_hash,
    check_password_hash
)

from google import genai
from gradio_client import Client


# ==================================================
# FLASK APPLICATION
# ==================================================

app = Flask(__name__)

app.config["MAX_CONTENT_LENGTH"] = 1 * 1024 * 1024

app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY")

database_url = os.environ.get("DATABASE_URL")

if not app.config["SECRET_KEY"]:
    raise RuntimeError("SECRET_KEY is missing in Render.")

if not database_url:
    raise RuntimeError("DATABASE_URL is missing in Render.")

# PostgreSQL driver configuration
if database_url.startswith("postgres://"):
    database_url = database_url.replace(
        "postgres://",
        "postgresql+psycopg://",
        1
    )

elif database_url.startswith("postgresql://"):
    database_url = database_url.replace(
        "postgresql://",
        "postgresql+psycopg://",
        1
    )

app.config["SQLALCHEMY_DATABASE_URI"] = database_url
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False

app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
app.config["SESSION_COOKIE_SECURE"] = True

db = SQLAlchemy(app)


# ==================================================
# LOGIN CONFIGURATION
# ==================================================

login_manager = LoginManager()
login_manager.init_app(app)

login_manager.login_view = "login"
login_manager.login_message = "Please log in to continue."


# ==================================================
# LOGIN OR GUEST ACCESS DECORATOR
# ==================================================

def access_required(view):
    """Allow authenticated users and temporary guest sessions."""
    @wraps(view)
    def wrapped(*args, **kwargs):
        if current_user.is_authenticated or session.get("guest"):
            return view(*args, **kwargs)

        if request.path.startswith("/api/"):
            return jsonify({
                "success": False,
                "error": "Please log in or continue as guest."
            }), 401

        return redirect(url_for("login"))

    return wrapped


# ==================================================
# API CONFIGURATION
# ==================================================

HF_SPACE_ID = os.getenv(
    "HF_SPACE_ID",
    "Shrivatsanaik7/llmlingua-v4-api"
)

HF_SPACE_API_NAME = os.getenv(
    "HF_SPACE_API_NAME",
    "/compress"
)

HF_TOKEN = os.getenv("HF_TOKEN")

SPACE_APP_API_KEY = os.getenv("SPACE_APP_API_KEY")

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

GEMINI_MODEL = os.getenv(
    "GEMINI_MODEL",
    "gemini-3.5-flash-lite"
)

MAX_PROMPT_CHARS = int(
    os.getenv("MAX_PROMPT_CHARS", "20000")
)

GEMINI_TIMEOUT_MS = int(
    os.getenv("GEMINI_TIMEOUT_MS", "45000")
)


# ==================================================
# GEMINI CLIENT
# ==================================================

gemini_client = (
    genai.Client(api_key=GEMINI_API_KEY)
    if GEMINI_API_KEY
    else None
)


# ==================================================
# USER DATABASE MODEL
# ==================================================

class User(UserMixin, db.Model):

    id = db.Column(
        db.Integer,
        primary_key=True
    )

    name = db.Column(
        db.String(100),
        nullable=False
    )

    email = db.Column(
        db.String(150),
        unique=True,
        nullable=False,
        index=True
    )

    password_hash = db.Column(
        db.String(256),
        nullable=False
    )

    def set_password(self, password):
        self.password_hash = generate_password_hash(password)

    def check_password(self, password):
        return check_password_hash(
            self.password_hash,
            password
        )


@login_manager.user_loader
def load_user(user_id):
    return db.session.get(User, int(user_id))


# Create database tables
with app.app_context():
    db.create_all()


# ==================================================
# COMMON HELPERS
# ==================================================

def json_error(message, status=400):
    return jsonify({
        "success": False,
        "error": message
    }), status


def read_prompt_payload():

    data = request.get_json(silent=True) or {}

    if not isinstance(data, dict):
        raise ValueError("Invalid request format.")

    prompt = data.get("prompt", "")

    if not isinstance(prompt, str):
        raise ValueError("Prompt must be text.")

    prompt = prompt.strip()

    if not prompt:
        raise ValueError("Please enter a prompt.")

    if len(prompt) > MAX_PROMPT_CHARS:
        raise ValueError(
            f"Prompt is too long. Maximum is {MAX_PROMPT_CHARS:,} characters."
        )

    return data, prompt


# ==================================================
# GEMINI GENERATION HELPER
# ==================================================

def generate_with_gemini(instruction, max_output_tokens=700):

    if not gemini_client:
        raise RuntimeError(
            "Gemini API key is not configured in Render."
        )

    response = gemini_client.interactions.create(
        model=GEMINI_MODEL,
        input=instruction,
        generation_config={
            "thinking_level": "low",
            "max_output_tokens": max_output_tokens
        },
        timeout=GEMINI_TIMEOUT_MS,
        automatic_continuation=False
    )

    result = (
        getattr(response, "output_text", None) or ""
    ).strip()

    if not result:
        raise RuntimeError(
            "Gemini returned an empty response."
        )

    return result


# ==================================================
# GEMINI ERROR HANDLER
# ==================================================

def gemini_error_response(exc):

    message = str(exc)
    lowered = message.lower()

    app.logger.exception("Gemini request failed.")

    if "503" in message or "unavailable" in lowered:
        return json_error(
            "Gemini is temporarily busy. Please try again.",
            503
        )

    if (
        "429" in message
        or "resource_exhausted" in lowered
        or "quota" in lowered
    ):
        return json_error(
            "Gemini API quota exceeded. Check your Google AI Studio quota.",
            429
        )

    if "timeout" in lowered or "timed out" in lowered:
        return json_error(
            "Gemini took too long to respond. Please try again.",
            504
        )

    return json_error(message, 500)


# ==================================================
# USER REGISTRATION
# ==================================================

@app.route("/register", methods=["GET", "POST"])
def register():

    if current_user.is_authenticated:
        return redirect(url_for("workspace"))

    if request.method == "POST":

        name = request.form.get("name", "").strip()
        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password", "")

        if not name or not email or not password:
            flash("Please complete all fields.")
            return redirect(url_for("register"))

        if len(name) > 100 or len(email) > 150:
            flash("Name or email is too long.")
            return redirect(url_for("register"))

        if "@" not in email or "." not in email:
            flash("Enter a valid email address.")
            return redirect(url_for("register"))

        if len(password) < 8:
            flash("Password must contain at least 8 characters.")
            return redirect(url_for("register"))

        existing_user = User.query.filter_by(
            email=email
        ).first()

        if existing_user:
            flash("An account with this email already exists.")
            return redirect(url_for("register"))

        user = User(
            name=name,
            email=email
        )

        user.set_password(password)

        db.session.add(user)
        db.session.commit()

        login_user(user)

        return redirect(url_for("workspace"))

    return render_template("register.html")


# ==================================================
# USER LOGIN
# ==================================================

@app.route("/login", methods=["GET", "POST"])
def login():

    if current_user.is_authenticated:
        return redirect(url_for("workspace"))

    if request.method == "POST":

        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password", "")

        user = User.query.filter_by(
            email=email
        ).first()

        if user and user.check_password(password):
            login_user(user)
            return redirect(url_for("workspace"))

        flash("Incorrect email or password.")

    return render_template("login.html")


# ==================================================
# USER LOGOUT
# ==================================================

@app.route("/logout", methods=["POST"])
def logout():

    if current_user.is_authenticated:
        logout_user()

    session.pop("guest", None)
    return redirect(url_for("home"))


# ==================================================
# UNAUTHORIZED REQUEST HANDLER
# ==================================================

@login_manager.unauthorized_handler
def unauthorized():

    if request.path.startswith("/api/"):
        return jsonify({
            "success": False,
            "error": "Please log in to use this feature."
        }), 401

    return redirect(url_for("login"))


# ==================================================
# ADMIN ACCESS CONFIGURATION
# ==================================================

ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "").strip().lower()


def admin_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):

        # Must be logged in
        if not current_user.is_authenticated:
            return redirect(url_for("login"))

        # Must match configured admin email
        if (
            not ADMIN_EMAIL
            or current_user.email.lower() != ADMIN_EMAIL
        ):
            return "Access Denied: Admin only.", 403

        return view(*args, **kwargs)

    return wrapped


# ==================================================
# ADMIN DASHBOARD
# ==================================================

@app.route("/admin")
@admin_required
def admin_dashboard():

    users = User.query.order_by(
        User.id.desc()
    ).all()

    return render_template(
        "admin.html",
        users=users
    )


# ==================================================
# ADMIN DELETE USER
# ==================================================
@app.route("/admin/delete/<int:user_id>", methods=["POST"])
@admin_required
def admin_delete_user(user_id):

    user = db.session.get(User, user_id)

    if not user:
        flash("User not found.")
        return redirect(url_for("admin_dashboard"))

    if user.email.lower() == ADMIN_EMAIL:
        flash("You cannot delete the admin account.")
        return redirect(url_for("admin_dashboard"))

    db.session.delete(user)
    db.session.commit()

    flash("User deleted successfully.")

    return redirect(url_for("admin_dashboard"))
# PUBLIC LANDING PAGE
# ==================================================

@app.route("/")
def home():
    return render_template("landing.html")


# ==================================================
# GUEST ACCESS
# ==================================================

@app.route("/guest")
def guest():
    if current_user.is_authenticated:
        return redirect(url_for("workspace"))

    session["guest"] = True
    return redirect(url_for("workspace"))


# ==================================================
# PROTECTED WORKSPACE
# ==================================================

@app.route("/workspace")
@access_required
def workspace():
    return render_template("index.html")


# ==================================================
# GEMINI PROMPT COMPLETION
# ==================================================

@app.route("/api/complete", methods=["POST"])
@access_required
def complete_prompt():

    try:

        _, prompt = read_prompt_payload()

        instruction = f"""
You are an expert AI prompt engineer.

Transform the user's short project idea into
a clear, technically useful and implementation-ready
prompt for an AI coding assistant.

Include these sections when relevant:

1. PROJECT OVERVIEW
2. OBJECTIVES
3. FUNCTIONAL REQUIREMENTS
4. TECHNICAL REQUIREMENTS
5. TECHNOLOGIES
6. IMPLEMENTATION STEPS
7. EXPECTED OUTPUT
8. CONSTRAINTS

LENGTH REQUIREMENTS:

- Keep the completed prompt concise.
- Aim for fewer than 400 tokens.
- Do not exceed 450 generated tokens.
- Preserve the original intention.
- Preserve technical terms, numbers and constraints.
- Do not invent unsupported requirements.
- Prefer concrete requirements over explanations.

Return only the completed prompt.

USER'S PROJECT IDEA:

{prompt}
"""

        app.logger.info(
            "Starting Gemini prompt completion."
        )

        completed_prompt = generate_with_gemini(
            instruction,
            max_output_tokens=450
        )

        app.logger.info(
            "Gemini prompt completion succeeded."
        )

        return jsonify({
            "success": True,
            "completed_prompt": completed_prompt,
            "model": GEMINI_MODEL
        })

    except ValueError as exc:
        return json_error(str(exc), 400)

    except Exception as exc:
        return gemini_error_response(exc)


# ==================================================
# AI PROMPT TOOLKIT
# ==================================================

@app.route("/api/prompt-tools", methods=["POST"])
@access_required
def prompt_tools():

    try:

        data, prompt = read_prompt_payload()

        action = data.get("action", "")
        language = data.get("language", "English")

        allowed_actions = {
            "improve",
            "shorten",
            "fit",
            "translate",
            "variations"
        }

        if action not in allowed_actions:
            return json_error(
                "Unsupported prompt tool action.",
                400
            )

        # PROMPT IMPROVER
        if action == "improve":

            instruction = f"""
You are an expert prompt engineer.

Improve the following prompt without changing
its original intention.

Improve:
- Clarity
- Specificity
- Technical accuracy
- Structure
- Instructions

Preserve:
- Technical terms
- Numbers
- Conditions
- Negations
- Constraints
- Named tools
- Required outputs

Do not invent unsupported requirements.

Return only the improved prompt.

SOURCE PROMPT:

{prompt}
"""

            max_tokens = 650

        # PROMPT SHORTENER
        elif action == "shorten":

            instruction = f"""
You are a precision prompt editor.

Shorten the following prompt.

Remove:
- Repetition
- Filler words
- Unnecessary explanations
- Redundant instructions

Preserve:
- Original intention
- Technical terminology
- Numbers
- Conditions
- Negations
- Constraints
- Input/output expectations
- Important requirements

Do not change the meaning.

Return only the shortened prompt.

SOURCE PROMPT:

{prompt}
"""

            max_tokens = 500

        # AUTO-FIT TO V4
        elif action == "fit":

            instruction = f"""
You are a precision prompt editor preparing
input for an AI model with a strict 512-token limit.

Rewrite the source prompt so that it is concise
and suitable for LLMLingua V4.

IMPORTANT:

- Target approximately 250-300 tokens.
- Generate no more than 320 output tokens.
- Preserve the original objective.
- Preserve important technical terminology.
- Preserve numbers and measurements.
- Preserve conditions and negations.
- Preserve essential constraints.
- Preserve expected outputs.
- Remove repetition and filler.
- Combine related requirements.
- Do not invent new features.
- Do not remove important instructions.
- Do not claim an exact token count.

Return only the rewritten prompt.

SOURCE PROMPT:

{prompt}
"""

            max_tokens = 320

        # PROMPT TRANSLATOR
        elif action == "translate":

            if (
                not isinstance(language, str)
                or not language.strip()
                or len(language) > 60
            ):
                return json_error(
                    "Choose a valid target language.",
                    400
                )

            instruction = f"""
Translate the following prompt into {language.strip()}.

Preserve:
- Original meaning
- Formatting
- Technical terminology
- Code identifiers
- Product names
- Numbers
- Conditions
- Constraints
- Negations

Do not translate programming keywords
or library names unnecessarily.

Do not add explanations.

Return only the translated prompt.

SOURCE PROMPT:

{prompt}
"""

            max_tokens = 900

        # PROMPT VARIATIONS
        else:

            instruction = f"""
Generate exactly THREE different versions
of the following prompt.

VERSION 1:
Clear and concise.

VERSION 2:
Detailed and technical.

VERSION 3:
Structured and implementation-focused.

All versions must preserve:
- Original goal
- Facts
- Technical terms
- Numbers
- Constraints
- Negations
- Requirements

Do not invent unsupported features.

Separate the versions using this exact separator
on a line by itself:

[[PROMPT_VARIATION]]

Return only the three prompts.

SOURCE PROMPT:

{prompt}
"""

            max_tokens = 1200

        # GEMINI GENERATION
        app.logger.info(
            "Starting prompt tool: %s",
            action
        )

        result = generate_with_gemini(
            instruction,
            max_output_tokens=max_tokens
        )

        return jsonify({
            "success": True,
            "action": action,
            "result": result,
            "model": GEMINI_MODEL
        })

    except ValueError as exc:
        return json_error(str(exc), 400)

    except Exception as exc:
        return gemini_error_response(exc)


# ==================================================
# LLMLINGUA V4 COMPRESSION
# ==================================================

@app.route("/api/compress", methods=["POST"])
@access_required
def compress_prompt():

    try:

        data, prompt = read_prompt_payload()

        target_reduction = data.get(
            "target_reduction",
            30
        )

        if not SPACE_APP_API_KEY:
            return json_error(
                "Hugging Face Space API key is missing in Render.",
                500
            )

        try:
            target_reduction = int(target_reduction)

        except (TypeError, ValueError):
            return json_error(
                "Compression level must be a number.",
                400
            )

        if target_reduction not in [20, 30, 40, 50, 60]:
            return json_error(
                "Invalid compression percentage.",
                400
            )

        # Connect to existing Hugging Face Space
        client = Client(
            HF_SPACE_ID,
            hf_token=HF_TOKEN
        )

        # Preserve existing API argument order:
        # API key, prompt, target reduction.
        result = client.predict(
            SPACE_APP_API_KEY,
            prompt,
            target_reduction,
            api_name=HF_SPACE_API_NAME
        )

        app.logger.info(
            "Hugging Face response received: %s",
            str(result)[:1500]
        )

        # Detect known error envelopes.
        if isinstance(result, dict):

            nested = result.get("data")

            if result.get("success") is False:
                return json_error(
                    result.get(
                        "error",
                        "LLMLingua V4 compression failed."
                    ),
                    400
                )

            if (
                isinstance(nested, dict)
                and nested.get("success") is False
            ):
                return json_error(
                    nested.get(
                        "error",
                        "LLMLingua V4 compression failed."
                    ),
                    400
                )

        return jsonify({
            "success": True,
            "data": result
        })

    except ValueError as exc:
        return json_error(str(exc), 400)

    except Exception as exc:

        app.logger.exception(
            "V4 compression error."
        )

        return json_error(str(exc), 500)


# ==================================================
# HEALTH CHECK
# ==================================================

@app.route("/health")
def health():

    return jsonify({
        "status": "running",
        "gemini": bool(gemini_client),
        "compressor": bool(SPACE_APP_API_KEY),
        "gemini_model": GEMINI_MODEL
    })


# ==================================================
# RUN APPLICATION
# ==================================================

if __name__ == "__main__":

    app.run(
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 5000)),
        debug=False
    )
