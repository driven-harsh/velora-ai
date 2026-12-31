/* FIREBASE AUTH + FIRESTORE */
const firebaseConfig = {
    apiKey: "AIzaSyDjOeexzIJ0-F1CWIfsyF1LBOtVnYg1E3E",
    authDomain: "velora-ai-3813c.firebaseapp.com",
    projectId: "velora-ai-3813c",
    storageBucket: "velora-ai-3813c.firebasestorage.app",
    messagingSenderId: "620905172674",
    appId: "1:620905172674:web:7525582ce8f19a68f4755b",
    measurementId: "G-8K859NE638"
};

if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();
let currentUser = null;
let cloudSaveTimer = null;
let authReady = false;

const googleSignInButton = document.querySelector("#google-signin-button");
const accountButton = document.querySelector("#account-button");
const accountMenu = document.querySelector("#account-menu");
const signOutButton = document.querySelector("#google-signout-button");

function setAvatar(element, photoURL, displayName) {
    if (!element) return;
    if (photoURL) {
        element.src = photoURL;
        element.hidden = false;
    } else {
        element.hidden = true;
    }
    const letter = (displayName || "V").trim().charAt(0).toUpperCase() || "V";
    if (element === document.querySelector("#top-avatar-image")) {
        document.querySelector("#top-avatar-letter").textContent = letter;
        document.querySelector("#top-avatar-letter").hidden = !!photoURL;
    }
}

function updateAccountUI(user) {
    const signedIn = !!user;
    if (googleSignInButton) googleSignInButton.hidden = signedIn;
    if (accountButton) accountButton.hidden = !signedIn;
    if (accountMenu) accountMenu.hidden = true;

    const name = user?.displayName || "VELORA User";
    const email = user?.email || "";
    const photo = user?.photoURL || "";

    const sidebarName = document.querySelector("#sidebar-name");
    const sidebarEmail = document.querySelector("#sidebar-email");
    if (sidebarName) sidebarName.textContent = signedIn ? name : "Guest User";
    if (sidebarEmail) sidebarEmail.textContent = signedIn ? email : "Not signed in";

    const sidebarAvatar = document.querySelector("#sidebar-avatar");
    if (sidebarAvatar) {
        sidebarAvatar.textContent = (name.trim()[0] || "V").toUpperCase();
        sidebarAvatar.style.backgroundImage = photo ? `url("${photo}")` : "";
        sidebarAvatar.style.backgroundSize = "cover";
        sidebarAvatar.style.backgroundPosition = "center";
    }

    setAvatar(document.querySelector("#top-avatar-image"), photo, name);
    setAvatar(document.querySelector("#account-menu-avatar"), photo, name);

    const menuName = document.querySelector("#account-menu-name");
    const menuEmail = document.querySelector("#account-menu-email");
    if (menuName) menuName.textContent = name;
    if (menuEmail) menuEmail.textContent = email;
}

async function signInWithGoogle() {
    try {
        const provider = new firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        await auth.signInWithPopup(provider);
    } catch (error) {
        console.error("Google sign-in error:", error);
        alert(error.code === "auth/unauthorized-domain"
            ? "This website domain is not authorized in Firebase Authentication."
            : (error.message || "Google sign-in failed."));
    }
}

async function signOutFromGoogle() {
    try {
        await auth.signOut();
        if (accountMenu) accountMenu.hidden = true;
    } catch (error) {
        console.error("Sign-out error:", error);
        alert("Could not sign out. Please try again.");
    }
}

function userConversationsRef(uid) {
    return db.collection("users").doc(uid).collection("conversations");
}

async function loadCloudConversations(user) {
    const snapshot = await userConversationsRef(user.uid).orderBy("updatedAt", "desc").get();
    conversations = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }));
    const userDoc = await db.collection("users").doc(user.uid).get();
    activeChatId = userDoc.exists ? (userDoc.data().activeChatId || null) : null;
    if (!conversations.some(c => c.id === activeChatId)) {
        activeChatId = conversations[0]?.id || null;
    }
    renderConversation();
    renderRecentChats();
}

