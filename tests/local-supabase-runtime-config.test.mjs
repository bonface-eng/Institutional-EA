import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const packageJson = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8")
);
const buildScript = await readFile(
  new URL("../scripts/build-static.mjs", import.meta.url),
  "utf8"
);
const runtimeConfig = await readFile(
  new URL("../public/runtime-config.js", import.meta.url),
  "utf8"
);

test("local dev generates Supabase runtime config before starting the static server", () => {
  assert.equal(
    packageJson.scripts.dev,
    "node scripts/build-static.mjs && node server.mjs"
  );
});

test("the runtime config generator reads local env files and public Supabase key names", () => {
  assert.match(buildScript, /\.env\.local/);
  assert.match(buildScript, /\.env/);
  assert.match(buildScript, /VITE_SUPABASE_URL/);
  assert.match(buildScript, /VITE_SUPABASE_PUBLISHABLE_KEY/);
  assert.match(buildScript, /VITE_SUPABASE_ANON_KEY/);
  assert.match(buildScript, /SUPABASE_URL/);
  assert.match(buildScript, /SUPABASE_PUBLISHABLE_KEY/);
  assert.match(buildScript, /SUPABASE_ANON_KEY/);
  assert.match(buildScript, /process\.env\.VERCEL === "1"/);
  assert.match(buildScript, /service_role/);
  assert.match(buildScript, /sb_secret_/);
});

test("checked-in runtime config remains a safe null default and contains no credentials", () => {
  assert.match(runtimeConfig, /supabase:\s*null/);
  assert.doesNotMatch(runtimeConfig, /sb_publishable_|eyJ[A-Za-z0-9_-]{20,}\./);
});
