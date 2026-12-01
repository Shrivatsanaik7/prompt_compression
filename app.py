import os
from functools import wraps
from flask import Flask, request, jsonify, render_template, session, redirect, url_for
from werkzeug.security import generate_password_hash, check_password_hash
from google import genai
from gradio_client import Client
from flask_sqlalchemy import SQLAlchemy
from flask_wtf.csrf import CSRFProtect
from dotenv import load_dotenv
load_dotenv()
app = Flask(__name__)
app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY") or os.urandom(32)
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
app.config["MAX_CONTENT_LENGTH"] = 1 * 1024 * 1024

# Database Configuration
os.makedirs(app.instance_path, exist_ok=True)

app.config["SQLALCHEMY_DATABASE_URI"] = "sqlite:///users.db"
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
csrf = CSRFProtect(app)

db = SQLAlchemy(app)
# User Model
class User(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    email = db.Column(db.String(120), unique=True, nullable=False)
    password_hash = db.Column(db.String(256), nullable=False)
with app.app_context():
    db.create_all()
# ==================================================
# CONFIGURATION
# ==================================================

# Hugging Face

HF_SPACE_ID = os.getenv(
    "HF_SPACE_ID",
    "Shrivatsanaik7/llmlingua-v4-api"
)

HF_SPACE_API_NAME = os.getenv(
    "HF_SPACE_API_NAME",
    "/compress"
)

HF_TOKEN = os.getenv("HF_TOKEN")



# Gemini

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
print("Gemini API key loaded:", bool(GEMINI_API_KEY))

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
# COMMON HELPERS
# ==================================================

def json_error(message, status=400):

    return jsonify({
        "success": False,
        "error": message
    }), status



def login_required_api(view):
    @wraps(view)
    def wrapped_view(*args, **kwargs):
        if "user_id" not in session:
            return json_error("Please log in first.", 401)
        return view(*args, **kwargs)
    return wrapped_view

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

def generate_with_gemini(
    instruction,
    max_output_tokens=700
):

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
        getattr(response, "output_text", None)
        or ""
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

    app.logger.exception(
        "Gemini request failed."
    )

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

    if request.method == "POST":

        name = request.form.get("name", "").strip()
        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password", "")

        if not name or not email or not password:
            return "All fields are required.", 400

        if User.query.filter_by(email=email).first():
            return "Email already registered.", 409

        user = User(
            name=name,
            email=email,
            password_hash=generate_password_hash(password)
        )

        db.session.add(user)
        db.session.commit()

        return "Registration successful!"

    return render_template("register.html")
# ==================================================
# USER LOGIN
# ==================================================

@app.route("/login", methods=["GET", "POST"])
def login():

    if request.method == "POST":

        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password", "")

        user = User.query.filter_by(email=email).first()

        if user and check_password_hash(user.password_hash, password):

            session.clear()
            session["user_id"] = user.id

            return redirect(url_for("home"))

        return "Invalid email or password.", 401

    return render_template("login.html")
# ==================================================
# HOME PAGE
# ==================================================

@app.route("/")
def home():
    if "user_id" not in session:
        return redirect(url_for("login"))

    return render_template("index.html")
# USER LOGOUT
@app.route("/logout")
def logout():
    session.clear()
    return redirect(url_for("login"))
# ==================================================
# EXISTING GEMINI PROMPT COMPLETION
# ==================================================

@app.route("/api/complete", methods=["POST"])
@login_required_api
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
@login_required_api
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


        # ------------------------------------------
        # PROMPT IMPROVER
        # ------------------------------------------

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


        # ------------------------------------------
        # PROMPT SHORTENER
        # ------------------------------------------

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


        # ------------------------------------------
        # AUTO-FIT TO V4
        # ------------------------------------------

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


        # ------------------------------------------
        # PROMPT TRANSLATOR
        # ------------------------------------------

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


        # ------------------------------------------
        # PROMPT VARIATIONS
        # ------------------------------------------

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


        # ------------------------------------------
        # GEMINI GENERATION
        # ------------------------------------------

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
# EXISTING LLMLINGUA V4 COMPRESSION
# ==================================================

@app.route("/api/compress", methods=["POST"])
@login_required_api
def compress_prompt():

    try:

        data, prompt = read_prompt_payload()

        target_reduction = data.get(
            "target_reduction",
            30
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


        # Existing API argument order is preserved:
        # API key, prompt, target reduction.

        result = client.predict(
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
