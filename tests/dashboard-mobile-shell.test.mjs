import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const shell = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const css = await readFile(new URL("../public/dashboard-mobile-shell.css", import.meta.url), "utf8");
const script = await readFile(new URL("../public/dashboard-mobile-shell.js", import.meta.url), "utf8");

test("dashboard mobile shell loads shared responsive navigation without replacing route controls", () => {
  assert.match(shell, /dashboard-mobile-shell\.css/);
  assert.match(shell, /dashboard-mobile-shell\.js/);
  assert.match(script, /terminal-hover-sidebar/);
  assert.match(script, /button\.__ieaRouteButton\?\.click/);
  assert.match(script, /iea-dashboard-menu-toggle/);
  assert.match(script, /aria-current/);
});

test("mobile primary navigation uses the requested five-section order", () => {
  const order = [
    'key: "dashboard", label: "Dashboard"',
    'key: "signals", label: "Signals"',
    'key: "positions", label: "Positions"',
    'key: "history", label: "History"',
    'key: "terminal", label: "MT5 Terminal"'
  ];
  let previous = -1;
  for (const entry of order) {
    const next = script.indexOf(entry);
    assert.ok(next > previous, "mobile navigation order is incorrect at " + entry);
    previous = next;
  }
  assert.match(script, /button\.dataset\.navKey = item\.key/);
  assert.match(script, /MT5<\/span><span>Terminal/);
  assert.doesNotMatch(script, /iea-global-mobile-nav-more|<span>More<\/span>/);
});

test("mobile shell includes safe-area-aware fixed navigation and terminal label treatment", () => {
  assert.match(css, /position:\s*fixed/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /var\(--iea-surface-card/);
  assert.match(css, /grid-template-columns:\s*repeat\(5/);
  assert.match(css, /data-nav-key="terminal"/);
  assert.match(css, /flex-direction:\s*column/);
  assert.match(css, /prefers-reduced-motion/);
  assert.ok(css.includes("backdrop-filter: blur(22px)"));
  assert.ok(css.includes("border-radius: 23px"));
  assert.ok(css.includes("cubic-bezier(.2,.8,.2,1)"));
  assert.match(script, /sameDestinations/);
  assert.ok(script.includes("button.__ieaRouteButton"));
  assert.match(css, /@media \(min-width: 1024px\)/);
});


test("mobile header brand and current-page subtitle adapt to the active light and dark theme", () => {
  assert.match(css, /\.iea-global-mobile-header\s*\{[\s\S]*?color:\s*var\(--iea-shell-text, #fff\)/);
  assert.match(css, /\.iea-global-mobile-brand strong\s*\{[\s\S]*?color:\s*var\(--iea-shell-text, #fff\)/);
  assert.match(css, /\.iea-global-mobile-brand small\s*\{[\s\S]*?color:\s*var\(--iea-shell-muted/);
  assert.doesNotMatch(css, /\.iea-global-mobile-brand strong\s*\{[^}]*color:\s*#fff/i);
  assert.doesNotMatch(css, /\.iea-global-mobile-brand small\s*\{[^}]*color:\s*#fff/i);
});
