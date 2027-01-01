
const input = document.querySelector("#chat-input");
const sendBtn = document.querySelector("#send-button");
const chatBox = document.querySelector("#chat-messages");
const welcome = document.querySelector(".welcome-section");
const recentContainer = document.querySelector("#recent-chats");

const API_BASE_URL = "https://velora-ai-backend-7nj7.onrender.com";
const API_URL = `${API_BASE_URL}/chat`;
const ANALYZE_IMAGE_URL = `${API_BASE_URL}/analyze-image`;
const GENERATE_IMAGE_URL = `${API_BASE_URL}/generate-image`;

const attachButton = document.querySelector("#attach-button");
const imageUploadInput = document.querySelector("#image-upload-input");
const imagePreview = document.querySelector("#image-preview");
const imageGenerateButton = document.querySelector("#image-generate-button");

let selectedImage = null;

const CHAT_KEY = "velora-conversations";
const ACTIVE_KEY = "velora-active-chat";
const SETTINGS_KEY = "velora-settings";

const defaultSettings = {
    theme: "dark",
    language: "Auto",
    fontSize: "15",
    responseStyle: "Balanced",
    saveHistory: true,
    enterToSend: true
};

let settings = { ...defaultSettings };
let conversations = [];
let activeChatId = null;
let isSending = false;
let activeController = null;

function createId() {
    return Date.now().toString(36) +
        Math.random().toString(36).slice(2, 8);
}

/* STORAGE */

function loadData() {
    try {
        settings = {
            ...defaultSettings,
            ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}")
        };

        conversations = JSON.parse(
            localStorage.getItem(CHAT_KEY) || "[]"
        );

        if (!Array.isArray(conversations)) {
            conversations = [];
        }

        if (!conversations.length) {
            const oldHistory = JSON.parse(
                localStorage.getItem("velora-chat") || "[]"
            );

            if (Array.isArray(oldHistory) && oldHistory.length) {
                conversations.push({
                    id: createId(),
                    title: "Previous conversation",
                    messages: oldHistory,
                    updatedAt: Date.now()
                });
            }
        }

        activeChatId = localStorage.getItem(ACTIVE_KEY);

        if (!conversations.some(c => c.id === activeChatId)) {
            activeChatId = null;
        }

    } catch (error) {
        console.error("Storage error:", error);
        conversations = [];
        settings = { ...defaultSettings };
    }
}

function saveData() {
    if (settings.saveHistory) {
        localStorage.setItem(
            CHAT_KEY,
            JSON.stringify(conversations)
        );

        localStorage.setItem(
            ACTIVE_KEY,
            activeChatId || ""
        );
    } else {
        localStorage.removeItem(CHAT_KEY);
        localStorage.removeItem(ACTIVE_KEY);
    }

    localStorage.removeItem("velora-chat");
}

function saveSettings() {
    localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify(settings)
    );
}

function getActiveChat() {
    return conversations.find(c => c.id === activeChatId);
}

/* CHAT TITLES */

function generateChatTitle(conversation, question) {
    if (!conversation || conversation.title !== "New chat") {
        return;
    }

    let title = question
        .replace(/[^\p{L}\p{N}\s]/gu, " ")
        .replace(/\s+/g, " ")
        .trim();

    const words = title.split(" ");

    if (words.length > 6) {
        title = words.slice(0, 6).join(" ") + "...";
    }

    conversation.title = title.slice(0, 60) || "New chat";

    saveData();
    renderRecentChats();
}

/* CONVERSATIONS */

function createConversation() {
    if (isSending) return;

    const conversation = {
        id: createId(),
        title: "New chat",
        messages: [],
        updatedAt: Date.now()
    };

    conversations.unshift(conversation);
    activeChatId = conversation.id;

    saveData();
    renderConversation();
    renderRecentChats();

    input.focus();
}

function switchConversation(id) {
    if (isSending) return;
    if (!conversations.some(c => c.id === id)) return;

    activeChatId = id;

    saveData();
    renderConversation();
    renderRecentChats();
}

function renameConversation(id) {
    const conversation = conversations.find(c => c.id === id);
    if (!conversation) return;

    const name = prompt(
        "Enter new chat name:",
        conversation.title
    );

    if (name === null) return;

    if (!name.trim()) {
        alert("Chat name cannot be empty.");
        return;
    }

    conversation.title = name.trim().slice(0, 60);

    saveData();
    renderRecentChats();
}

function deleteConversation(id) {
    const conversation = conversations.find(c => c.id === id);
    if (!conversation) return;

    if (!confirm(`Delete "${conversation.title}"?`)) return;

    conversations = conversations.filter(c => c.id !== id);

    if (activeChatId === id) {
        activeChatId = null;
    }

    saveData();
    renderConversation();
    renderRecentChats();
}

/* HISTORY SIDEBAR */

