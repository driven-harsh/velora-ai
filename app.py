
import os
import json
import re
import urllib.request
import urllib.error
from datetime import datetime
from zoneinfo import ZoneInfo

from flask import Flask, request, jsonify, Response, stream_with_context
from flask_cors import CORS
from ddgs import DDGS

app = Flask(__name__)
CORS(app)

GROQ_API_KEY = os.environ.get("GROQ_API_KEY", "")
GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
MODEL = os.environ.get("GROQ_MODEL", "llama-3.3-70b-versatile")

TIMEZONE = ZoneInfo("Asia/Kolkata")

SYSTEM_PROMPT = """
You are VELORA AI, a helpful personal AI assistant.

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


def get_current_time():
    now = datetime.now(TIMEZONE)

    return (
        f"Date: {now.strftime('%A, %d %B %Y')}\n"
        f"Time: {now.strftime('%I:%M:%S %p')} IST\n"
        f"Timezone: Asia/Kolkata (UTC+05:30)"
    )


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

    # If the frontend sends only the search button text,
    # use the previous question from chat history.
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


@app.route("/")
def home():
    return "VELORA AI is Online!"


@app.route("/health")
def health():
    return jsonify({
        "status": "online",
        "app": "VELORA AI",
        "time": get_current_time()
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


if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 5000)),
        debug=False,
        threaded=True
    )
