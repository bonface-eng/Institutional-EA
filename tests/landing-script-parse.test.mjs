import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
test("all inline scripts parse before the landing screen boots", () => {
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length > 0);
  for (const [, attrs, body] of scripts) {
    if (/\btype=["']application\/ld\+json["']/i.test(attrs)) {
      assert.doesNotThrow(() => JSON.parse(body));
      continue;
    }
    if (/\bsrc=/.test(attrs) || !body.trim()) continue;
    assert.doesNotThrow(() => new vm.Script(body));
  }
});
