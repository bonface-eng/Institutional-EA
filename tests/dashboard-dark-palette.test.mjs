import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const theme = await readFile(new URL("../public/dashboard-theme.css", import.meta.url), "utf8");
const shell = await readFile(new URL("../public/index.html", import.meta.url), "utf8");

test("charcoal dark palette is scoped to authenticated dashboard routes", () => {
  assert.match(theme, /html\.dark body\.iea-mode-dashboard/);
  assert.match(theme, /html\[data-theme="dark"\] body\[data-iea-route="dashboard"\]/);
  assert.match(theme, /--iea-shell-bg:\s*#08090b/i);
  assert.match(theme, /--iea-shell-card:\s*#121518/i);
  assert.match(theme, /--iea-shell-card-alt:\s*#191d22/i);
  assert.match(theme, /--iea-shell-border:\s*#252a30/i);
  assert.match(theme, /color-scheme:\s*dark/i);
});

test("dashboard palette does not add global or public-page overrides", () => {
  const dashboardBlock = theme.slice(theme.lastIndexOf("/* Dashboard-only dark palette"));
  assert.doesNotMatch(dashboardBlock, /(^|\n)\s*:root\s*,/);
  assert.doesNotMatch(dashboardBlock, /body\.iea-mode-public|body\.iea-mode-auth|#iea-public-landing/);
  assert.match(shell, /dashboard-theme\.css\?v=20261231-2/);
});
