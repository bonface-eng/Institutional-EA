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
