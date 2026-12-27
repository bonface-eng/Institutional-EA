import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("../public/service-worker.js", import.meta.url), "utf8");
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");

test("service worker only handles same-origin public static assets", () => {
  assert.match(worker, /request\.method !== "GET" \|\| request\.mode === "navigate"/);
  assert.match(worker, /url\.pathname !== "\/runtime-config\.js"/);
  assert.match(worker, /url\.origin === self\.location\.origin/);
  assert.doesNotMatch(worker, /api\.institutionalea\.com|supabase\.co/);
});

test("versioned static assets are served from cache while revalidating in background", () => {
  assert.match(worker, /institutional-ea-static-v2/);
  assert.match(worker, /const versioned = url\.searchParams\.has\("v"\)/);
  assert.match(worker, /if \(versioned && cached\)/);
  assert.match(worker, /event\.waitUntil\(fetchAndCache\(request, cache\)\.catch\(\(\) => \{\}\)\)/);
  assert.match(worker, /return cached/);
});

test("unversioned public assets retain network-first refresh with offline fallback", () => {
  assert.match(worker, /return await fetchAndCache\(request, cache\)/);
  assert.match(worker, /if \(cached\) return cached/);
});

test("desktop Downloads disclosure closes when the mouse leaves it", () => {
  assert.match(html, /document\.addEventListener\("pointerout"/);
  assert.match(html, /event\.pointerType !== "mouse"/);
  assert.match(html, /dropdown\.removeAttribute\("open"\)/);
});
