import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const adapter=await readFile(new URL("../public/electron-api-web.js",import.meta.url),"utf8");
const bundle=await readFile(new URL("../public/assets/index-a574b316.js",import.meta.url),"utf8");
const api=await readFile(new URL("../api/[...path].js",import.meta.url),"utf8");
const css=await readFile(new URL("../public/assets/index-1dd25618.css",import.meta.url),"utf8");
test("web adapter is installed without runtime configuration and prevents browser mock mode",()=>{
  assert.ok(adapter.includes("window.__IEA_WEB_MODE__ = true"));
  assert.ok(!adapter.includes('if (typeof window.__IEA_CONFIG__ === "undefined") return;'));
  assert.ok(bundle.includes('isElectron:()=>typeof window<"u"&&!!window.electronAPI&&!window.__IEA_WEB_MODE__'));
});
test("web adapter uses the central API origin and never sends browser cookies",()=>{
  assert.ok(adapter.includes('"https://api.institutionalea.com"'));
  assert.ok(adapter.includes('credentials:"omit"'));
  assert.ok(adapter.includes('mode:"cors"'));
  assert.ok(!adapter.includes('credentials:"same-origin"'));
});

test("web account metrics contain no fabricated balance or equity defaults",()=>{
  assert.ok(!adapter.includes("balance: 10000"));
  assert.ok(!adapter.includes("equity: 10000"));
  assert.ok(adapter.includes("Account metrics are unavailable."));
  assert.ok(api.includes("balance:finiteNumberOrNull(account.balance)"));
  assert.ok(api.includes("equity:finiteNumberOrNull(account.equity)"));
});
test("web dashboard forwards authenticated account controls and no longer forces read-only mode",()=>{
  assert.ok(adapter.includes('["GET", "POST"].includes(method)'));
  assert.ok(adapter.includes('gatewayFetch("/api/engine/start"'));
  assert.ok(adapter.includes('gatewayFetch("/api/config/apply"'));
  assert.ok(adapter.includes('gatewayFetch("/api/trades/close-all-bot"'));
  assert.ok(adapter.includes('gatewayFetch("/api/mt5/deploy-ea"'));
  assert.ok(adapter.includes('fetchOptions.body = typeof init.body === "string" ? init.body : JSON.stringify(init.body)'));
  assert.ok(!adapter.includes("MUTATING_CONTROL_LABEL"));
  assert.ok(!adapter.includes("enforceReadOnlyControls"));
  assert.ok(!adapter.includes("READ_ONLY_ENFORCED"));
  assert.ok(!adapter.includes("iea-web-read-only"));
});
test("dashboard reuses the shell-authenticated session instead of performing a second fragile session restore",()=>{
  const stateStart=adapter.indexOf("cloudGetState: async");
  const stateEnd=adapter.indexOf("cloudSignInBrowser:",stateStart);
  const stateSource=adapter.slice(stateStart,stateEnd);
  assert.ok(stateSource.indexOf("window.__IEA_SUPABASE_SESSION") < stateSource.indexOf("client.auth.getSession()"));
  assert.ok(stateSource.includes("cachedSession.access_token && cachedSession.user"));
  assert.ok(stateSource.includes("window.__IEA_SUPABASE_SESSION = session"));
});

test("web authentication delegates to the active Supabase client rather than mock success",()=>{
  assert.ok(adapter.includes("client.auth.signInWithPassword"));
  assert.ok(adapter.includes("client.auth.signUp"));
  assert.ok(adapter.includes("client.auth.signOut"));
  assert.ok(adapter.includes("client.auth.resetPasswordForEmail"));
});

test("web adapter exposes RLS-authorized account discovery and explicit account selection",()=>{
  assert.ok(adapter.includes('getTradingAccounts: async () =>'));
  assert.ok(adapter.includes('setActiveTradingAccount: async (accountId) =>'));
  assert.ok(adapter.includes('error:"ACCOUNT_ACCESS_DENIED"'));
  assert.ok(adapter.includes('url.searchParams.set("accountId", activeAccountSelection.accountId)'));
  assert.ok(adapter.includes('window.addEventListener("supabase:sign-out", clearActiveTradingAccount)'));
  assert.ok(adapter.includes('sessionStorage.setItem(ACCOUNT_SELECTION_KEY'));
});

test("bundled dashboard API requests use the authenticated Vercel proxy in web mode",()=>{
  assert.ok(adapter.includes("controlRequest: async (method, apiPath, body)"));
  assert.ok(adapter.includes("gatewayFetch(String(apiPath || \"\"), init)"));
  assert.ok(adapter.includes("error.code = data?.error || \"VPS_API_REQUEST_FAILED\""));
  assert.ok(adapter.includes("const localPattern = /^http:\\/\\/(127\\.0\\.0\\.1|localhost):8765/"));
  assert.ok(adapter.includes("const finalUrl = new URL(parsed.pathname + parsed.search, apiOrigin).href"));
  assert.ok(bundle.includes("window.electronAPI)!=null&&c.controlRequest"));
});

test("account routing URL is rebuilt after Supabase identity validation",()=>{
  const fetchStart=adapter.indexOf("async function gatewayFetch");
  const fetchEnd=adapter.indexOf("// Poll the authenticated read-only API",fetchStart);
  const fetchSource=adapter.slice(fetchStart,fetchEnd);
  const tokenValidationIndex=fetchSource.indexOf("await getAccessToken()");
  assert.ok(tokenValidationIndex >= 0);
  assert.ok(fetchSource.indexOf("url = buildUrl(endpoint)",tokenValidationIndex) > tokenValidationIndex);
});
