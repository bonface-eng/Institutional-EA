import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { fingerprintDashboardAssets } from "../scripts/fingerprint-dashboard-assets.mjs";

test("dashboard URLs change with asset content and source HTML stays untouched", async () => {
  const dir = await mkdtemp(join(tmpdir(), "iea-assets-"));
  const base = pathToFileURL(dir + "/");
  try {
    await mkdir(new URL("assets/", base));
    await writeFile(new URL("index.html", base), '<script src="/assets/index-a574b316.js"></script><link href="/dashboard-theme.css?v=old">');
    await writeFile(new URL("assets/index-a574b316.js", base), "first");
    await writeFile(new URL("dashboard-theme.css", base), "body{}");
    await fingerprintDashboardAssets(base);
    const first = await readFile(new URL("index.html", base), "utf8");
    assert.match(first, /index-a574b316\.js\?v=[a-f0-9]{20}/);
    assert.match(first, /dashboard-theme\.css\?v=[a-f0-9]{20}/);
    await writeFile(new URL("assets/index-a574b316.js", base), "second");
    await fingerprintDashboardAssets(base);
    const second = await readFile(new URL("index.html", base), "utf8");
    assert.notEqual(first, second);
    assert.equal(first.match(/dashboard-theme\.css\?v=[a-f0-9]{20}/)[0], second.match(/dashboard-theme\.css\?v=[a-f0-9]{20}/)[0]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
