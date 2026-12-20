import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const vercel = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
const build = await readFile(new URL("../scripts/build-static.mjs", import.meta.url), "utf8");

test("public landing page is present and links to both auth routes", () => {
  assert.match(html, /landing\.id = "iea-public-landing"/);
  assert.match(html, /href="\/get-started"/);
  assert.match(html, /href="\/sign-in"/);
});

test("auth routes use Supabase password authentication and email confirmation", () => {
  assert.match(html, /signInWithPassword/);
  assert.match(html, /auth\.signUp/);
  assert.match(html, /emailRedirectTo:window\.location\.origin \+ "\/auth\/callback"/);
  assert.match(html, /exchangeCodeForSession/);
});

test("dashboard remains gated behind a valid Supabase session", () => {
  assert.match(html, /if \(session\)/);
  assert.match(html, /window\.__IEA_SUPABASE_SESSION = session/);
  assert.match(html, /showOnly\("dashboard"\)/);
  assert.match(html, /redirectTo/);
});

test("layout fixes cover full-width header, overlays and responsive auth forms", () => {
  assert.match(html, /#iea-header \{ left:0 !important; right:0 !important; width:100% !important;/);
  assert.match(html, /#iea-auth-form-container form \{ display:flex; flex-direction:column;/);
  assert.match(html, /@media \(max-width:760px\)/);
  assert.doesNotMatch(html, /left:width:100%|inset-0|display:flex:flex-direction\.column/);
});

test("expired placeholder Supabase key is not shipped in the HTML", () => {
  assert.match(html, /window\.__IEA_CONFIG__\.supabase/);
  assert.doesNotMatch(html, /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9/);
});

test("Vercel builds runtime config and permits the required Supabase SDK and API origins", () => {
  assert.equal(vercel.buildCommand, "npm run build");
  const csp = vercel.headers.find((h) => h.source === "/(.*)").headers.find((h) => h.key === "Content-Security-Policy").value;
  assert.match(csp, /https:\/\/cdn\.jsdelivr\.net/);
  assert.match(csp, /https:\/\/\*\.supabase\.co/);
  assert.match(build, /VITE_SUPABASE_URL/);
  assert.match(build, /VITE_SUPABASE_ANON_KEY/);
});

test("all public navigation destinations are defined as public routes and render content", () => {
  for (const route of ["/features", "/platform", "/pricing", "/about", "/contact", "/terms", "/privacy"]) {
    assert.ok(html.includes('"'+route+'"'), "missing route "+route);
  }
  assert.match(html, /function isMarketingPath\(path\)/);
  assert.match(html, /function renderMarketingPage\(path\)/);
  assert.match(html, /renderMarketingPage\(window\.location\.pathname\)/);
  assert.match(html, /window\.location\.pathname === "\/get-started"/);
});

test("Vercel explicitly rewrites every public, authentication and dashboard route to the app shell", () => {
  const routes = ["/sign-in", "/sign-up", "/get-started", "/forgot-password", "/reset-password", "/auth/callback", "/dashboard", "/features", "/platform", "/pricing", "/about", "/contact", "/terms", "/privacy"];
  for (const route of routes) {
    assert.ok(vercel.rewrites.some((rule) => rule.source === route && rule.destination === "/index.html"), "missing rewrite "+route);
  }
});
