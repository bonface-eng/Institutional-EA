import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const script = await readFile(new URL("../public/dashboard-ai-assistant.js", import.meta.url), "utf8");
const css = await readFile(new URL("../public/dashboard-ai-assistant.css", import.meta.url), "utf8");
const api = await readFile(new URL("../api/ai-chat.js", import.meta.url), "utf8");

test("dashboard loads the AI assistant assets", () => {
  assert.match(html, /dashboard-ai-assistant\.css/);
  assert.match(html, /dashboard-ai-assistant\.js/);
});

test("AI assistant launcher mounts in the dashboard header and supports the chat UI", () => {
  assert.match(script, /\.iea-dashboard-status-badges/);
  assert.match(script, /iea-ai-launcher/);
  assert.match(script, /role: "dialog"/);
  assert.match(script, /aria-modal/);
  assert.match(script, /Escape/);
  assert.match(script, /localStorage/);
  assert.match(css, /@media \(max-width:600px\)/);
  assert.match(css, /prefers-reduced-motion/);
});

test("AI chat endpoint authenticates and checks entitlement before answering", () => {
  assert.ok(api.indexOf("/auth/v1/user") < api.indexOf("askConfiguredModel(question)"));
  assert.ok(api.includes("/rest/v1/rpc/get_iea_access"));
  assert.ok(api.includes("ACTIVE_ENTITLEMENT_REQUIRED"));
  assert.ok(api.includes("MAX_REQUESTS = 30"));
});

test("AI endpoint keeps provider credentials server-side and protects platform safety", () => {
  assert.ok(api.includes("process.env.OPENAI_API_KEY"));
  assert.ok(api.includes("process.env.GEMINI_API_KEY"));
  assert.ok(!api.includes("VITE_OPENAI_API_KEY"));
  assert.ok(api.includes("cannot execute trades or control services"));
  assert.ok(api.includes("DEMO-first"));
});
