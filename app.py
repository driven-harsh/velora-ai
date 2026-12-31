import os
import json
import re
import urllib.request
import urllib.error

from flask import Flask, request, jsonify, Response, stream_with_context
from flask_cors import CORS
from ddgs import DDGS

app = Flask(__name__)
CORS(app)

GROQ_API_KEY = os.environ.get("GROQ_API_KEY", "").strip()
GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
MODEL = os.environ.get("GROQ_MODEL", "openai/gpt-oss-120b")

SYSTEM_PROMPT = """
You are VELORA AI, a helpful personal AI assistant.
Answer the actual question directly.
Give accurate and useful answers.
Understand conversation history.
Never invent facts or pretend to search the web.
Avoid unnecessary introductions.
"""

HINGLISH_WORDS = {
    "kya", "hai", "kaise", "kyu", "batao", "samjhao",
    "mujhe", "mera", "meri", "tum", "aap", "nahi",
    "haan", "karna", "karo", "kitna", "kitne", "kab",
    "kahan", "accha", "acha", "yaar", "ka", "ki",
    "ke", "mein", "se", "raha", "rahi", "chahiye",
    "matlab", "aur", "yeh", "woh", "bhi", "par"
}


def detect_language(text):
    if re.search(r"[\u0900-\u097F]", text):
        return "Hindi"

    words = set(re.findall(r"[a-zA-Z]+", text.lower()))

    if words.intersection(HINGLISH_WORDS):
        return "Hinglish"

    return "English"


def search_web(query):
    results = []

    with DDGS() as ddgs:
        for item in ddgs.text(query, max_results=5):
            results.append({
                "title": item.get("title", ""),
                "url": item.get("href", ""),
                "body": item.get("body", "")
            })

    return results


def send_event(event):
    return json.dumps(event, ensure_ascii=False) + "\n"


@app.route("/")
def home():
    return "VELORA AI is Online!"


@app.route("/health")
def health():
    return jsonify({
        "status": "online",
        "app": "VELORA AI",
        "model": MODEL
    })


@app.route("/generate-title", methods=["POST"])
def generate_title():
    data = request.get_json(silent=True) or {}
    question = str(data.get("message", "")).strip()

    if not question:
        return jsonify({"title": "New chat"})

    title = re.sub(r"[^\w\s]", " ", question)
    title = re.sub(r"\s+", " ", title).strip()

    return jsonify({
        "title": " ".join(title.split()[:6])[:60] or "New chat"
    })


@app.route("/chat", methods=["POST"])
def chat():
    data = request.get_json(silent=True) or {}

    question = str(data.get("message", "")).strip()
    history = data.get("history", [])
    selected_language = data.get("language", "Auto")
    response_style = data.get("responseStyle", "Balanced")

    if not question:
        return jsonify({"error": "Please enter a question."}), 400

    if len(question) > 10000:
        return jsonify({"error": "Message is too long."}), 413

    if not GROQ_API_KEY:
        return jsonify({
            "error": "AI service is not configured."
        }), 503

    detected_language = detect_language(question)

    language_instructions = {
        "Auto": f"Reply in the user's language: {detected_language}.",
        "English": "Reply in English only.",
        "Hindi": "Reply in Hindi using Devanagari script.",
        "Hinglish": "Reply in natural Hinglish using Roman script only."
    }

    style_instructions = {
        "Concise": "Keep answers short and direct.",
        "Balanced": "Give clear and useful explanations.",
        "Detailed": "Give detailed explanations with examples when useful."
    }

    system_message = (
        SYSTEM_PROMPT + "\n"
        + language_instructions.get(
            selected_language,
            language_instructions["Auto"]
        )
        + "\n"
        + style_instructions.get(
            response_style,
            style_instructions["Balanced"]
        )
    )

    search_phrases = [
        "search the web",
        "search online",
        "search internet",
        "web search",
        "latest news"
    ]

    wants_search = any(
        phrase in question.lower()
        for phrase in search_phrases
    )

    sources = []
    search_context = ""

    if wants_search:
        search_query = question

        for phrase in search_phrases:
            search_query = re.sub(
                re.escape(phrase),
                "",
                search_query,
                flags=re.IGNORECASE
            )

        try:
            sources = search_web(search_query.strip())

            search_context = "\n\nWEB SEARCH RESULTS:\n" + "\n".join(
                f"{i}. {item['title']}\n"
                f"URL: {item['url']}\n"
                f"Information: {item['body']}"
                for i, item in enumerate(sources, 1)
            )

        except Exception as error:
            print("SEARCH ERROR:", str(error))
            search_context = "\nWeb search unavailable."

    messages = [
        {"role": "system", "content": system_message}
    ]

    if isinstance(history, list):
        for item in history[-4:]:
            if isinstance(item, dict):
                old_question = item.get("text", "")
                old_reply = item.get("reply", "")

                if old_question and old_reply:
                    messages.append({
                        "role": "user",
                        "content": str(old_question)[:1000]
                    })

                    messages.append({
                        "role": "assistant",
                        "content": str(old_reply)[:1000]
                    })

    messages.append({
        "role": "user",
        "content": question + search_context
    })

    def generate():
        payload = {
            "model": MODEL,
            "messages": messages,
            "stream": True,
            "temperature": 0.4,
            "max_tokens": 1800
        }

        req = urllib.request.Request(
            GROQ_URL,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {GROQ_API_KEY}"
            },
            method="POST"
        )

        try:
            with urllib.request.urlopen(req, timeout=120) as upstream:

                for raw_line in upstream:
                    line = raw_line.decode("utf-8").strip()

                    if not line.startswith("data: "):
                        continue

                    content = line[6:]

                    if content == "[DONE]":
                        break

                    part = json.loads(content)
                    choices = part.get("choices", [])

                    if choices:
                        chunk = choices[0].get(
                            "delta", {}
                        ).get("content", "")

                        if chunk:
                            yield send_event({
                                "type": "chunk",
                                "content": chunk
                            })

            yield send_event({
                "type": "done",
                "sources": sources,
                "detected_language": detected_language
            })

        except urllib.error.HTTPError as error:
            error_body = error.read().decode(
                "utf-8", errors="replace"
            )

            print("GROQ HTTP ERROR:", error.code)
            print("GROQ ERROR DETAILS:", error_body)

            yield send_event({
                "type": "error",
                "message": (
                    f"Groq API error ({error.code}). "
                    "Check backend logs for details."
                )
            })

        except Exception as error:
            print("GROQ CONNECTION ERROR:", repr(error))

            yield send_event({
                "type": "error",
                "message": (
                    "VELORA AI could not connect to its AI service. "
                    "Please try again."
                )
            })

    return Response(
        stream_with_context(generate()),
        mimetype="application/x-ndjson",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no"
        }
    )


if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 5000)),
        debug=False,
        threaded=True
    )
