import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const motionCss = await readFile(new URL("../public/premium-motion.css", import.meta.url), "utf8");
const motionJs = await readFile(new URL("../public/premium-motion.js", import.meta.url), "utf8");

test("premium motion is shared across marketing, authentication and dashboard surfaces", () => {
  assert.match(html, /href="\/premium-motion\.css\?v=/);
  assert.match(html, /src="\/premium-motion\.js\?v=/);
  for (const selector of [
    "#iea-public-landing .iea-tier-card",
    "#iea-public-landing .iea-comparison-row",
    "#iea-auth-page .iea-auth-card",
    ".iea-main-panel .iea-plan-summary",
    ".iea-main-panel h1",
  ]) assert.ok(motionJs.includes(selector), "missing motion coverage: " + selector);
  assert.match(motionJs, /IntersectionObserver/);
  assert.match(motionJs, /MutationObserver/);
  assert.match(motionJs, /childList: true,\s*subtree: true\s*\}\);/);
  assert.doesNotMatch(motionJs, /attributes:\s*true|attributeFilter:/);
  assert.doesNotMatch(motionCss, /will-change:\s*opacity, transform, filter/);
  assert.match(motionJs, /prefers-reduced-motion: reduce/);
  assert.match(motionCss, /cubic-bezier\(\.2, \.7, \.2, 1\)/);
  assert.match(motionCss, /prefers-reduced-motion: reduce/);
  assert.match(motionCss, /scroll-behavior: smooth/);
  assert.match(motionCss, /scroll-behavior: auto !important/);
  assert.match(motionCss, /\.iea-motion-card\.is-visible:hover/);
  assert.match(motionJs, /!element\.matches\("button, a, input, select, textarea, label"\)/);
});
