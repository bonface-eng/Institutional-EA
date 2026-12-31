import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const theme = await readFile(new URL("../public/dashboard-theme.css", import.meta.url), "utf8");
const mobile = await readFile(new URL("../public/dashboard-mobile-shell.css", import.meta.url), "utf8");
const refresh = await readFile(new URL("../public/dashboard-institutional-refresh.css", import.meta.url), "utf8");
const assistant = await readFile(new URL("../public/dashboard-ai-assistant.css", import.meta.url), "utf8");
const shell = await readFile(new URL("../public/index.html", import.meta.url), "utf8");

test("dark dashboard semantic tokens override legacy inline navy tokens without changing public routes", () => {
  const correction = theme.slice(theme.lastIndexOf("/* Cascade correction:"));
  assert.match(correction, /html\.dark body\.iea-mode-dashboard/);
  assert.match(correction, /--iea-bg-canvas:\s*var\(--iea-shell-bg\)/);
  assert.match(correction, /--iea-surface-card:\s*var\(--iea-shell-card\)/);
  assert.match(correction, /--iea-sidebar-bg:\s*var\(--iea-shell-header-bg\)/);
  assert.match(correction, /background:\s*var\(--iea-shell-bg\)/);
  assert.doesNotMatch(correction, /body\.iea-mode-public|body\.iea-mode-auth|#iea-public-landing/);
});

test("mobile dashboard shell uses theme tokens instead of hard-coded navy and blue surfaces", () => {
  assert.match(mobile, /background:\s*var\(--iea-shell-header-bg/);
  assert.doesNotMatch(mobile, /linear-gradient\(110deg,\s*#155bd6/);
  assert.match(shell, /background: var\(--iea-surface-card, var\(--iea-shell-card\)\)/);
  assert.match(shell, /color: var\(--iea-accent-primary\); background: var\(--iea-accent-primary-soft\)/);
});

test("dashboard-only refinement tokens do not leak onto the public root", () => {
  assert.match(refresh, /body\.iea-mode-dashboard,[\s\S]*?--iea-ui-radius-sm/);
  assert.doesNotMatch(refresh, /(^|\n):root\s*\{/);
});

test("assistant overlay stays below modal and install surfaces and fits mobile viewport", () => {
  assert.match(assistant, /z-index:\s*1300/);
  assert.doesNotMatch(assistant, /z-index:\s*2147483000/);
  assert.match(assistant, /width:100%; max-width:100%; height:min\(88dvh, 760px\)/);
});

test("cache versions refresh all corrected dashboard stylesheets", () => {
  assert.match(shell, /dashboard-theme\.css\?v=20261231-3/);
  assert.match(shell, /dashboard-mobile-shell\\.css\\?v=20261231-4/);
  assert.match(shell, /dashboard-institutional-refresh\.css\?v=20261231-2/);
  assert.match(shell, /dashboard-ai-assistant\.css\?v=20261231-2/);
});
