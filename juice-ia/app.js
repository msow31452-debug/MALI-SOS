const form = document.querySelector("#chat-form");
const input = document.querySelector("#message-input");
const sendButton = document.querySelector("#send-button");
const messagesElement = document.querySelector("#messages");
const welcome = document.querySelector("#welcome");
const clearButton = document.querySelector("#clear-chat");
const STORAGE_KEY = "mon-assistant-ia-conversation";
const API_BASE_URL = (window.JUICE_IA_API_URL || "").replace(/\/+$/, "");

let messages = loadMessages();

function loadMessages() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(saved)
      ? saved.filter((message) =>
          message &&
          ["user", "assistant"].includes(message.role) &&
          typeof message.content === "string",
        )
      : [];
  } catch {
    return [];
  }
}

function saveMessages() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
}

function renderMessages() {
  welcome.hidden = messages.length > 0;
  messagesElement.replaceChildren();

  for (const message of messages) {
    const element = document.createElement("div");
    element.className = `message ${message.role}`;
    element.textContent = message.content;
    messagesElement.append(element);
  }
  messagesElement.lastElementChild?.scrollIntoView({ behavior: "smooth", block: "end" });
}

function showError(message) {
  const element = document.createElement("div");
  element.className = "message assistant error";
  element.textContent = message;
  messagesElement.append(element);
  element.scrollIntoView({ behavior: "smooth", block: "end" });
}

function showTyping() {
  const element = document.createElement("div");
  element.className = "typing";
  element.setAttribute("aria-label", "L’assistant réfléchit");
  element.innerHTML = "<span></span><span></span><span></span>";
  messagesElement.append(element);
  element.scrollIntoView({ behavior: "smooth", block: "end" });
  return element;
}

async function sendMessage(content) {
  messages.push({ role: "user", content });
  renderMessages();
  input.value = "";
  input.style.height = "auto";
  input.focus();
  sendButton.disabled = true;
  const typing = showTyping();
  let errorMessage = "";

  try {
    const response = await fetch(`${API_BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: messages.slice(-30) }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Une erreur est survenue.");
    messages.push({ role: "assistant", content: result.reply });
    saveMessages();
  } catch (error) {
    errorMessage = error.message || "Impossible de joindre l’assistant.";
  } finally {
    typing.remove();
    sendButton.disabled = false;
    renderMessages();
    if (errorMessage) showError(errorMessage);
    input.focus();
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const content = input.value.trim();
  if (content && !sendButton.disabled) sendMessage(content);
});

input.addEventListener("input", () => {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 180)}px`;
});

input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    form.requestSubmit();
  }
});

document.querySelectorAll(".suggestion").forEach((button) => {
  button.addEventListener("click", () => sendMessage(button.textContent));
});

clearButton.addEventListener("click", () => {
  messages = [];
  saveMessages();
  renderMessages();
  input.focus();
});

renderMessages();