async function syncCloudData() {
    if (!currentUser || !settings.saveHistory) return;
    const uid = currentUser.uid;
    try {
        const batch = db.batch();
        const collection = userConversationsRef(uid);
        conversations.forEach(conversation => {
            const safeConversation = {
                title: conversation.title || "New chat",
                messages: (conversation.messages || []).slice(-100),
                updatedAt: conversation.updatedAt || Date.now()
            };
            batch.set(collection.doc(conversation.id), safeConversation);
        });
        batch.set(db.collection("users").doc(uid), {
            activeChatId: activeChatId || null,
            updatedAt: Date.now()
        }, { merge: true });
        await batch.commit();
    } catch (error) {
        console.error("Firestore sync error:", error);
        console.warn("Chat is still available in this browser; cloud sync failed.");
    }
}

function scheduleCloudSave() {
    if (!currentUser || !settings.saveHistory) return;
    clearTimeout(cloudSaveTimer);
    cloudSaveTimer = setTimeout(syncCloudData, 700);
}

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
    // Account conversations are stored in Firestore, never in shared guest storage.
    if (currentUser) {
        scheduleCloudSave();
        return;
    }

    // Guest history remains local and is never imported into a Google account.
    if (settings.saveHistory) {
        localStorage.setItem(CHAT_KEY, JSON.stringify(conversations));
        localStorage.setItem(ACTIVE_KEY, activeChatId || "");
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

    if (currentUser) {
        userConversationsRef(currentUser.uid).doc(id).delete()
            .catch(error => console.error("Could not delete cloud chat:", error));
    }    if (activeChatId === id) {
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
    if (imageUploadInput) imageUploadInput.value = "";
    if (imagePreview) imagePreview.innerHTML = "";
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
    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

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
        showImagePreview(selectedImage.dataUrl, selectedImage.name);
        input.focus();
    };

    reader.onerror = () => alert("Could not read this image. Please try again.");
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

async function analyzeSelectedImage(question) {
    if (!selectedImage || isSending) return;

    const imageData = selectedImage.dataUrl;
    const imageName = selectedImage.name;
    const prompt = question.trim() || "Describe this image and explain its important details.";

    if (!getActiveChat()) createConversation();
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

    if (isFirstMessage) generateChatTitle(conversation, prompt);

    const loading = showThinkingAnimation();

    try {
        const response = await fetch(ANALYZE_IMAGE_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                image: imageData,
                question: prompt
            })
        });

        const result = await response.json();
        if (!response.ok) {
            throw new Error(result.error || "Photo analysis failed.");
        }

        loading.remove();
        const answer = result.answer || "I couldn't understand this image.";
        renderMessage(answer, "ai");

        conversation.messages.push({
            text: `Photo: ${imageName}. ${prompt}`,
            reply: answer,
            sources: []
        });
        conversation.messages = conversation.messages.slice(-100);
        conversation.updatedAt = Date.now();
        saveData();
        renderRecentChats();

    } catch (error) {
        loading.remove();
        renderMessage(error.message || "Photo analysis failed. Please try again.", "ai");
        console.error("VELORA image analysis error:", error);
    } finally {
        isSending = false;
        sendBtn.disabled = false;
        imageGenerateButton.disabled = false;
        sendBtn.textContent = "↑";
        input.focus();
    }
}

