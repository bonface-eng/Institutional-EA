import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const vercel = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));

test("desktop and mobile headers expose all four download platforms", () => {
  for (const platform of ["windows", "macos", "android", "ios"]) {
    assert.ok(html.includes('href="/downloads#' + platform + '"'), "missing " + platform + " option");
  }
  assert.match(html, /iea-downloads-dropdown/);
  assert.match(html, /iea-mobile-downloads/);
  assert.match(html, /data-iea-path="\/downloads"/);
});

test("downloads route distinguishes supported Windows from upcoming native apps", () => {
  assert.match(html, /function renderDownloadsPage\(\)/);
  assert.match(html, /Windows · Supported/);
  assert.match(html, /macOS/);
  assert.match(html, /Android/);
  assert.match(html, /iOS/);
  assert.match(html, /Coming soon/);
  assert.doesNotMatch(html, /installer is undergoing release-signing and publication checks/i);
  assert.match(html, /href="https:\/\/github\.com\/bonface-eng\/Institutional-EA\/releases\/download\/Setup\.exe\/Institutional\.EA\.exe"/);
  assert.match(html, /Download for Windows/);
  assert.match(html, /Windows x64/);
  assert.ok(vercel.rewrites.some((rule) => rule.source === "/downloads" && rule.destination === "/index.html"));
});

test("downloads copy separates local desktop execution from cloud-hosted trading", () => {
  assert.match(html, /Local Windows execution/);
  assert.match(html, /Web dashboard and cloud services/);
  assert.match(html, /does not provision a cloud trading server/i);
  assert.match(html, /separately provisioned and configured server runtime/i);
  assert.match(html, /PC must stay on/);
});
