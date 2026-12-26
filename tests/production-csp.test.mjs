import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const vercel = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");

function collectCspHeaders(config) {
  const matches = [];
  for (const rule of config.headers || []) {
    for (const header of rule.headers || []) {
      if (String(header.key).toLowerCase() === "content-security-policy") {
        matches.push({ source: rule.source, value: header.value });
      }
    }
  }
  return matches;
}

test("Vercel defines exactly one enforced production CSP", () => {
  const policies = collectCspHeaders(vercel);
  assert.equal(policies.length, 1, "Keep one authoritative CSP header in vercel.json");
  assert.equal(policies[0].source, "/(.*)", "Apply CSP consistently to every frontend route");
});

test("production CSP authorizes only the real central API and required Supabase origins", () => {
  const [policy] = collectCspHeaders(vercel);
  const value = policy.value;

  assert.match(value, /(?:^|;)\s*default-src 'self'(?:;|$)/);
  assert.match(value, /connect-src 'self' https:\/\/api\.institutionalea\.com https:\/\/\*\.supabase\.co wss:\/\/\*\.supabase\.co(?:;|$)/);
  assert.match(value, /base-uri 'self'/);
  assert.match(value, /object-src 'none'/);
  assert.match(value, /form-action 'self'/);
  assert.match(value, /frame-ancestors 'none'/);
  assert.doesNotMatch(value, /yourdomain\.com|127\.0\.0\.1|localhost|mt5-api\.institutionalea\.com/i);
});

test("frontend document does not add a second meta-delivered CSP", () => {
  assert.doesNotMatch(html, /http-equiv\s*=\s*["']?content-security-policy/i);
});