function renderRecentChats() {
    recentContainer.innerHTML = "";

    const sorted = [...conversations].sort(
        (a, b) => b.updatedAt - a.updatedAt
    );

    if (!sorted.length) {
        const empty = document.createElement("div");
        empty.className = "history-empty";
        empty.textContent = "No conversations yet";

        recentContainer.appendChild(empty);
        return;
    }

    sorted.forEach(conversation => {
        const item = document.createElement("div");
        item.className = "history-item";

        if (conversation.id === activeChatId) {
            item.classList.add("selected");
        }

        const title = document.createElement("button");
        title.className = "history-title";
        title.textContent = conversation.title;
        title.title = conversation.title;

        title.addEventListener("click", () => {
            switchConversation(conversation.id);
        });

        const actions = document.createElement("div");
        actions.className = "history-actions";

        const rename = document.createElement("button");
        rename.textContent = "✎";
        rename.title = "Rename";

        rename.addEventListener("click", event => {
            event.stopPropagation();
            renameConversation(conversation.id);
        });

        const remove = document.createElement("button");
        remove.textContent = "×";
        remove.title = "Delete";

        remove.addEventListener("click", event => {
            event.stopPropagation();
            deleteConversation(conversation.id);
        });

        actions.append(rename, remove);
        item.append(title, actions);

        recentContainer.appendChild(item);
    });
}

/* IMAGE FEATURES */

function clearSelectedImage() {
    selectedImage = null;

    if (imageUploadInput) {
        imageUploadInput.value = "";
    }

    if (imagePreview) {
        imagePreview.innerHTML = "";
    }
}

function showImagePreview(dataUrl, fileName) {
    if (!imagePreview) return;

    imagePreview.innerHTML = "";

    const wrapper = document.createElement("div");
    wrapper.className = "velora-image-preview-item";

    const image = document.createElement("img");
    image.src = dataUrl;
    image.alt = "Selected image preview";

    const details = document.createElement("span");
    details.textContent = fileName || "Selected image";

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.title = "Remove image";
    remove.setAttribute("aria-label", "Remove selected image");

    remove.addEventListener("click", clearSelectedImage);

    wrapper.append(image, details, remove);
    imagePreview.appendChild(wrapper);
}

function readImageFile(file) {
    const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp"
    ];

    if (!allowedTypes.includes(file.type)) {
        alert("Please select a JPG, PNG or WebP image.");
        return;
    }

    if (file.size > 5 * 1024 * 1024) {
        alert("Image must be 5 MB or smaller.");
        return;
    }

    const reader = new FileReader();

    reader.onload = () => {
        selectedImage = {
            dataUrl: reader.result,
            name: file.name
        };

        showImagePreview(
            selectedImage.dataUrl,
            selectedImage.name
        );

        input.focus();
    };

    reader.onerror = () => {
        alert("Could not read this image. Please try again.");
    };

    reader.readAsDataURL(file);
}

function renderImageInChat(dataUrl, altText = "VELORA generated image") {
    const wrapper = document.createElement("div");
    wrapper.className = "ai-message velora-generated-image";

    const image = document.createElement("img");
    image.src = dataUrl;
    image.alt = altText;
    image.loading = "lazy";
    image.style.maxWidth = "100%";
    image.style.width = "min(100%, 640px)";
    image.style.height = "auto";
    image.style.display = "block";
    image.style.borderRadius = "14px";

    wrapper.appendChild(image);
    chatBox.appendChild(wrapper);

    chatBox.scrollTop = chatBox.scrollHeight;
}

/* ANALYZE PHOTO */

async function analyzeSelectedImage(question) {
    if (!selectedImage || isSending) return;

    const imageData = selectedImage.dataUrl;
    const imageName = selectedImage.name;

    const prompt = question.trim() ||
        "Describe this image and explain its important details.";

    if (!getActiveChat()) {
        createConversation();
    }

    const conversation = getActiveChat();
    if (!conversation) return;

    const isFirstMessage = conversation.messages.length === 0;

    isSending = true;

    sendBtn.disabled = true;
    imageGenerateButton.disabled = true;
    sendBtn.textContent = "■";

    renderMessage(`📷 ${imageName}\n${prompt}`, "user");

    clearSelectedImage();
    input.value = "";

    if (isFirstMessage) {
        generateChatTitle(conversation, prompt);
    }

    const loading = showThinkingAnimation();

    try {
        const response = await fetch(ANALYZE_IMAGE_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                image: imageData,
                question: prompt
            })
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(
                result.error || "Photo analysis failed."
            );
        }

        loading.remove();

        const answer = result.answer ||
            "I couldn't understand this image.";

        renderMessage(answer, "ai");

        conversation.messages.push({
            text: `Photo: ${imageName}. ${prompt}`,
            reply: answer,
            sources: []
        });

        conversation.messages =
            conversation.messages.slice(-100);

        conversation.updatedAt = Date.now();

        saveData();
        renderRecentChats();

    } catch (error) {
        loading.remove();

        renderMessage(
            error.message ||
            "Photo analysis failed. Please try again.",
            "ai"
        );

        console.error("VELORA image analysis error:", error);

    } finally {
        isSending = false;

        sendBtn.disabled = false;
        imageGenerateButton.disabled = false;
        sendBtn.textContent = "↑";

        input.focus();
    }
}

