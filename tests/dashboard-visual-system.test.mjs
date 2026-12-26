import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const shell = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const bundle = await readFile(new URL("../public/assets/index-a574b316.js", import.meta.url), "utf8");

test("dashboard workspace adopts the soft segmented visual system without changing dashboard logic", () => {
  assert.match(shell, /id="iea-dashboard-neumorphic-workspace"/);
  assert.match(shell, /body\.iea-mode-dashboard/);
  assert.match(shell, /--iea-surface-card: #111c2c/);
  assert.match(shell, /--iea-card-shadow:/);
  assert.match(shell, /\.iea-sidebar-rail nav button\[aria-current="page"\]/);
  assert.match(shell, /\.iea-main-panel \.iea-card/);
  assert.match(shell, /Mobile Companion Navigation/);
  assert.match(shell, /env\(safe-area-inset-bottom\)/);
  assert.match(shell, /@media \(max-width: 767px\)/);
  assert.match(shell, /@media \(max-width: 380px\)/);
  assert.match(bundle, /data-testid":"supabase-hover-sidebar"/);
  assert.match(bundle, /aria-label":"Mobile Companion Navigation"/);
  assert.match(bundle, /className:"iea-main-panel/);
});

test("dashboard visual refresh preserves the existing read-only mobile mode and screen routing", () => {
  assert.match(bundle, /readOnlyMobile:b/);
  assert.match(bundle, /l==="dashboard"&&r\.jsx\(hj/);
  assert.match(bundle, /l==="positions"&&r\.jsx\(fj/);
  assert.match(bundle, /l==="logs"&&r\.jsx\(bj/);
  assert.match(shell, /body\.iea-mode-dashboard #iea-header/);
});


test("mobile and tablet dashboard shell keeps fixed navigation safe-area aware and content independently scrollable", () => {
  assert.match(shell, /iea-mobile-tablet-dashboard-unification/);
  assert.match(shell, /height: calc\(64px \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(shell, /\.iea-no-drag\.relative\.z-10 \+ nav\[aria-label="Mobile Companion Navigation"\]/);
  assert.match(shell, /display: grid !important; position: fixed; z-index: 60/);
  assert.match(shell, /\.iea-sidebar-rail \{ display: none !important; \}/);
  assert.match(shell, /overflow-y: auto/);
  assert.match(shell, /overscroll-behavior-y: contain/);
  assert.match(shell, /@media \(min-width: 600px\) and \(max-width: 1023px\)/);
  assert.match(shell, /data-testid="demo-lock-badge"\]\s*\{[\s\S]*?display: inline-flex !important/);
  assert.match(shell, /data-testid="control-service-status-pill"/);
});

test("landing Downloads disclosures stay open until an outside interaction or Escape", () => {
  assert.match(shell, /function closeDownloadsDisclosures\\(except\\)/);
  assert.match(shell, /document\\.addEventListener\\("pointerdown"/);
  assert.match(shell, /if \\(!inside\\) closeDownloadsDisclosures\\(null\\)/);
  assert.match(shell, /event\\.key === "Escape"\\) closeDownloadsDisclosures/);
  assert.doesNotMatch(shell, /document\\.addEventListener\\("pointerout"/);
  assert.doesNotMatch(shell, /document\\.addEventListener\\("focusout"/);
});


test("public header and dashboard bottom navigation use edge-to-edge layout", async () => {
  const shell = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.ok(shell.includes('id="iea-edge-to-edge-shell-layout"'));
  assert.ok(shell.includes("body.iea-mode-public #iea-header"));
  assert.ok(shell.includes("body.iea-mode-auth #iea-header"));
  assert.ok(shell.includes("position: sticky !important"));
  assert.ok(shell.includes('body.iea-mode-dashboard nav[aria-label="Mobile Companion Navigation"]'));
  assert.ok(shell.includes("bottom: 0 !important"));
  assert.ok(shell.includes("border-radius: 0 !important"));
  assert.ok(shell.includes("env(safe-area-inset-bottom)"));
});
