import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const adapter=await readFile(new URL("../public/electron-api-web.js",import.meta.url),"utf8");
const bundle=await readFile(new URL("../public/assets/index-a574b316.js",import.meta.url),"utf8");
const api=await readFile(new URL("../api/[...path].js",import.meta.url),"utf8");
test("web adapter is installed without runtime configuration and prevents browser mock mode",()=>{
  assert.match(adapter,/window\\.__IEA_WEB_MODE__ = true/);
  assert.doesNotMatch(adapter,/__IEA_CONFIG__\\s*===\\s*["']undefined["']\\)\\s*return/);
  assert.match(bundle,/!!window\\.electronAPI&&!window\\.__IEA_WEB_MODE__/);
});
test("web account metrics contain no fabricated balance or equity defaults",()=>{
  assert.doesNotMatch(adapter,/balance\\s*:\\s*10000|equity\\s*:\\s*10000/);
  assert.match(adapter,/Account metrics are unavailable/);
  assert.match(api,/balance:finiteNumberOrNull\\(account\\.balance\\)/);
  assert.match(api,/equity:finiteNumberOrNull\\(account\\.equity\\)/);
});
test("web trading controls are disabled and mutation requests fail closed",()=>{
  assert.match(adapter,/MUTATING_CONTROL_LABEL/);
  assert.match(adapter,/element\\.disabled=true/);
  assert.match(adapter,/data-iea-readonly-control/);
  assert.match(adapter,/method !== "GET"[\\s\\S]*?READ_ONLY_ENFORCED/);
});
test("web authentication delegates to the active Supabase client rather than mock success",()=>{
  assert.match(adapter,/client\\.auth\\.signInWithPassword/);
  assert.match(adapter,/client\\.auth\\.signUp/);
  assert.match(adapter,/client\\.auth\\.signOut/);
  assert.match(adapter,/client\\.auth\\.resetPasswordForEmail/);
});
