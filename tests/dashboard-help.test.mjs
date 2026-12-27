import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = p => readFile(new URL(p, import.meta.url), "utf8");
const [bundle, css, prefs, html] = await Promise.all([
  read("../public/assets/index-a574b316.js"), read("../public/dashboard-theme.css"),
  read("../public/dashboard-preferences.js"), read("../public/index.html")
]);
test("dashboard summary and help are wired", () => {
  for (const id of ["account","win-rate","today-pnl","total-profits"]) {
    assert.ok(bundle.includes("kpi-card-" + id));
  }
  assert.ok(css.includes("repeat(4,minmax(0,1fr))"));
  assert.ok(bundle.includes('data-testid":"sidebar-help-button'));
  assert.ok(bundle.includes("iea:open-glossary"));
  assert.ok(prefs.includes("showModal()"));
  assert.ok(html.includes("/dashboard-preferences.js"));
});
test("display preferences are local and reversible", () => {
  assert.ok(prefs.includes("iea_display_preferences_v1"));
  assert.ok(prefs.includes("Reset display preferences"));
  assert.ok(prefs.includes("reducedMotion"));
});
