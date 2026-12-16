import os

from flask import Flask, jsonify, request

app = Flask(__name__)


@app.get("/health")
def health():
    return jsonify({"status": "ok", "service": "local-ai"})


@app.post("/api/assistant")
def assistant():
    data = request.get_json(silent=True) or {}
    prompt = data.get("prompt")
    if not isinstance(prompt, str) or not prompt.strip():
        return jsonify({"error": "Prompt is required."}), 400

    return jsonify(
        {
            "reply": (
                "Your local AI service is connected. Add an on-device model "
                "to ai-service/app.py to generate answers for: "
                f"{prompt.strip()}"
            )
        }
    )


if __name__ == "__main__":
    app.run(
        host=os.environ.get("AI_HOST", "127.0.0.1"),
        port=int(os.environ.get("AI_PORT", "5001")),
        debug=os.environ.get("FLASK_DEBUG", "false").lower() == "true",
    )