/* GENERATE IMAGE */

async function generateImage() {
    if (isSending) return;

    const prompt = input.value.trim();

    if (!prompt) {
        alert(
            "Please describe the image you want to create in the message box."
        );

        input.focus();
        return;
    }

    if (!getActiveChat()) {
        createConversation();
    }

    const conversation = getActiveChat();
    if (!conversation) return;

    const isFirstMessage = conversation.messages.length === 0;

    isSending = true;

    sendBtn.disabled = true;
    imageGenerateButton.disabled = true;
    imageGenerateButton.textContent = "Creating...";

    renderMessage(`Create an image: ${prompt}`, "user");

    input.value = "";

    if (isFirstMessage) {
        generateChatTitle(conversation, prompt);
    }

    const loading = showThinkingAnimation();

    try {
        const response = await fetch(GENERATE_IMAGE_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                prompt: prompt
            })
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(
                result.error || "Image generation failed."
            );
        }

        if (!result.image) {
            throw new Error(
                "The AI did not return an image."
            );
        }

        loading.remove();

        renderMessage(
            "Here is the image I generated:",
            "ai"
        );

        renderImageInChat(result.image, prompt);

        conversation.messages.push({
            text: `Create an image: ${prompt}`,
            reply: "Image generated. (The image itself is not saved in chat history.)",
            sources: []
        });

        conversation.messages =
            conversation.messages.slice(-100);

        conversation.updatedAt = Date.now();

        saveData();
        renderRecentChats();

    } catch (error) {
        loading.remove();

        renderMessage(
            error.message ||
            "Image generation failed. Please try again.",
            "ai"
        );

        console.error("VELORA image generation error:", error);

    } finally {
        isSending = false;

        sendBtn.disabled = false;
        imageGenerateButton.disabled = false;
        imageGenerateButton.innerHTML = "✧ <span>Create</span>";

        input.focus();
    }
}

/* SAFE MARKDOWN RENDERING */

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

function safeURL(value) {
    try {
        const url = new URL(value, window.location.href);

        if (
            url.protocol === "http:" ||
            url.protocol === "https:" ||
            url.protocol === "mailto:"
        ) {
            return url.href;
        }

    } catch {}

    return null;
}

function renderInlineMarkdown(text) {
    const mathBlocks = [];

let html = String(text ?? "").replace(
    /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\])/g,
    (match) => {
        const index = mathBlocks.length;
        mathBlocks.push(match);
        return `VELORAMATH${index}END`;
    }
);

