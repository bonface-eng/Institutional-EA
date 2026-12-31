import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const css = await readFile(new URL("../public/dashboard-institutional-refresh.css", import.meta.url), "utf8");
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");

test("institutional dashboard refinement is loaded after the shared theme and mobile shell", () => {
  const theme = html.indexOf('dashboard-theme.css');
  const mobile = html.indexOf('dashboard-mobile-shell.css');
  const refresh = html.indexOf('dashboard-institutional-refresh.css');
  assert.ok(theme >= 0 && mobile > theme && refresh > mobile);
});

test("desktop terminal header and KPI cards fit available workspace columns", () => {
  assert.match(css, /grid-template-columns:\s*minmax\(150px, \.8fr\) minmax\(0, 2\.2fr\)/);
  assert.match(css, /grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(css, /max-width:\s*100%/);
  assert.match(css, /@media \(min-width: 1024px\) and \(max-width: 1399px\)/);
});

test("mobile chart workspace and controls adapt without replacing trading handlers", () => {
  assert.match(css, /@media \(max-width: 1023px\)/);
  assert.match(css, /@media \(max-width: 480px\)/);
  assert.match(css, /overscroll-behavior-x:\s*contain/);
  assert.match(css, /min-height:\s*44px/);
  assert.match(css, /env\(safe-area-inset/);
  assert.match(css, /prefers-reduced-motion/);
});

test("refresh uses existing theme tokens and preserves keyboard focus visibility", () => {
  assert.match(css, /var\(--iea-surface-card\)/);
  assert.match(css, /var\(--iea-border-subtle\)/);
  assert.match(css, /var\(--iea-accent-primary\)/);
  assert.match(css, /:focus-visible/);
});
