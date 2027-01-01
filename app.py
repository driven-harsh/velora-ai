
import os
import json
import re
import base64
import urllib.request
import urllib.error

from datetime import datetime
from zoneinfo import ZoneInfo

from flask import Flask, request, jsonify, Response, stream_with_context
from flask_cors import CORS
from ddgs import DDGS


app = Flask(__name__)
CORS(app)


# API CONFIGURATION

GROQ_API_KEY = os.environ.get("GROQ_API_KEY", "")
GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
MODEL = os.environ.get("GROQ_MODEL", "llama-3.3-70b-versatile")

CLOUDFLARE_ACCOUNT_ID = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "")
CLOUDFLARE_API_TOKEN = os.environ.get("CLOUDFLARE_API_TOKEN", "")

CLOUDFLARE_AI_URL = "https://api.cloudflare.com/client/v4/accounts"

VISION_MODEL = "@cf/moondream/moondream3.1-9B-A2B"
IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell"

TIMEZONE = ZoneInfo("Asia/Kolkata")


# SYSTEM PROMPT

SYSTEM_PROMPT = """
You are VELORA AI, an independent AI assistant.

IDENTITY:
- Your name is VELORA AI.
- VELORA AI was developed by Harsh.
- Harsh is the developer and creator of the VELORA AI project.
- Never claim that OpenAI, its team, Groq, or another AI provider created VELORA AI.
- Groq provides the AI inference API infrastructure used by VELORA.
- Be honest that you are an AI assistant powered by an external language model.
- Do not claim that you personally developed yourself.

CORE RULES:
- Answer the actual question directly.
- Give accurate, useful and clear answers.
- Understand the conversation history.
- Never invent facts, sources, search results or information.
- Use the provided current date and time when answering time-related questions.
- You have access to web search results when they are provided in the conversation.
- When web search results are provided, use them to answer the question.
- Mention relevant source titles and include their URLs as clickable Markdown links.
- Clearly distinguish verified information from uncertain information.
- Never claim that you cannot search the web when search results are provided.
- Avoid unnecessary introductions.

CURRENT TIME:
The current date and time will be provided with each request.
Use it for questions about today's date, current time and current day.
"""


# LANGUAGE DETECTION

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


# TIME

def get_current_time():
    now = datetime.now(TIMEZONE)

    return (
        f"Date: {now.strftime('%A, %d %B %Y')}\n"
        f"Time: {now.strftime('%I:%M:%S %p')} IST\n"
        f"Timezone: Asia/Kolkata (UTC+05:30)"
    )


# CLOUDFLARE AI

def run_cloudflare_model(model, payload):

    if not CLOUDFLARE_ACCOUNT_ID or not CLOUDFLARE_API_TOKEN:
        raise ValueError("Cloudflare AI is not configured.")

    url = (
        f"{CLOUDFLARE_AI_URL}/{CLOUDFLARE_ACCOUNT_ID}"
        f"/ai/run/{model}"
    )

    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {CLOUDFLARE_API_TOKEN}"
        },
        method="POST"
    )

    try:
    with urllib.request.urlopen(req, timeout=120) as response:
        result = json.loads(response.read().decode("utf-8"))

except urllib.error.HTTPError as error:
    error_body = error.read().decode("utf-8", "replace")
    print("CLOUDFLARE HTTP ERROR:", error.code)
    print("CLOUDFLARE ERROR DETAILS:", error_body[:2000])
    raise ValueError(
        f"Cloudflare AI HTTP {error.code}: {error_body[:1000]}"
    ) from error
    if not result.get("success", False):
        errors = result.get("errors", [])
        message = (
            errors[0].get("message", "Cloudflare AI request failed.")
            if errors else "Cloudflare AI request failed."
        )
        raise ValueError(message)

    return result.get("result", {})


# WEB SEARCH

