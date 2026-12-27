import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const bundle = await readFile(new URL("../public/assets/index-a574b316.js", import.meta.url), "utf8");
const css = await readFile(new URL("../public/dashboard-theme.css", import.meta.url), "utf8");
test("dashboard exposes bot status and contextual actions", () => {
  assert.ok(bundle.includes('iea-dashboard-header-status'));
  assert.ok(bundle.includes('!ge.stopBtn.enabled&&r.jsx'));
  assert.ok(bundle.includes('ge.stopBtn.enabled&&r.jsxs'));
  for (const id of ["btn-pause-resume-engine", "btn-close-all", "btn-start-engine", "btn-stop-engine"]) assert.ok(bundle.includes(id));
  assert.ok(css.includes('.iea-dashboard-menu-toggle { left: max(12px'));
  assert.ok(bundle.includes('readOnlyMobile:b,serviceStatus:le'));
  for (const id of ['btn-connect-mt5','btn-disconnect-mt5','btn-start-engine','btn-stop-engine','btn-close-all']) assert.ok(bundle.includes(`"data-testid":"${id}",disabled:m||!`));
});
