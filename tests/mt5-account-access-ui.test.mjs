import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, script, styles] = await Promise.all([
  readFile(new URL("../public/index.html", import.meta.url), "utf8"),
  readFile(new URL("../public/mt5-account-access.js", import.meta.url), "utf8"),
  readFile(new URL("../public/mt5-account-access.css", import.meta.url), "utf8"),
]);

test("MT5 account access UI is loaded by the application shell", () => {
  assert.match(html, /mt5-account-access\.css/);
  assert.match(html, /mt5-account-access\.js/);
});

test("MT5 account access UI exposes login, server and password inputs", () => {
  assert.match(script, /name="login"/);
  assert.match(script, /name="server"/);
  assert.match(script, /name="password" type="password"/);
  assert.match(script, /Authorize &amp; synchronize/);
  assert.match(script, /MT5 Terminals/);
});

test("credential submission remains disabled until secure VPS provisioning exists", () => {
  assert.match(script, /disabled aria-disabled="true"/);
  assert.match(script, /does not send or save passwords/);
  assert.doesNotMatch(script, /localStorage|sessionStorage|fetch\s*\(/);
  assert.match(script, /event\.preventDefault\(\)/);
});

test("form styling supports narrow screens and reduced motion", () => {
  assert.match(styles, /@media\(max-width:600px\)/);
  assert.match(styles, /prefers-reduced-motion/);
});