def search_web(query):
    results = []

    if not query.strip():
        return results

    with DDGS() as ddgs:
        for item in ddgs.text(query, max_results=5):
            results.append({
                "title": item.get("title", ""),
                "url": item.get("href", ""),
                "body": item.get("body", "")
            })

    return results


def should_search(question):
    q = question.lower().strip()

    explicit_phrases = [
        "search the web",
        "search web",
        "search online",
        "search internet",
        "web search",
        "look it up",
        "look up",
        "google this",
        "find online",
        "search for",
        "search about"
    ]

    current_information = [
        "latest",
        "recent news",
        "today's news",
        "current news",
        "breaking news",
        "currently",
        "as of today",
        "latest update",
        "recent update"
    ]

    person_queries = [
        "who is ",
        "who was ",
        "tell me about ",
        "information about ",
        "biography of ",
        "profile of "
    ]

    return (
        any(p in q for p in explicit_phrases)
        or any(p in q for p in current_information)
        or any(p in q for p in person_queries)
    )


def get_search_query(question, history):
    q = question.strip()

    button_only = q.lower() in [
        "search the web",
        "web search",
        "search online"
    ]

    if button_only and isinstance(history, list):
        for item in reversed(history):
            if isinstance(item, dict):
                previous = str(item.get("text", "")).strip()

                if previous and previous.lower() not in [
                    "search the web",
                    "web search"
                ]:
                    return previous

        return ""

    phrases = [
        "search the web",
        "search web",
        "search online",
        "search internet",
        "web search",
        "look it up",
        "google this",
        "find online"
    ]

    for phrase in phrases:
        q = re.sub(
            re.escape(phrase),
            "",
            q,
            flags=re.IGNORECASE
        )

    q = re.sub(r"\s+", " ", q).strip(" ?:-")

    return q


# HOME

@app.route("/")
def home():
    return "VELORA AI is Online!"


# HEALTH

@app.route("/health")
def health():
    return jsonify({
        "status": "online",
        "app": "VELORA AI",
        "time": get_current_time(),
        "image_features": "configured" if (
            CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN
        ) else "not configured"
    })


# CHAT TITLE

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


# CHAT ENDPOINT

@app.route("/chat", methods=["POST"])
def chat():
    data = request.get_json(silent=True) or {}

    question = str(data.get("message", "")).strip()
    history = data.get("history", [])
    selected_language = data.get("language", "Auto")
    response_style = data.get("responseStyle", "Balanced")

    if not question:
        return jsonify({
            "error": "Please enter a question."
        }), 400

    if len(question) > 10000:
        return jsonify({
            "error": "Message is too long."
        }), 413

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

    current_time = get_current_time()

    system_message = (
        SYSTEM_PROMPT
        + "\n\nCURRENT DATE AND TIME:\n"
        + current_time
        + "\n\n"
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

    wants_search = should_search(question)
    search_query = get_search_query(question, history)

    sources = []
    search_context = ""

    if wants_search and search_query:
        try:
            sources = search_web(search_query)

            if sources:
                search_context = (
                    "\n\nWEB SEARCH RESULTS:\n"
                    "Use these results to answer the user's question. "
                    "Do not invent additional sources.\n\n"
                )

                for i, item in enumerate(sources, 1):
                    search_context += (
                        f"SOURCE {i}\n"
                        f"Title: {item['title']}\n"
                        f"URL: {item['url']}\n"
                        f"Information: {item['body']}\n\n"
                    )

            else:
                search_context = (
                    "\n\nWeb search was attempted, "
                    "but no results were returned. "
                    "Be transparent about this.\n"
                )

        except Exception as error:
            print("SEARCH ERROR:", str(error))

            search_context = (
                "\n\nWeb search could not be completed. "
                "Do not pretend that you searched successfully.\n"
            )

    elif wants_search and not search_query:
        search_context = (
            "\n\nThe user requested web search but no search query "
            "could be identified. Ask what they want to search for.\n"
        )

    messages = [{
        "role": "system",
        "content": system_message
    }]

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
                "Authorization": f"Bearer {GROQ_API_KEY}",
                "User-Agent": "VELORA-AI/1.0"
            },
            method="POST"
        )

        try:
            with urllib.request.urlopen(
                req,
                timeout=120
            ) as upstream:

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
                            yield json.dumps({
                                "type": "chunk",
                                "content": chunk
                            }, ensure_ascii=False) + "\n"

            yield json.dumps({
                "type": "done",
                "sources": sources,
                "detected_language": detected_language,
                "current_time": current_time
            }, ensure_ascii=False) + "\n"

        except urllib.error.HTTPError as error:
            error_body = error.read().decode(
                "utf-8", "replace"
            )

            print("GROQ HTTP ERROR:", error.code)
            print("GROQ ERROR DETAILS:", error_body[:2000])

            yield json.dumps({
                "type": "error",
                "message": (
                    f"Groq API error ({error.code}). "
                    "Check backend logs."
                )
            }) + "\n"

        except Exception as error:
            print("GROQ ERROR:", str(error))

            yield json.dumps({
                "type": "error",
                "message": (
                    "VELORA AI could not connect to its AI service."
                )
            }) + "\n"

    return Response(
        stream_with_context(generate()),
        mimetype="application/x-ndjson",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no"
        }
    )


