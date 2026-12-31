(() => {
  "use strict";
  if (window.__IEA_AI_ASSISTANT__) return;
  window.__IEA_AI_ASSISTANT__ = true;

  const STORAGE_KEY = "iea_ai_chat_history_v1";
  const MAX_HISTORY = 40;
  const prompts = [
    "How do I calculate position size and risk per trade?",
    "Explain liquidity sweeps, order blocks and fair value gaps.",
    "How do I pair my MT5 account with Institutional EA?",
    "What should I check when MT5 candles are not loading?",
  ];

  const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6M12 3v2M5 10a7 7 0 0 1 14 0v5a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z"/><path d="M9 11v2m6-2v2M8 18l-1 3m9-3 1 3M3 12H5m14 0h2"/></svg>';

  let history = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (Array.isArray(parsed)) history = parsed.filter(item => item && ["user", "assistant"].includes(item.role) && typeof item.text === "string").slice(-MAX_HISTORY);
  } catch {}

  function el(tag, attrs = {}, text = "") {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([key, value]) => {
      if (key === "class") node.className = value;
      else if (key === "hidden") node.hidden = Boolean(value);
      else node.setAttribute(key, value);
    });
    if (text) node.textContent = text;
    return node;
  }

  function persist() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(-MAX_HISTORY))); } catch {}
  }

  function buildPanel() {
    const panel = el("section", { class: "iea-ai-panel", role: "dialog", "aria-modal": "true", "aria-labelledby": "iea-ai-title", hidden: true });
    const header = el("header", { class: "iea-ai-panel-head" });
    const identity = el("div", { class: "iea-ai-identity" });
    const mark = el("span", { class: "iea-ai-mark" });
    mark.innerHTML = icon;
    const titleWrap = el("div");
    titleWrap.append(el("strong", { id: "iea-ai-title" }, "Institutional EA AI"));
    titleWrap.append(el("span", { class: "iea-ai-status" }, "Forex & platform assistant"));
    identity.append(mark, titleWrap);
    const actions = el("div", { class: "iea-ai-head-actions" });
    const clear = el("button", { type: "button", class: "iea-ai-icon-action", "aria-label": "Clear conversation", title: "Clear conversation" }, "↺");
    const close = el("button", { type: "button", class: "iea-ai-icon-action", "aria-label": "Close assistant", title: "Close assistant" }, "×");
    actions.append(clear, close);
    header.append(identity, actions);

    const notice = el("div", { class: "iea-ai-notice" }, "Educational guidance only. No trade execution, live price feed or guaranteed signals.");
    const messages = el("div", { class: "iea-ai-messages", role: "log", "aria-live": "polite", "aria-relevant": "additions" });
    const suggestions = el("div", { class: "iea-ai-suggestions" });
    prompts.forEach(prompt => {
      const button = el("button", { type: "button", class: "iea-ai-suggestion" }, prompt);
      button.addEventListener("click", () => send(prompt));
      suggestions.append(button);
    });
    const form = el("form", { class: "iea-ai-composer" });
    const input = el("textarea", { rows: "1", maxlength: "4000", placeholder: "Ask about forex or Institutional EA…", "aria-label": "Ask Institutional EA AI" });
    const sendButton = el("button", { type: "submit", class: "iea-ai-send", "aria-label": "Send message" }, "↑");
    form.append(input, sendButton);
    panel.append(header, notice, messages, suggestions, form);

    close.addEventListener("click", closePanel);
    clear.addEventListener("click", () => {
      history = [];
      persist();
      render();
      suggestions.hidden = false;
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      const value = input.value.trim();
      if (value) { input.value = ""; send(value); }
    });
    input.addEventListener("keydown", event => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    panel.addEventListener("click", event => { if (event.target === panel) closePanel(); });

    return { panel, messages, suggestions, input, sendButton };
  }

  const ui = buildPanel();
  document.body.append(ui.panel);

  function render() {
    ui.messages.replaceChildren();
    history.forEach(message => {
      const row = el("div", { class: "iea-ai-message " + (message.role === "user" ? "is-user" : "is-assistant") });
      const bubble = el("div", { class: "iea-ai-bubble" }, message.text);
      row.append(bubble);
      ui.messages.append(row);
    });
    ui.messages.scrollTop = ui.messages.scrollHeight;
    ui.suggestions.hidden = history.length > 0;
  }

  function addMessage(role, text) {
    history.push({ role, text, at: Date.now() });
    history = history.slice(-MAX_HISTORY);
    persist();
    render();
  }

  async function send(question) {
    if (ui.sendButton.disabled) return;
    addMessage("user", question);
    ui.sendButton.disabled = true;
    ui.input.disabled = true;
    const pending = el("div", { class: "iea-ai-thinking" }, "Institutional EA AI is thinking…");
    ui.messages.append(pending);
    ui.messages.scrollTop = ui.messages.scrollHeight;
    try {
      let accessToken = window.__IEA_SUPABASE_SESSION?.access_token || "";
      if (!accessToken && window.__IEA_SUPABASE_CLIENT?.auth?.getSession) {
        const session = await window.__IEA_SUPABASE_CLIENT.auth.getSession();
        accessToken = session?.data?.session?.access_token || "";
      }
      if (!accessToken) throw new Error("Please sign in to use Institutional EA AI.");
      const response = await fetch("https://api.institutionalea.com/api/ai-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
        body: JSON.stringify({ question }),
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const messages = {
          AUTHENTICATION_REQUIRED: "Please sign in to use the assistant.",
          INVALID_SESSION: "Your session has expired. Please sign in again.",
          ACTIVE_ENTITLEMENT_REQUIRED: "An active Institutional EA subscription or trial is required.",
          SERVER_CONFIGURATION_ERROR: "The AI service is not configured on the server yet.",
        };
        throw new Error(messages[data.error] || data.message || "The assistant could not process your question.");
      }
      addMessage("assistant", data.answer || "I couldn't prepare an answer. Please try again.");
    } catch (error) {
      addMessage("assistant", error?.message || "The assistant is temporarily unavailable. Please try again.");
    } finally {
      pending.remove();
      ui.sendButton.disabled = false;
      ui.input.disabled = false;
      ui.input.focus();
    }
  }

  let previousFocus = null;
  function openPanel() {
    previousFocus = document.activeElement;
    ui.panel.hidden = false;
    document.body.classList.add("iea-ai-open");
    render();
    ui.input.focus();
  }
  function closePanel() {
    ui.panel.hidden = true;
    document.body.classList.remove("iea-ai-open");
    if (previousFocus && typeof previousFocus.focus === "function") previousFocus.focus();
  }

  function attachLauncher() {
    const host = document.querySelector(".iea-dashboard-status-badges");
    if (!host || host.querySelector("#iea-ai-launcher")) return;
    const button = el("button", { id: "iea-ai-launcher", type: "button", class: "iea-header-icon-btn iea-ai-launcher", "aria-label": "Open Institutional EA AI assistant", title: "Ask Institutional EA AI" });
    button.innerHTML = icon;
    button.addEventListener("click", openPanel);
    host.prepend(button);
  }

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !ui.panel.hidden) closePanel();
  });
  document.addEventListener("iea:open-ai-assistant", openPanel);
  const observer = new MutationObserver(attachLauncher);
  observer.observe(document.body, { childList: true, subtree: true });
  attachLauncher();
})();