html = escapeHTML(html);
    const codeBlocks = [];

    html = html.replace(/`([^`\n]+)`/g, (_, code) => {
        const index = codeBlocks.length;
        codeBlocks.push(`<code>${code}</code>`);
        return `VELORACODE${index}END`;
    });

    html = html.replace(
        /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
        (_, label, url) => {
            const safe = safeURL(url);

            return safe
                ? `<a href="${escapeHTML(safe)}" target="_blank" rel="noopener noreferrer">${label}</a>`
                : label;
        }
    );

    html = html.replace(
        /\*\*(.+?)\*\*/g,
        "<strong>$1</strong>"
    );

    html = html.replace(
        /__(.+?)__/g,
        "<strong>$1</strong>"
    );

    html = html.replace(
        /(^|[^*])\*([^*\n]+)\*/g,
        "$1<em>$2</em>"
    );

    html = html.replace(
        /~~(.+?)~~/g,
        "<del>$1</del>"
    );

    html = html.replace(
        /(^|[\s(])_(.*?)_([\s).,!?:;]|$)/g,
        "$1<em>$2</em>$3"
    );

    html = html.replace(
        /VELORACODE(\d+)END/g,
        (_, index) => codeBlocks[Number(index)]
    );
html = html.replace(
    /VELORAMATH(\d+)END/g,
    (_, index) => mathBlocks[Number(index)]
);
    return html;
}

function renderMarkdown(markdown) {
    const text = String(markdown ?? "").replace(/\r\n/g, "\n");
    const lines = text.split("\n");

    let html = "";
    let paragraph = [];
    let listType = null;
    let codeLines = [];
    let inCode = false;
    let codeLanguage = "";
    let tableLines = [];

    function flushParagraph() {
        if (!paragraph.length) return;

        html += `<p>${paragraph.map(renderInlineMarkdown).join("<br>")}</p>`;
        paragraph = [];
    }

    function closeList() {
        if (listType) {
            html += `</${listType}>`;
            listType = null;
        }
    }

    function flushTable() {
        if (!tableLines.length) return;

        const rows = tableLines
            .filter(line => !/^\s*\|?[\s:|-]+\|?\s*$/.test(line))
            .map(line =>
                line.trim()
                    .replace(/^\|/, "")
                    .replace(/\|$/, "")
                    .split("|")
                    .map(cell => cell.trim())
            );

        if (rows.length) {
            html += "<div class='markdown-table-wrap'><table>";

            rows.forEach((row, index) => {
                const tag = index === 0 ? "th" : "td";

                html += "<tr>";

                row.forEach(cell => {
                    html += `<${tag}>${renderInlineMarkdown(cell)}</${tag}>`;
                });

                html += "</tr>";
            });

            html += "</table></div>";
        }

        tableLines = [];
    }

    function flushCode() {
        const language = escapeHTML(codeLanguage || "code");
        const code = escapeHTML(codeLines.join("\n"));

        html += `
            <div class="markdown-code-block">
                <div class="markdown-code-header">
                    <span>${language}</span>
                    <button type="button" class="markdown-copy-code">Copy</button>
                </div>
                <pre><code>${code}</code></pre>
            </div>
        `;

        codeLines = [];
        codeLanguage = "";
    }

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        if (inCode) {
            if (/^\s*```/.test(line)) {
                flushCode();
                inCode = false;
            } else {
                codeLines.push(line);
            }

            continue;
        }

        const fence = line.match(/^\s*```([\w+-]*)\s*$/);

        if (fence) {
            flushParagraph();
            closeList();
            flushTable();

            inCode = true;
            codeLanguage = fence[1] || "code";
            continue;
        }

        if (!line.trim()) {
            flushParagraph();
            closeList();
            flushTable();
            continue;
        }

        if (line.includes("|") && i + 1 < lines.length &&
            /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1])) {
            flushParagraph();
            closeList();

            tableLines.push(line, lines[++i]);

            while (i + 1 < lines.length && lines[i + 1].includes("|")) {
                tableLines.push(lines[++i]);
            }

            flushTable();
            continue;
        }

        const heading = line.match(/^(#{1,6})\s+(.+)$/);

        if (heading) {
            flushParagraph();
            closeList();

            const level = heading[1].length;

            html += `<h${level}>${renderInlineMarkdown(heading[2])}</h${level}>`;
            continue;
        }

        if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
            flushParagraph();
            closeList();
            html += "<hr>";
            continue;
        }

        const unordered = line.match(/^\s*[-*+]\s+(.+)$/);
        const ordered = line.match(/^\s*\d+[.)]\s+(.+)$/);

        if (unordered || ordered) {
            flushParagraph();

            const nextType = unordered ? "ul" : "ol";

            if (listType !== nextType) {
                closeList();
                listType = nextType;
                html += `<${listType}>`;
            }

            html += `<li>${renderInlineMarkdown((unordered || ordered)[1])}</li>`;
            continue;
        }

        closeList();
        paragraph.push(line);
    }

    flushParagraph();
    closeList();
    flushTable();

    if (inCode) {
        flushCode();
    }

    return html;
}

function attachMarkdownCopyButtons(container) {
    container.querySelectorAll(".markdown-copy-code").forEach(button => {
        button.addEventListener("click", async () => {
            const code = button
                .closest(".markdown-code-block")
                ?.querySelector("pre code")
                ?.textContent || "";

            try {
                await navigator.clipboard.writeText(code);
                button.textContent = "Copied!";

                setTimeout(() => {
                    button.textContent = "Copy";
                }, 1500);

            } catch {
                button.textContent = "Copy failed";
            }
        });
    });
}

function updateAIMessage(message, text) {
    message.innerHTML = renderMarkdown(text);
    attachMarkdownCopyButtons(message);
}

/* MESSAGES */

function renderMessage(text, type) {
    welcome.style.display = "none";

    const message = document.createElement("div");

    message.className =
        type === "user" ? "user-message" : "ai-message";

    if (type === "ai") {
        updateAIMessage(message, text);
    } else {
        message.textContent = text;
    }

    message.style.fontSize = settings.fontSize + "px";

    chatBox.appendChild(message);
    chatBox.scrollTop = chatBox.scrollHeight;

    return message;
}

function renderSources(sources, message) {
    if (!Array.isArray(sources) || !sources.length) return;

    const container = document.createElement("div");
    container.className = "ai-message sources-message";

    const heading = document.createElement("strong");
    heading.textContent = "Sources:";

    container.appendChild(heading);

    sources.forEach(source => {
        try {
            const url = new URL(source.url);

            if (!["http:", "https:"].includes(url.protocol)) {
                return;
            }

            const link = document.createElement("a");
            link.href = url.href;
            link.textContent = source.title || url.href;
            link.target = "_blank";
            link.rel = "noopener noreferrer";

            container.appendChild(link);

        } catch {
            // Ignore invalid URLs.
        }
    });

    if (container.querySelector("a")) {
        message.after(container);
    }
}

function renderConversation() {
    chatBox.innerHTML = "";

    const conversation = getActiveChat();

    if (!conversation || !conversation.messages.length) {
        welcome.style.display = "";
        return;
    }

    welcome.style.display = "none";

    conversation.messages.forEach(message => {
        renderMessage(message.text, "user");

        const aiMessage = renderMessage(message.reply, "ai");

        renderSources(
            message.sources || [],
            aiMessage
        );
    });
}

/* THINKING ANIMATION */

function showThinkingAnimation() {
    const loading = document.createElement("div");
    loading.className = "ai-message typing-bubble";

    loading.innerHTML = `
        <div class="thinking-heading">
            <div class="thinking-orb">✦</div>
            <span>VELORA AI</span>
        </div>

        <div class="typing-animation">
            <span></span>
            <span></span>
            <span></span>
        </div>

        <div class="thinking-text">
            VELORA is thinking...
        </div>
    `;

    chatBox.appendChild(loading);
    chatBox.scrollTop = chatBox.scrollHeight;

    return loading;
}

/* CALCULATOR */

function calculate(expression) {
    let exp = expression.toLowerCase()
        .replace(/,/g, "")
        .replace(/×/g, "*")
        .replace(/÷/g, "/")
        .replace(/plus/g, "+")
        .replace(/minus/g, "-")
        .replace(/multiplied by/g, "*")
        .replace(/times/g, "*")
        .replace(/divided by/g, "/");

    const percent = exp.match(
        /(\d+(?:\.\d+)?)%\s*of\s*(\d+(?:\.\d+)?)/
    );

    if (percent) {
        return Number(percent[1]) / 100 *
            Number(percent[2]);
    }

    const root = exp.match(
        /sqrt\(\s*(\d+(?:\.\d+)?)\s*\)/
    );

    if (root) {
        return Math.sqrt(Number(root[1]));
    }

    if (!/^[0-9+\-*/().\s%^]+$/.test(exp)) {
        return null;
    }

    exp = exp.replace(/\^/g, "**");

    try {
        const result = Function(
            '"use strict"; return (' + exp + ')'
        )();

        return Number.isFinite(result) ? result : null;

    } catch {
        return null;
    }
}

/* SEND MESSAGE */

async function sendMessage() {
    if (selectedImage && !isSending) {
        await analyzeSelectedImage(input.value.trim());
        return;
    }

    if (isSending) {
        if (activeController) {
            activeController.abort();
        }
        return;
    }

    const text = input.value.trim();

    if (!text) return;

    if (!getActiveChat()) {
        createConversation();
    }

    const conversation = getActiveChat();
    if (!conversation) return;

    const isFirstMessage = conversation.messages.length === 0;

    isSending = true;
    activeController = new AbortController();

    sendBtn.disabled = false;
    sendBtn.textContent = "■";
    sendBtn.title = "Stop generating";

    renderMessage(text, "user");
    input.value = "";

    if (isFirstMessage) {
        generateChatTitle(conversation, text);
    }

    const mathAnswer = calculate(text);

    if (mathAnswer !== null) {
        const reply = "Answer: " + mathAnswer;

        renderMessage(reply, "ai");

        conversation.messages.push({
            text,
            reply,
            sources: []
        });

        conversation.updatedAt = Date.now();

        saveData();
        renderRecentChats();

        finishSending();
        return;
    }

    const loading = showThinkingAnimation();

    let aiMessage = null;
    let fullReply = "";
    let sources = [];

    try {
        const response = await fetch(API_URL, {
            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({
                message: text,
                history: conversation.messages.slice(-6),
                language: settings.language,
                responseStyle: settings.responseStyle
            }),

            signal: activeController.signal
        });

        if (!response.ok) {
            let errorMessage = "Server error";

            try {
                const errorData = await response.json();

                errorMessage =
                    errorData.error ||
                    errorData.reply ||
                    errorMessage;

            } catch {}

            throw new Error(errorMessage);
        }

        if (!response.body) {
            throw new Error(
                "Streaming is not supported by this browser."
            );
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();

        let buffer = "";

        while (true) {
            const { value, done } = await reader.read();

            if (done) break;

            buffer += decoder.decode(
                value,
                { stream: true }
            );

            const lines = buffer.split("\n");
            buffer = lines.pop() || "";

            for (const line of lines) {
                if (!line.trim()) continue;

                const event = JSON.parse(line);

                if (
                    event.type === "chunk" &&
                    event.content
                ) {
                    if (!aiMessage) {
                        loading.remove();
                        aiMessage = renderMessage("", "ai");
                    }

                    fullReply += event.content;

                    updateAIMessage(aiMessage, fullReply);

                    aiMessage.style.fontSize =
                        settings.fontSize + "px";

                    chatBox.scrollTop =
                        chatBox.scrollHeight;

                } else if (event.type === "done") {
                    sources = event.sources || [];

                } else if (event.type === "error") {
                    throw new Error(
                        event.message || "Generation failed."
                    );
                }
            }
        }

        if (buffer.trim()) {
            const event = JSON.parse(buffer);

            if (
                event.type === "chunk" &&
                event.content
            ) {
                if (!aiMessage) {
                    loading.remove();
                    aiMessage = renderMessage("", "ai");
                }

                fullReply += event.content;
                updateAIMessage(aiMessage, fullReply);

            } else if (event.type === "done") {
                sources = event.sources || [];

            } else if (event.type === "error") {
                throw new Error(
                    event.message || "Generation failed."
                );
            }
        }

        loading.remove();

        if (!aiMessage) {
            aiMessage = renderMessage(
                fullReply || "No response received.",
                "ai"
            );
        }

        renderSources(sources, aiMessage);

        conversation.messages.push({
            text,
            reply: fullReply || "No response received.",
            sources
        });

        conversation.messages =
            conversation.messages.slice(-100);

        conversation.updatedAt = Date.now();

        saveData();
        renderRecentChats();

    } catch (error) {
        loading.remove();

        if (error.name === "AbortError") {
            if (fullReply) {
                if (!aiMessage) {
                    aiMessage = renderMessage(
                        fullReply,
                        "ai"
                    );
                }

                updateAIMessage(
                    aiMessage,
                    fullReply + "\n\n[Generation stopped]"
                );

                conversation.messages.push({
                    text,
                    reply: fullReply,
                    sources: []
                });

                conversation.updatedAt = Date.now();

                saveData();
                renderRecentChats();

            } else {
                renderMessage(
                    "Generation stopped.",
                    "ai"
                );
            }

        } else {
            renderMessage(
                error.message ||
                "VELORA AI could not connect. Check your connection and backend.",
                "ai"
            );

            console.error("VELORA Error:", error);
        }

    } finally {
        finishSending();
    }
}

function finishSending() {
    isSending = false;
    activeController = null;

    sendBtn.disabled = false;
    sendBtn.textContent = "↑";
    sendBtn.title = "Send message";

    input.focus();
    chatBox.scrollTop = chatBox.scrollHeight;
}

/* SETTINGS */

function applySettings() {
    document.body.classList.toggle(
        "light-theme",
        settings.theme === "light"
    );

    document.documentElement.style.setProperty(
        "--chat-font-size",
        settings.fontSize + "px"
    );

    saveSettings();
}

function createSettingsPanel() {
    if (
        document.querySelector("#velora-settings-overlay")
    ) {
        return;
    }

    const overlay = document.createElement("div");
    overlay.id = "velora-settings-overlay";

    overlay.innerHTML = `
        <div class="velora-settings-panel">

            <div class="settings-header">
                <div>
                    <h2>Settings</h2>
                    <p>Personalize your VELORA experience</p>
                </div>

                <button id="close-settings">×</button>
            </div>

            <div class="settings-content">

                <section class="settings-group">
                    <h3>Appearance</h3>

                    <label for="setting-theme">Theme</label>

                    <select id="setting-theme">
                        <option value="dark">Dark</option>
                        <option value="light">Light</option>
                    </select>
                </section>

                <section class="settings-group">
                    <h3>Personalization</h3>

                    <label for="setting-language">
                        Response language
                    </label>

                    <select id="setting-language">
                        <option value="Auto">Auto</option>
                        <option value="English">English</option>
                        <option value="Hindi">Hindi</option>
                        <option value="Hinglish">Hinglish</option>
                    </select>

                    <label for="setting-font">Font size</label>

                    <select id="setting-font">
                        <option value="13">Small</option>
                        <option value="15">Medium</option>
                        <option value="17">Large</option>
                        <option value="19">Extra large</option>
                    </select>

                    <label for="setting-style">Response style</label>

                    <select id="setting-style">
                        <option>Balanced</option>
                        <option>Concise</option>
                        <option>Detailed</option>
                    </select>
                </section>

                <section class="settings-group">
                    <h3>Chat preferences</h3>

                    <label class="setting-toggle">
                        <span>
                            Save chat history
                            <small>Keep conversations in this browser</small>
                        </span>

                        <input
                            type="checkbox"
                            id="setting-history"
                        >
                    </label>

                    <label class="setting-toggle">
                        <span>
                            Enter to send
                            <small>Press Enter to send a message</small>
                        </span>

                        <input
                            type="checkbox"
                            id="setting-enter"
                        >
                    </label>

                    <button
                        id="clear-conversations"
                        class="danger-button"
                    >
                        Clear all conversations
                    </button>
                </section>

                <section class="settings-group about-section">
                    <h3>About VELORA AI</h3>
                    <p>Version 1.0</p>
                    <p>Powered by Groq AI</p>
                </section>

            </div>

            <div class="settings-actions">
                <button id="reset-settings">
                    Reset defaults
                </button>

                <button
                    id="save-settings"
                    class="save-settings-btn"
                >
                    Save changes
                </button>
            </div>

        </div>
    `;

    document.body.appendChild(overlay);

    document.querySelector("#close-settings")
        .addEventListener("click", closeSettings);

    document.querySelector("#save-settings")
        .addEventListener("click", saveSettingsFromPanel);

    document.querySelector("#reset-settings")
        .addEventListener("click", resetSettings);

    document.querySelector("#clear-conversations")
        .addEventListener("click", clearAllConversations);

    overlay.addEventListener("click", event => {
        if (event.target === overlay) {
            closeSettings();
        }
    });
}

function openSettings() {
    createSettingsPanel();

    document.querySelector("#setting-theme").value =
        settings.theme;

    document.querySelector("#setting-language").value =
        settings.language;

    document.querySelector("#setting-font").value =
        settings.fontSize;

    document.querySelector("#setting-style").value =
        settings.responseStyle;

    document.querySelector("#setting-history").checked =
        settings.saveHistory;

    document.querySelector("#setting-enter").checked =
        settings.enterToSend;

    document.querySelector("#velora-settings-overlay")
        .classList.add("open");
}

function closeSettings() {
    document.querySelector("#velora-settings-overlay")
        ?.classList.remove("open");
}

function saveSettingsFromPanel() {
    settings.theme =
        document.querySelector("#setting-theme").value;

    settings.language =
        document.querySelector("#setting-language").value;

    settings.fontSize =
        document.querySelector("#setting-font").value;

    settings.responseStyle =
        document.querySelector("#setting-style").value;

    settings.saveHistory =
        document.querySelector("#setting-history").checked;

    settings.enterToSend =
        document.querySelector("#setting-enter").checked;

    applySettings();
    saveData();

    renderConversation();
    renderRecentChats();

    closeSettings();
}

function resetSettings() {
    settings = { ...defaultSettings };

    applySettings();
    saveData();
    openSettings();
}

function clearAllConversations() {
    if (!confirm("Are you sure you want to delete all conversations?")) {
        return;
    }

    conversations = [];
    activeChatId = null;

    saveData();
    renderConversation();
    renderRecentChats();
}

/* EVENT LISTENERS */

document.querySelector("#new-chat")
    ?.addEventListener("click", createConversation);

document.querySelector("#settings-button")
    ?.addEventListener("click", openSettings);

sendBtn?.addEventListener("click", sendMessage);

input?.addEventListener("keydown", event => {
    if (
        event.key === "Enter" &&
        !event.shiftKey &&
        settings.enterToSend
    ) {
        event.preventDefault();
        sendMessage();
    }
});

attachButton?.addEventListener("click", () => {
    imageUploadInput?.click();
});

imageUploadInput?.addEventListener("change", event => {
    const file = event.target.files?.[0];

    if (file) {
        readImageFile(file);
    }
});

imageGenerateButton?.addEventListener("click", generateImage);

/* INITIALIZATION */

loadData();
applySettings();
renderConversation();
renderRecentChats();

/* ============================================
   VELORA AI — RESPONSE ENHANCEMENTS
   Copy, Like, Dislike, Read Aloud, MathJax
============================================ */

(function initVeloraEnhancements() {
    "use strict";

    // Render mathematical equations when MathJax is available.
    const mathTimers = new WeakMap();

function typesetMath(element) {
    if (!element) return;

    const previousTimer = mathTimers.get(element);

    if (previousTimer) {
        clearTimeout(previousTimer);
    }

    const timer = setTimeout(async () => {
        try {
            // Wait until MathJax library is ready
            let attempts = 0;

            while (
                !window.MathJax?.typesetPromise &&
                attempts < 50
            ) {
                await new Promise(resolve =>
                    setTimeout(resolve, 100)
                );
                attempts++;
            }

            if (!window.MathJax?.typesetPromise) {
                console.warn("MathJax is not available.");
                return;
            }

            await window.MathJax.startup.promise;

            window.MathJax.typesetClear?.([element]);

            await window.MathJax.typesetPromise([element]);

        } catch (error) {
            console.warn("Math rendering error:", error);
        }
    }, 300);

    mathTimers.set(element, timer);
}
    // Add response action buttons.
    function addResponseActions(message, responseText) {
        if (!message || message.querySelector(".velora-message-actions")) {
            return;
        }

        const toolbar = document.createElement("div");
        toolbar.className = "velora-message-actions";

        const actions = [
            { label: "Copy", title: "Copy response" },
            { label: "Like", title: "Like response" },
            { label: "Dislike", title: "Dislike response" },
            { label: "Read aloud", title: "Read response aloud" }
        ];

        actions.forEach(action => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "velora-action-button";
            button.textContent = action.label;
            button.title = action.title;

            button.addEventListener("click", async () => {
                if (action.label === "Copy") {
                    try {
                        await navigator.clipboard.writeText(responseText);
                        button.textContent = "Copied!";
                        setTimeout(() => {
                            button.textContent = "Copy";
                        }, 1500);
                    } catch {
                        button.textContent = "Copy failed";
                    }
                }

                if (action.label === "Like") {
                    toolbar.querySelectorAll(".velora-action-button")
                        .forEach(item => {
                            if (item.textContent === "Like" ||
                                item.textContent === "Dislike") {
                                item.classList.remove("is-selected");
                            }
                        });

                    button.classList.toggle("is-selected");
                }

                if (action.label === "Dislike") {
                    toolbar.querySelectorAll(".velora-action-button")
                        .forEach(item => {
                            if (item.textContent === "Like" ||
                                item.textContent === "Dislike") {
                                item.classList.remove("is-selected");
                            }
                        });

                    button.classList.toggle("is-selected");
                }

                if (action.label === "Read aloud") {
                    if (!("speechSynthesis" in window)) {
                        button.textContent = "Not supported";
                        return;
                    }

                    if (speechSynthesis.speaking) {
                        speechSynthesis.cancel();
                        button.textContent = "Read aloud";
                        return;
                    }

                    const utterance = new SpeechSynthesisUtterance(responseText);
                    utterance.rate = 1;
                    utterance.pitch = 1;

                    utterance.onend = () => {
                        button.textContent = "Read aloud";
                    };

                    utterance.onerror = () => {
                        button.textContent = "Read aloud";
                    };

                    button.textContent = "Stop reading";
                    speechSynthesis.speak(utterance);
                }
            });

            toolbar.appendChild(button);
        });

        message.appendChild(toolbar);
    }

    // Enhance existing AI message renderer without replacing it.
    const originalRenderMessage = window.renderMessage;

    if (typeof originalRenderMessage === "function") {
        window.renderMessage = function(text, type) {
            const message = originalRenderMessage.apply(this, arguments);

            if (type === "ai" && message) {
                addResponseActions(message, String(text ?? ""));
                typesetMath(message);
            }

            return message;
        };
    }

    // Enhance streamed AI updates.
    const originalUpdateAIMessage = window.updateAIMessage;

    if (typeof originalUpdateAIMessage === "function") {
        window.updateAIMessage = function(message, text) {
            originalUpdateAIMessage.apply(this, arguments);

            if (message) {
                const toolbar = message.querySelector(
                    ".velora-message-actions"
                );

                if (toolbar) {
                    toolbar.remove();
                }

                addResponseActions(message, String(text ?? ""));
                typesetMath(message);
            }
        };
    }

    console.info("VELORA AI response enhancements initialized.");
})();
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyDjOeexzIJ0-F1CWIfsyF1LBOtVnYg1E3E",
  authDomain: "velora-ai-3813c.firebaseapp.com",
  projectId: "velora-ai-3813c",
  storageBucket: "velora-ai-3813c.firebasestorage.app",
  messagingSenderId: "620905172674",
  appId: "1:620905172674:web:7525582ce8f19a68f4755b",
  measurementId: "G-8K859NE638"
};
if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}
/* VELORA AI — GOOGLE SIGN-IN */

const googleAuth = firebase.auth();
const googleProvider = new firebase.auth.GoogleAuthProvider();

const googleSignInButton =
    document.getElementById("google-signin-button");

const accountButton =
    document.getElementById("account-button");

const accountMenu =
    document.getElementById("account-menu");

const googleSignOutButton =
    document.getElementById("google-signout-button");

const sidebarName =
    document.getElementById("sidebar-name");

const sidebarEmail =
    document.getElementById("sidebar-email");

const sidebarAvatar =
    document.getElementById("sidebar-avatar");

const topAvatarImage =
    document.getElementById("top-avatar-image");

const topAvatarLetter =
    document.getElementById("top-avatar-letter");

const accountMenuName =
    document.getElementById("account-menu-name");

const accountMenuEmail =
    document.getElementById("account-menu-email");

const accountMenuAvatar =
    document.getElementById("account-menu-avatar");

googleProvider.setCustomParameters({
    prompt: "select_account"
});

googleSignInButton?.addEventListener("click", async () => {
    googleSignInButton.disabled = true;

    try {
        await googleAuth.signInWithPopup(googleProvider);
    } catch (error) {
        console.error("Google Sign-In Error:", error);
        alert("Sign-in failed: " + error.message);
    } finally {
        googleSignInButton.disabled = false;
    }
});

accountButton?.addEventListener("click", () => {
    accountMenu.hidden = !accountMenu.hidden;
});

googleSignOutButton?.addEventListener("click", async () => {
    try {
        await googleAuth.signOut();
        accountMenu.hidden = true;
    } catch (error) {
        console.error("Sign-out Error:", error);
        alert("Sign-out failed. Please try again.");
    }
});

googleAuth.onAuthStateChanged(user => {
    if (user) {
        const name = user.displayName || "VELORA User";
        const email = user.email || "";
        const photo = user.photoURL || "";
        const initial = name.charAt(0).toUpperCase();

        googleSignInButton.hidden = true;
        accountButton.hidden = false;

        sidebarName.textContent = name;
        sidebarEmail.textContent = email;
        sidebarAvatar.textContent = initial;

        accountMenuName.textContent = name;
        accountMenuEmail.textContent = email;
        topAvatarLetter.textContent = initial;

        if (photo) {
            topAvatarImage.src = photo;
            topAvatarImage.hidden = false;

            accountMenuAvatar.src = photo;
            accountMenuAvatar.hidden = false;

            sidebarAvatar.style.backgroundImage =
                `url("${photo}")`;

            sidebarAvatar.textContent = "";
        }
    } else {
        googleSignInButton.hidden = false;
        accountButton.hidden = true;
        accountMenu.hidden = true;

        sidebarName.textContent = "Guest User";
        sidebarEmail.textContent = "Not signed in";
        sidebarAvatar.textContent = "V";

        topAvatarImage.hidden = true;
        accountMenuAvatar.hidden = true;
        topAvatarLetter.textContent = "V";
    }
});

document.addEventListener("click", event => {
    if (
        accountMenu &&
        accountButton &&
        !accountMenu.contains(event.target) &&
        !accountButton.contains(event.target)
    ) {
        accountMenu.hidden = true;
    }
});

console.info("VELORA Google Sign-In connected.");