async function generateImage() {
    if (isSending) return;

    const prompt = input.value.trim();
    if (!prompt) {
        alert("Please describe the image you want to create in the message box.");
        input.focus();
        return;
    }

    if (!getActiveChat()) createConversation();
    const conversation = getActiveChat();
    if (!conversation) return;

    const isFirstMessage = conversation.messages.length === 0;
    isSending = true;
    sendBtn.disabled = true;
    imageGenerateButton.disabled = true;
    imageGenerateButton.textContent = "Creating...";

    renderMessage(`Create an image: ${prompt}`, "user");
    input.value = "";

    if (isFirstMessage) generateChatTitle(conversation, prompt);
    const loading = showThinkingAnimation();

    try {
        const response = await fetch(GENERATE_IMAGE_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ prompt })
        });

        const result = await response.json();
        if (!response.ok) {
            throw new Error(result.error || "Image generation failed.");
        }
        if (!result.image) throw new Error("The AI did not return an image.");

        loading.remove();
        renderMessage("Here is the image I generated:", "ai");
        renderImageInChat(result.image, prompt);

        // Store a lightweight history entry; don't put large image data in localStorage.
        conversation.messages.push({
            text: `Create an image: ${prompt}`,
            reply: "Image generated. (The image itself is not saved in chat history.)",
            sources: []
        });
        conversation.messages = conversation.messages.slice(-100);
        conversation.updatedAt = Date.now();
        saveData();
        renderRecentChats();

    } catch (error) {
        loading.remove();
        renderMessage(error.message || "Image generation failed. Please try again.", "ai");
        console.error("VELORA image generation error:", error);
    } finally {
        isSending = false;
        sendBtn.disabled = false;
        imageGenerateButton.disabled = false;
        imageGenerateButton.innerHTML = "✧ <span>Create</span>";
        input.focus();
    }
}/* MESSAGES */

function renderMessage(text, type) {
    welcome.style.display = "none";

    const message = document.createElement("div");
    message.className =
        type === "user" ? "user-message" : "ai-message";

    message.textContent = text;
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
            if (!["http:", "https:"].includes(url.protocol)) return;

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
        renderSources(message.sources || [], aiMessage);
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
        if (activeController) activeController.abort();
        return;
    }

    const text = input.value.trim();
    if (!text) return;

    if (!getActiveChat()) createConversation();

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

            buffer += decoder.decode(value, { stream: true });

            const lines = buffer.split("\n");
            buffer = lines.pop() || "";

            for (const line of lines) {
                if (!line.trim()) continue;

                const event = JSON.parse(line);

                if (event.type === "chunk" && event.content) {
                    if (!aiMessage) {
                        loading.remove();
                        aiMessage = renderMessage("", "ai");
                    }

                    fullReply += event.content;
                    aiMessage.textContent = fullReply;
                    aiMessage.style.fontSize =
                        settings.fontSize + "px";

                    chatBox.scrollTop = chatBox.scrollHeight;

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

            if (event.type === "chunk" && event.content) {
                if (!aiMessage) {
                    loading.remove();
                    aiMessage = renderMessage("", "ai");
                }

                fullReply += event.content;
                aiMessage.textContent = fullReply;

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
                    aiMessage = renderMessage(fullReply, "ai");
                }

                aiMessage.textContent =
                    fullReply + "\n\n[Generation stopped]";

                conversation.messages.push({
                    text,
                    reply: fullReply,
                    sources: []
                });

                conversation.updatedAt = Date.now();
                saveData();
                renderRecentChats();

            } else {
                renderMessage("Generation stopped.", "ai");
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
}/* SETTINGS */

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
    if (document.querySelector("#velora-settings-overlay")) {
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

                    <label for="setting-language">Response language</label>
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
                            <small>Keep conversations in your account or browser</small>
                        </span>
                        <input type="checkbox" id="setting-history">
                    </label>

                    <label class="setting-toggle">
                        <span>
                            Enter to send
                            <small>Press Enter to send a message</small>
                        </span>
                        <input type="checkbox" id="setting-enter">
                    </label>

                    <button id="clear-conversations" class="danger-button">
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
                <button id="reset-settings">Reset defaults</button>
                <button id="save-settings" class="save-settings-btn">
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
        if (event.target === overlay) closeSettings();
    });
}

function openSettings() {
    createSettingsPanel();

    document.querySelector("#setting-theme").value = settings.theme;
    document.querySelector("#setting-language").value = settings.language;
    document.querySelector("#setting-font").value = settings.fontSize;
    document.querySelector("#setting-style").value = settings.responseStyle;
    document.querySelector("#setting-history").checked = settings.saveHistory;
    document.querySelector("#setting-enter").checked = settings.enterToSend;

    document.querySelector("#velora-settings-overlay")
        .classList.add("open");
}

