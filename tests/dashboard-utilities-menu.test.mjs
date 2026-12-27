import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = p => readFile(new URL("../" + p, import.meta.url), "utf8");
const [bundle, shell, css] = await Promise.all(["public/assets/index-a574b316.js", "public/index.html", "public/dashboard-theme.css"].map(read));
test("status badges are hidden without removing engine action controls", () => {
  assert.match(bundle, /iea-dashboard-status-badges/);
  assert.match(css, /\.iea-dashboard-status-badges\s*\{\s*display:\s*none\s*!important/);
  for (const id of ["btn-stop-engine", "btn-close-all"]) assert.ok(bundle.includes(id));
});
test("mobile utilities use existing live controls in the menu", () => {
  for (const label of ["Open Alert & Notification Centre", "Bot Engine & Operations Centre", "Toggle color theme"]) {
    assert.ok(bundle.includes(label));
    assert.ok(shell.includes(label));
    assert.ok(css.includes('[aria-label="' + label + '"]'));
  }
  assert.ok(shell.includes("original.click()"));
  assert.ok(shell.includes("clockObserver.disconnect()"));
  assert.ok(shell.includes("clockObserver.observe(clock"));
  assert.match(css, /@media \(max-width: 1023px\)[\s\S]*?\[title="Live Terminal Clock"\]/);
});