# PHOTO UNDERSTANDING

@app.route("/analyze-image", methods=["POST"])
def analyze_image():
    data = request.get_json(silent=True) or {}

    image = data.get("image", "")
    question = str(
        data.get(
            "question",
            "Describe this image and explain its important details."
        )
    ).strip()

    if not isinstance(image, str) or not image.startswith("data:image/"):
        return jsonify({
            "error": "Please upload a valid image."
        }), 400

    if len(image) > 7_000_000:
        return jsonify({
            "error": "Image is too large. Please upload a smaller image."
        }), 413

    if not re.match(
        r"^data:image/(jpeg|png|webp);base64,",
        image
    ):
        return jsonify({
            "error": "Only JPEG, PNG and WebP images are supported."
        }), 400

    try:
        header, encoded = image.split(",", 1)
        image_bytes = base64.b64decode(encoded, validate=True)

        if len(image_bytes) > 5_000_000:
            return jsonify({
                "error": "Image is too large."
            }), 413

        result = run_cloudflare_model(
            VISION_MODEL,
            {
                "image": list(image_bytes),
                "prompt": question[:2000]
            }
        )

        answer = (
            result.get("response")
            or result.get("answer")
            or "I couldn't understand this image."
        )

        return jsonify({
            "success": True,
            "answer": answer
        })

    except Exception as error:
        print("IMAGE ANALYSIS ERROR:", str(error))

        return jsonify({
            "error": "Image analysis failed. Please try again."
        }), 502


# AI IMAGE GENERATION

@app.route("/generate-image", methods=["POST"])
def generate_image():
    data = request.get_json(silent=True) or {}

    prompt = str(data.get("prompt", "")).strip()

    if not prompt:
        return jsonify({
            "error": "Please describe the image you want."
        }), 400

    if len(prompt) > 1500:
        return jsonify({
            "error": "Image prompt is too long."
        }), 400

    try:
        result = run_cloudflare_model(
            IMAGE_MODEL,
            {
                "prompt": prompt,
                "num_steps": 4
            }
        )

        image_base64 = result.get("image")

        if not image_base64:
            raise ValueError("No image was returned by the AI model.")

        return jsonify({
            "success": True,
            "image": "data:image/jpeg;base64," + image_base64
        })

    except Exception as error:
        print("IMAGE GENERATION ERROR:", str(error))

        return jsonify({
            "error": "Image generation failed. Please try again."
        }), 502


# RUN SERVER

if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 5000)),
        debug=False,
        threaded=True
    )