function closeSettings() {
    document.querySelector("#velora-settings-overlay")
        ?.classList.remove("open");
}

function saveSettingsFromPanel() {
    settings.theme = document.querySelector("#setting-theme").value;
    settings.language = document.querySelector("#setting-language").value;
    settings.fontSize = document.querySelector("#setting-font").value;
    settings.responseStyle = document.querySelector("#setting-style").value;
    settings.saveHistory = document.querySelector("#setting-history").checked;
    settings.enterToSend = document.querySelector("#setting-enter").checked;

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

async function clearAllConversations() {
    if (!confirm("Delete all saved conversations?")) return;

    try {
        if (currentUser) {
            const snapshot = await userConversationsRef(currentUser.uid).get();
            const batch = db.batch();

            snapshot.docs.forEach(doc => batch.delete(doc.ref));
            batch.set(
                db.collection("users").doc(currentUser.uid),
                { activeChatId: null, updatedAt: Date.now() },
                { merge: true }
            );

            await batch.commit();
        }

        conversations = [];
        activeChatId = null;

        saveData();
        renderConversation();
        renderRecentChats();
        closeSettings();

    } catch (error) {
        console.error("Clear conversations error:", error);
        alert("Could not clear conversations. Please try again.");
    }
}

/* EVENTS */

if (attachButton && imageUploadInput) {
    attachButton.addEventListener("click", () => {
        imageUploadInput.click();
    });

    imageUploadInput.addEventListener("change", event => {
        const file = event.target.files && event.target.files[0];
        if (file) readImageFile(file);
    });
}

if (imageGenerateButton) {
    imageGenerateButton.addEventListener("click", generateImage);
}

sendBtn.addEventListener("click", sendMessage);

input.addEventListener("keydown", event => {
    if (
        event.key === "Enter" &&
        !event.shiftKey &&
        settings.enterToSend &&
        !isSending
    ) {
        event.preventDefault();
        sendMessage();
    }
});

document.querySelector("#new-chat")
    .addEventListener("click", createConversation);

document.querySelector("#settings-button")
    ?.addEventListener("click", openSettings);

if (googleSignInButton) {
    googleSignInButton.addEventListener("click", signInWithGoogle);
}

if (accountButton) {
    accountButton.addEventListener("click", event => {
        event.stopPropagation();
        if (accountMenu) {
            accountMenu.hidden = !accountMenu.hidden;
        }
    });
}

if (signOutButton) {
    signOutButton.addEventListener("click", signOutFromGoogle);
}

document.addEventListener("click", event => {
    if (
        accountMenu &&
        !accountMenu.contains(event.target) &&
        event.target !== accountButton
    ) {
        accountMenu.hidden = true;
    }
});

document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        closeSettings();
        if (accountMenu) accountMenu.hidden = true;
    }
});

/* INITIALIZATION */

settings = {
    ...defaultSettings,
    ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}")
};

applySettings();

if (typeof auth !== "undefined") {
    auth.onAuthStateChanged(async user => {
        currentUser = user;
        authReady = true;

        updateAccountUI(user);

        if (user) {
            // Signed-in users only load their own Firestore conversations.
            conversations = [];
            activeChatId = null;
            renderConversation();
            renderRecentChats();

            try {
                await loadCloudConversations(user);
            } catch (error) {
                console.error("Could not load cloud conversations:", error);
                alert("Could not load your cloud history. Please refresh and try again.");
            }
        } else {
            // Guest history stays separate from Google account history.
            loadData();

            if (!settings.saveHistory) {
                conversations = [];
                activeChatId = null;
            }

            applySettings();
            renderConversation();
            renderRecentChats();
        }
    });
} else {
    console.error("Firebase Authentication is not loaded.");
    loadData();
    renderConversation();
    renderRecentChats();
}
