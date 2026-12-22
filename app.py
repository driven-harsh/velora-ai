from flask import Flask, request, jsonify, Response, stream_with_context
from flask_cors import CORS
from ddgs import DDGS
import json
import urllib.request
import urllib.error
import re

app = Flask(__name__)
CORS(app)

OLLAMA_URL = "http://127.0.0.1:11434/api/chat"
MODEL = "llama3.2:1b"

SYSTEM_PROMPT = """
You are VELORA AI, a helpful personal AI assistant.
Your name is VELORA AI. Never introduce yourself unnecessarily.
Answer the actual question directly.
Give accurate and useful answers. Understand conversation history.
Never invent facts or pretend to search the web.
Avoid unnecessary introductions.
"""

HINGLISH_WORDS = {
    "kya", "hai", "kaise", "kyu", "kyon", "batao", "samjhao",
    "mujhe", "mera", "meri", "tum", "aap", "nahi", "haan",
    "karna", "karo", "wala", "wali", "kitna", "kitne", "kab",
    "kahan", "kyunki", "accha", "acha", "yaar", "ka", "ki",
    "ke", "mein", "se", "raha", "rahi", "chahiye", "isko",
    "usko", "matlab", "aur", "yeh", "woh", "bhi", "par",
    "karke", "jaldi"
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

@app.route("/")
def home():
    return "VELORA AI is Online!"

@app.route("/generate-title", methods=["POST"])
def generate_title():
    data = request.get_json(silent=True) or {}
    question = data.get("message", "").strip()
    if not question:
        return jsonify({"title": "New chat"})
    title = re.sub(r"[^\w\s]", " ", question)
    title = re.sub(r"\s+", " ", title).strip()
    title = " ".join(title.split()[:6])
    return jsonify({"title": title[:60] or "New chat"})

@app.route("/chat", methods=["POST"])
def chat():
    data = request.get_json(silent=True) or {}
    question = data.get("message", "").strip()
    history = data.get("history", [])
    selected_language = data.get("language", "Auto")
    response_style = data.get("responseStyle", "Balanced")

    if not question:
        return jsonify({"reply": "Please enter a question.", "sources": []}), 400

    detected_language = detect_language(question)
    language_instructions = {
        "Auto": f"Detected user language: {detected_language}. Reply in that language and script.",
        "English": "MANDATORY: Reply in English only. Never use Hindi, Devanagari or Hinglish.",
        "Hindi": "MANDATORY: Reply in Hindi using Devanagari only.",
        "Hinglish": "MANDATORY: Reply in natural Hindi-English mixed language in Roman script. Never use Devanagari."
    }
    style_instructions = {
        "Concise": "Keep answers short and direct.",
        "Balanced": "Give clear and useful explanations.",
        "Detailed": "Give detailed explanations with examples when useful."
    }
    system_message = (
        SYSTEM_PROMPT + "\n\n" +
        language_instructions.get(selected_language, language_instructions["Auto"]) +
        "\n\n" + style_instructions.get(response_style, style_instructions["Balanced"])
    )

    search_phrases = ["search the web", "search online", "search internet", "web search", "latest news"]
    wants_search = any(p in question.lower() for p in search_phrases)
    sources, search_context = [], ""

    if wants_search:
        search_query = question
        for phrase in search_phrases:
            search_query = re.sub(re.escape(phrase), "", search_query, flags=re.IGNORECASE)
        try:
            sources = search_web(search_query.strip())
            if sources:
                search_context = "\n\nWEB SEARCH RESULTS:\n" + "\n".join(
                    f"\n{i}. {x['title']}\nURL: {x['url']}\nInformation: {x['body']}"
                    for i, x in enumerate(sources, 1)
                )
            else:
                search_context = "\nNo web search results were found. Do not invent results."
        except Exception as error:
            print("SEARCH ERROR:", error)
            search_context = "\nWeb search is temporarily unavailable. Do not invent search results."

    messages = [{"role": "system", "content": system_message}]
    if isinstance(history, list):
        for item in history[-4:]:
            if isinstance(item, dict):
                old_question, old_reply = item.get("text", ""), item.get("reply", "")
                if old_question and old_reply:
                    messages.append({"role": "user", "content": str(old_question)[:1000]})
                    messages.append({"role": "assistant", "content": str(old_reply)[:1000]})
    messages.append({"role": "user", "content": f"User question: {question}\n\n{search_context}"})

    def generate():
        payload = {
            "model": MODEL,
            "messages": messages,
            "stream": True,
            "keep_alive": "30m",
            "options": {"num_predict": 180, "temperature": 0.4, "num_ctx": 1024}
        }
        req = urllib.request.Request(
            OLLAMA_URL,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST"
        )
        try:
            with urllib.request.urlopen(req, timeout=300) as upstream:
                for raw_line in upstream:
                    if not raw_line.strip():
                        continue
                    part = json.loads(raw_line.decode("utf-8"))
                    content = part.get("message", {}).get("content", "")
                    if content:
                        yield json.dumps({"type": "chunk", "content": content}, ensure_ascii=False) + "\n"
                    if part.get("done"):
                        break
            yield json.dumps({
                "type": "done",
                "sources": sources,
                "detected_language": detected_language
            }, ensure_ascii=False) + "\n"
        except Exception as error:
            print("OLLAMA STREAM ERROR:", error)
            yield json.dumps({
                "type": "error",
                "message": "VELORA AI had a problem connecting to Ollama. Check that Ollama is running, then try again."
            }, ensure_ascii=False) + "\n"

    return Response(
        stream_with_context(generate()),
        mimetype="application/x-ndjson",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
    )

if __name__ == "__main__":
    print("Starting VELORA AI with live streaming...")
    app.run(host="127.0.0.1", port=5000, debug=False, threaded=True)
