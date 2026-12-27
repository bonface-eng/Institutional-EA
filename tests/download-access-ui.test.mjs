import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../public/download-access.js", import.meta.url), "utf8");

test("admin downloads panel shows only a centered Generate code action", () => {
  assert.match(source, /if\(admin\)\{var generate=button\("Generate code",issue\);generate\.className\+=\" iea-download-generate\";panel\.appendChild\(generate\);\}/);
  assert.match(source, /#iea-download-access-panel:has\(\.iea-download-generate\)/);
  assert.doesNotMatch(source, /Generate a single-use four-digit code for a confirmed user account/);
  assert.doesNotMatch(source, /Generate a single-use download code for a confirmed user account/);
  assert.match(source, /panel\.replaceChildren\(\);if\(!admin\)panel\.appendChild\(el\("h2","Download access"\)\)/);
  assert.doesNotMatch(source, /admin\?"Download codes"/);
});

test("download code dialog has an icon close control and no Cancel text button", () => {
  assert.match(source, /el\("button","×"\)/);
  assert.match(source, /Close download code dialog/);
  assert.doesNotMatch(source, /button\("Cancel",close\)/);
  assert.doesNotMatch(source, /function show\(d\)/);
});

test("four-digit verification dialog follows the active dashboard theme", () => {
  for (const token of ["--iea-surface-card", "--iea-text-primary", "--iea-border-default", "--iea-accent-primary"]) {
    assert.ok(source.includes(token), "missing theme token " + token);
  }
  assert.match(source, /Please enter the 4 digit download code issued to your account for /);
  assert.match(source, /Verify and download/);
});

test("desktop sidebar download action is inserted immediately after Settings", () => {
  assert.match(source, /var settings=nav\.querySelector\('button\[aria-label="Settings"\]'\)/);
  assert.match(source, /targetParent\.insertBefore\(entry,anchor\.nextSibling\)/);
});

test("single-use account code creation and redemption remain connected", () => {
  assert.match(source, /iea_account_code_create/);
  assert.match(source, /iea_account_code_redeem/);
  assert.match(source, /iea_download_status/);
  assert.match(source, /if\(grants\.indexOf\(k\)<0\)grants\.push\(k\)/);
});

test("sidebar reconciliation uses the nested insertion parent and coalesces DOM changes", () => {
  assert.ok(source.includes("entry.parentNode===targetParent"));
  assert.ok(source.includes("anchor.nextSibling===entry"));
  assert.ok(!source.includes("entry.parentNode===nav"));
  assert.ok(source.includes("window.requestAnimationFrame"));
  assert.ok(source.includes("containsTarget(n,sidebarSelector)"));
});
