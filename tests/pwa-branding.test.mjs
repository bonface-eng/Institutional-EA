import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const logo = "/institutional-ea-logo.png";

test("PWA manifest uses the official Institutional EA logo at install sizes", async () => {
  const manifest = JSON.parse(await read("../public/site.webmanifest"));
  assert.ok(manifest.icons.some((icon) => icon.src === logo && icon.sizes === "192x192" && icon.type === "image/png"));
  assert.ok(manifest.icons.some((icon) => icon.src === logo && icon.sizes === "512x512" && icon.type === "image/png"));
  assert.ok(manifest.icons.every((icon) => icon.src === logo), "all install icons must use the official logo");
});

test("browser and Apple touch icons use the official Institutional EA logo", async () => {
  const html = await read("../public/index.html");
  assert.match(html, /rel="icon" type="image\/png" href="\/institutional-ea-logo\.png"/);
  assert.match(html, /rel="apple-touch-icon" href="\/institutional-ea-logo\.png"/);
  assert.doesNotMatch(html, /pwa-icon-(?:192|512)\.svg/);
});

test("PWA install banner displays the same official logo", async () => {
  const install = await read("../public/pwa-install.js");
  assert.match(install, /<img src="\/institutional-ea-logo\.png"/);
  assert.doesNotMatch(install, /pwa-icon-(?:192|512)\.svg/);
});

test("service worker precaches the official logo and rotates the static cache", async () => {
  const worker = await read("../public/service-worker.js");
  assert.match(worker, /CACHE_NAME = CACHE_PREFIX \\+ "v3"/);
  assert.match(worker, /PRECACHE_URLS = \["\/site\.webmanifest", "\/institutional-ea-logo\.png"\]/);
  assert.doesNotMatch(worker, /pwa-icon-(?:192|512)\.svg/);
});
