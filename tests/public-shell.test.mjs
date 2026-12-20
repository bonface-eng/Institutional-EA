import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const vercel = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
const build = await readFile(new URL("../scripts/build-static.mjs", import.meta.url), "utf8");

const REQUIRED_ROUTES = [
  "/sign-in",
  "/sign-up",
  "/get-started",
  "/forgot-password",
  "/reset-password",
  "/auth/callback",
  "/dashboard",
  "/features",
  "/platform",
  "/pricing",
  "/about",
  "/contact",
  "/terms",
  "/privacy",
];

test("public landing page is present and links to auth and marketing routes", () => {
  assert.match(html, /id="iea-public-landing"/);
  assert.match(html, /href="\/get-started"/);
  assert.match(html, /href="\/sign-in"/);
  for (const route of ["/features", "/platform", "/pricing", "/about", "/contact"]) {
    assert.ok(html.includes('href="' + route + '"'), "missing nav link " + route);
  }
});

test("all asset references in index.html are root-relative for nested routes", () => {
  assert.doesNotMatch(html, /(src|href)="\.\//);
  assert.match(html, /src="\/runtime-config\.js"/);
  assert.match(html, /src="\/electron-api-web\.js"/);
  assert.match(html, /src="\/assets\/index-ZucdWRb2\.js"/);
  assert.match(html, /href="\/assets\/index-CDnS1tZn\.css"/);
  assert.match(html, /src="\/institutional-ea-logo\.png"/);
});

test("auth routes use Supabase password authentication, recovery, and email confirmation", () => {
  assert.match(html, /signInWithPassword/);
  assert.match(html, /auth\.signUp/);
  assert.match(html, /resetPasswordForEmail/);
  assert.match(html, /auth\.updateUser/);
  assert.match(html, /emailRedirectTo:\s*window\.location\.origin \+ "\/auth\/callback"/);
  assert.match(html, /exchangeCodeForSession/);
  assert.match(html, /data-toggle-password/);
});

test("dashboard remains gated behind a valid Supabase session with safe redirectTo", () => {
  assert.match(html, /window\.__IEA_SUPABASE_SESSION = session/);
  assert.match(html, /showOnly\("dashboard"\)/);
  assert.match(html, /redirectTo/);
  assert.match(html, /u\.origin !== window\.location\.origin/);
  assert.match(html, /isAuthPath\(u\.pathname\)/);
});

test("no broken legacy inline scripts or malformed CSS remain", () => {
  assert.doesNotMatch(html, /left:width:100%|inset-0|display:flex:flex-direction\.column|textTextContent/);
  assert.doesNotMatch(html, /currentAuthTab\s*=/);
  assert.doesNotMatch(html, /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9/);
  assert.match(html, /window\.__IEA_CONFIG__\.supabase/);
  assert.match(html, /#iea-header \{ left:0 !important; right:0 !important; width:100% !important;/);
  assert.match(html, /#iea-auth-form-container form \{ display:flex; flex-direction:column;/);
  assert.match(html, /@media \(max-width: 760px\)/);
});

test("Vercel disables cleanUrls conflict and rewrites SPA routes cleanly without breaking API/assets", () => {
  assert.equal(vercel.buildCommand, "npm run build");
  assert.equal(vercel.outputDirectory, "public");
  assert.equal(vercel.cleanUrls, false);
  assert.equal(vercel.trailingSlash, false);

  for (const route of REQUIRED_ROUTES) {
    assert.ok(
      vercel.rewrites.some((rule) => rule.source === route && rule.destination === "/index.html"),
      "missing rewrite for " + route
    );
  }

  const catchAll = vercel.rewrites[vercel.rewrites.length - 1];
  assert.equal(catchAll.destination, "/index.html");
  // Ensure regex is properly escaped (single backslash dot in decoded string, not double backslash).
  assert.ok(!catchAll.source.includes("\\\\"), "catch-all regex must not contain double-escaped backslashes");
  const re = new RegExp("^" + catchAll.source + "$");
  assert.ok(re.test("/positions"), "catch-all should match /positions");
  assert.ok(re.test("/sign-in"), "catch-all should match /sign-in");
  assert.ok(!re.test("/api/health"), "catch-all must NOT match /api/health");
  assert.ok(!re.test("/assets/index-ZucdWRb2.js"), "catch-all must NOT match /assets/*");
  assert.ok(!re.test("/runtime-config.js"), "catch-all must NOT match /runtime-config.js");
  assert.ok(!re.test("/institutional-ea-logo.png"), "catch-all must NOT match images");
});

test("Vercel CSP permits Supabase SDK and API origins and build script blocks service_role keys", () => {
  const csp = vercel.headers
    .find((h) => h.source === "/(.*)")
    .headers.find((h) => h.key === "Content-Security-Policy").value;
  assert.match(csp, /https:\/\/cdn\.jsdelivr\.net/);
  assert.match(csp, /https:\/\/\*\.supabase\.co/);
  assert.match(csp, /wss:\/\/\*\.supabase\.co/);
  assert.match(build, /VITE_SUPABASE_URL/);
  assert.match(build, /VITE_SUPABASE_ANON_KEY/);
  assert.match(build, /service_role/);
  assert.match(build, /sb_secret_/);
});

test("all public marketing and legal routes define real content", () => {
  for (const route of ["/features", "/platform", "/pricing", "/about", "/contact", "/terms", "/privacy"]) {
    assert.ok(html.includes('"' + route + '":'), "missing marketing route definition " + route);
  }
  assert.match(html, /function isMarketingPath\(path\)/);
  assert.match(html, /function renderMarketingPage\(path\)/);
  for (const alias of ["/home", "/index.html", "/login", "/signin", "/signup", "/register", "/auth/sign-in", "/auth/sign-up", "/docs"]) {
    assert.ok(html.includes('"' + alias + '":'), "missing route alias " + alias);
  }
});
