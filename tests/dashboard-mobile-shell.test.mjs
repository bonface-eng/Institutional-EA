import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const shell = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const css = await readFile(new URL("../public/dashboard-mobile-shell.css", import.meta.url), "utf8");
const script = await readFile(new URL("../public/dashboard-mobile-shell.js", import.meta.url), "utf8");

test("dashboard mobile shell loads shared responsive navigation without replacing route controls", () => {
  assert.match(shell, /dashboard-mobile-shell\\.css/);
  assert.match(shell, /dashboard-mobile-shell\\.js/);
  assert.match(script, /terminal-hover-sidebar/);
  assert.match(script, /item\\.button\\.click/);
  assert.match(script, /iea-dashboard-menu-toggle/);
  assert.match(script, /aria-current/);
});

test("mobile shell includes safe-area-aware fixed navigation and theme tokens", () => {
  assert.match(css, /position:\\s*fixed/);
  assert.match(css, /env\\(safe-area-inset-bottom/);
  assert.match(css, /var\\(--iea-surface-card/);
  assert.match(css, /grid-template-columns:\\s*repeat\\(5/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /@media \\(min-width: 1024px\\)/);
});
