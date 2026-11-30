import os

from flask import Flask, request, jsonify, render_template
from google import genai
from gradio_client import Client


app = Flask(__name__)


# ==========================================
# CONFIGURATION
# ==========================================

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

SPACE_APP_API_KEY = os.getenv("SPACE_APP_API_KEY")


# Gemini

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

GEMINI_MODEL = "gemini-3.5-flash-lite"


# ==========================================
# GEMINI CLIENT
# ==========================================

gemini_client = None

if GEMINI_API_KEY:

    gemini_client = genai.Client(
        api_key=GEMINI_API_KEY
    )


# ==========================================
# HOME PAGE
# ==========================================

@app.route("/")
def home():

    return render_template("index.html")


# ==========================================
# GEMINI PROMPT COMPLETION
# ==========================================

@app.route("/api/complete", methods=["POST"])
def complete_prompt():

    try:

        data = request.get_json(silent=True) or {}

        prompt = data.get("prompt", "").strip()

        if not prompt:

            return jsonify({
                "success": False,
                "error": "Please enter your project idea."
            }), 400

        if not gemini_client:

            return jsonify({
                "success": False,
                "error": "Gemini API key is missing in Render."
            }), 500


        # ==================================
        # PROMPT ENGINEERING INSTRUCTIONS
        # ==================================

        instruction = f"""
You are an expert AI prompt engineer.

Transform the user's short project idea into a
professional, technically useful implementation prompt.

IMPORTANT LENGTH RESTRICTIONS:

- The completed prompt MUST be concise.
- Keep the output below 250 words.
- Aim for fewer than 400 tokens.
- Never exceed 450 generated tokens.
- Avoid lengthy explanations.
- Avoid repetition.
- Use short, clear technical requirements.
- Preserve the original project intention.
- Do not invent unsupported requirements.

STRUCTURE:

1. PROJECT OVERVIEW
Briefly describe the project.

2. OBJECTIVES
List the main goals.

3. FUNCTIONAL REQUIREMENTS
Describe essential features.

4. TECHNICAL REQUIREMENTS
Mention relevant algorithms and architecture.

5. TECHNOLOGIES
Specify programming languages, frameworks and libraries.

6. IMPLEMENTATION STEPS
Give concise development steps.

7. EXPECTED OUTPUT
Describe the final result.

8. CONSTRAINTS
Mention important limitations and edge cases.

IMPORTANT:

The final prompt will be processed by another AI model
with a strict 512-token input limit.

Prioritize essential technical information over verbosity.

Return ONLY the completed prompt.

USER PROJECT IDEA:

{prompt}
"""


        # ==================================
        # GEMINI GENERATION
        # ==================================

        app.logger.info("Starting Gemini generation.")

        response = gemini_client.interactions.create(

            model=GEMINI_MODEL,

            input=instruction,

            generation_config={
                "thinking_level": "low",
                "max_output_tokens": 450
            },

            timeout=45000,

            automatic_continuation=False

        )


        completed_prompt = response.output_text

        if not completed_prompt:

            raise Exception(
                "Gemini returned an empty response."
            )


        app.logger.info("Gemini generation successful.")


        return jsonify({

            "success": True,

            "completed_prompt": completed_prompt,

            "model": GEMINI_MODEL

        })


    except Exception as e:

        app.logger.exception("Gemini error.")

        return jsonify({

            "success": False,

            "error": str(e)

        }), 500


# ==========================================
# LLMLINGUA V4 COMPRESSION
# ==========================================

@app.route("/api/compress", methods=["POST"])
def compress_prompt():

    try:

        data = request.get_json(silent=True) or {}

        prompt = data.get("prompt", "").strip()

        target_reduction = data.get(
            "target_reduction",
            30
        )


        if not prompt:

            return jsonify({

                "success": False,

                "error": "Please enter a prompt."

            }), 400


        if not SPACE_APP_API_KEY:

            return jsonify({

                "success": False,

                "error": "Hugging Face Space API key is missing."

            }), 500


        target_reduction = int(target_reduction)


        if target_reduction not in [20, 30, 40, 50, 60]:

            return jsonify({

                "success": False,

                "error": "Invalid compression percentage."

            }), 400


        # ==================================
        # CONNECT TO HUGGING FACE
        # ==================================

        client = Client(

            HF_SPACE_ID,

            hf_token=HF_TOKEN

        )


        # ==================================
        # CALL V4 MODEL
        # ==================================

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


        # ==================================
        # CHECK GRADIO ERROR RESPONSE
        # ==================================

        if isinstance(result, dict):

            if result.get("success") is False:

                return jsonify({

                    "success": False,

                    "error": result.get(
                        "error",
                        "LLMLingua V4 compression failed."
                    )

                }), 400


            # Check nested Gradio responses

            nested = result.get("data")

            if isinstance(nested, dict):

                if nested.get("success") is False:

                    return jsonify({

                        "success": False,

                        "error": nested.get(
                            "error",
                            "LLMLingua V4 compression failed."
                        )

                    }), 400


        # ==================================
        # RETURN SUCCESSFUL RESPONSE
        # ==================================

        return jsonify({

            "success": True,

            "data": result

        })


    except Exception as e:

        app.logger.exception("V4 compression error.")

        return jsonify({

            "success": False,

            "error": str(e)

        }), 500


# ==========================================
# HEALTH CHECK
# ==========================================

@app.route("/health")
def health():

    return jsonify({

        "status": "running",

        "gemini": bool(gemini_client),

        "compressor": bool(SPACE_APP_API_KEY)

    })


# ==========================================
# RUN APPLICATION
# ==========================================

if __name__ == "__main__":

    app.run(

        host="0.0.0.0",

        port=int(os.environ.get("PORT", 5000)),

        debug=False

    )
