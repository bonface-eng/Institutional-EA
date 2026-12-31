import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const css = await readFile(new URL("../public/assets/index-1dd25618.css", import.meta.url), "utf8");
const dashboardThemeCss = await readFile(new URL("../public/dashboard-theme.css", import.meta.url), "utf8");
const sharedThemeCss = await readFile(new URL("../public/site-theme-tokens.css", import.meta.url), "utf8");
const pricingComparisonCss = await readFile(new URL("../public/pricing-comparison.css", import.meta.url), "utf8");
const pwaManifest = JSON.parse(await readFile(new URL("../public/site.webmanifest", import.meta.url), "utf8"));
const pwaWorker = await readFile(new URL("../public/service-worker.js", import.meta.url), "utf8");
const pwaInstallJs = await readFile(new URL("../public/pwa-install.js", import.meta.url), "utf8");
const pwaInstallCss = await readFile(new URL("../public/pwa-install.css", import.meta.url), "utf8");
const premiumMotionJs = await readFile(new URL("../public/premium-motion.js", import.meta.url), "utf8");
const premiumMotionCss = await readFile(new URL("../public/premium-motion.css", import.meta.url), "utf8");
const heroPhraseJs = await readFile(new URL("../public/hero-phrase-shuffle.js", import.meta.url), "utf8");
const js = await readFile(new URL("../public/assets/index-a574b316.js", import.meta.url), "utf8");
const entJs = await readFile(new URL("../public/entitlements.js", import.meta.url), "utf8");
const pricingJs = await readFile(new URL("../public/pricing-shared.js", import.meta.url), "utf8");
const localMgrJs = await readFile(new URL("../public/local-service-manager.js", import.meta.url), "utf8");
const adapter = await readFile(new URL("../public/electron-api-web.js", import.meta.url), "utf8");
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
  "/downloads",
  "/terms",
  "/privacy",
];

test("Downloads disclosures stay open after the label is clicked and close only on outside interaction or Escape", () => {
  assert.match(html, /details\.iea-downloads-dropdown > summary, details\.iea-mobile-downloads > summary/);
  assert.match(html, /event\.preventDefault\(\);[\s\S]*closeDownloadsDisclosures\(details\);[\s\S]*details\.open = true;/);
  assert.match(html, /document\.addEventListener\("pointerdown",[\s\S]*if \(!inside\) closeDownloadsDisclosures\(null\)/);
  assert.match(html, /if \(event\.key === "Escape"\) closeDownloadsDisclosures\(null\)/);
});

test("public landing page is present, links to auth and marketing routes, and has disclaimer", () => {
  assert.match(html, /id="iea-public-landing"/);
  assert.match(html, /href="\/get-started"/);
  assert.match(html, /href="\/sign-in"/);
  assert.match(html, /Trading involves risk\. Past performance does not guarantee future results\./);
  for (const route of ["/features", "/platform", "/pricing", "/about", "/contact"]) {
    assert.ok(html.includes('href="' + route + '"'), "missing nav link " + route);
  }
});

test("three-tier pricing model uses shared pricing-shared.js with no legacy $50/month or gradients", () => {
  for (const required of [
    "Free Trial",
    "24 hours of full access. No payment required.",
    "Start Free Trial",
    "Starter",
    "$499 one-time payment. 3 trade entries per day. Does not include live charts and market analysis.",
    "Get Starter",
    "Unlimited",
    "$999 one-time payment. Unlimited trade entries. Every feature, including live charts and full market analysis.",
    "Get Unlimited",
    "Most Popular",
    "00:00 UTC",
    "$500",
    "Lifetime access, no expiry",
    "Your access has ended",
  ]) {
    assert.ok(pricingJs.includes(required), "missing pricing text in pricing-shared.js: " + required);
  }
  assert.match(html, /src="\/pricing-shared\.js"/);
  assert.match(html, /src="\/local-service-manager\.js"/);
  assert.match(html, /src="\/entitlements\.js"/);
  assert.match(html, /window\.__IEA_PRICING__\.renderPricingSection/);
  assert.match(entJs, /start_iea_trial/);
  assert.match(entJs, /get_iea_access/);
  assert.match(entJs, /consume_iea_entry/);
  assert.match(entJs, /Your free trial has ended/);
  assert.match(entJs, /Unlock live charts and market analysis with the Unlimited plan/);
  assert.match(entJs, /renderAccountSummaryCard/);
  assert.match(entJs, /renderPricingSection/);
  assert.doesNotMatch(entJs, /iea-upgrade-modal|submit_iea_payment/);
  assert.doesNotMatch(entJs, /gradient/i);
  assert.doesNotMatch(pricingJs, /gradient/i);
  assert.doesNotMatch(localMgrJs, /gradient/i);

  for (const banned of ["$50 ", "$50/", "$50<", "50 USD", "/month", "per month", "Monthly UTC"]) {
    assert.ok(!html.toLowerCase().includes(banned.toLowerCase()), "found legacy pricing in index.html: " + banned);
    assert.ok(!js.toLowerCase().includes(banned.toLowerCase()), "found legacy pricing in JS bundle: " + banned);
    assert.ok(!entJs.toLowerCase().includes(banned.toLowerCase()), "found legacy pricing in entitlements.js: " + banned);
    assert.ok(!pricingJs.toLowerCase().includes(banned.toLowerCase()), "found legacy pricing in pricing-shared.js: " + banned);
  }
  assert.ok(!/\$50\b/.test(html), "found bare $50 in index.html");
  assert.ok(!/\$50\b/.test(js), "found bare $50 in JS bundle");
  assert.ok(!/\$50\b/.test(pricingJs), "found bare $50 in pricing-shared.js");
});

test("landing and shared pricing comparison uses the responsive theme-aware feature matrix", () => {
  assert.ok(html.includes('href="/pricing-comparison.css?v=20261227"'));
  for (const required of [
    "iea-pricing-comparison",
    "iea-comparison-intro",
    "iea-comparison-grid",
    "iea-comparison-plan-head",
    "iea-comparison-row",
    "iea-comparison-feature",
    "iea-comparison-value",
    "data-plan=",
    "Plan feature comparison",
    "Starter allowances reset daily at 00:00 UTC",
  ]) assert.ok(pricingJs.includes(required), "missing comparison structure: " + required);
  for (const feature of [
    "Trade entries per day",
    "Live charts & market analysis",
    "Trading dashboard & history",
    "Built-in risk protection",
    "Support & platform updates",
    "3 (resets 00:00 UTC)",
  ]) assert.ok(pricingJs.includes(feature), "missing comparison feature: " + feature);
  assert.ok(pricingJs.includes('["Trade entries per day", "3 (resets 00:00 UTC)", "Unlimited", "Unlimited"]'), "trade-entry limits must map to Free Trial, Starter, and Unlimited columns in that order");
  for (const token of [
    "--iea-shell-bg",
    "--iea-shell-card",
    "--iea-shell-card-alt",
    "--iea-shell-border",
    "--iea-shell-accent",
    "--iea-shell-success",
    "--iea-shell-muted",
  ]) assert.ok(pricingComparisonCss.includes(token), "missing landing theme token " + token);
  assert.ok(pricingComparisonCss.includes("@media (max-width: 760px)"));
  assert.match(pricingComparisonCss, /prefers-reduced-motion/);
  assert.doesNotMatch(pricingComparisonCss, /linear-gradient|radial-gradient/i);
});

test("wallet payment panel and sign-out error messages are completely removed from active web files", () => {
  const activeFiles = {
    "index.html": html,
    "index-a574b316.js": js,
    "entitlements.js": entJs,
    "pricing-shared.js": pricingJs,
    "local-service-manager.js": localMgrJs,
    "electron-api-web.js": adapter,
  };
  const bannedPatterns = [
    ["TPP26", "iUr"].join(""),
    ["TRC", "20"].join(""),
    ["\\b", "TR", "ON", "\\b"].join(""),
    ["USD", "T"].join(""),
    ["Bin", "ance"].join(""),
    ["TX", "ID"].join(""),
    ["Deposit", " Address"].join(""),
    ["Copy", " Address"].join(""),
    ["couldn", "'t complete ", "sign out"].join(""),
    ["couldn", "'t sign you ", "out"].join(""),
    ["Sign out ", "failed"].join(""),
    ["iea_", "notice"].join(""),
  ].map((term) => new RegExp(term, "i"));
  for (const [name, content] of Object.entries(activeFiles)) {
    for (const re of bannedPatterns) {
      assert.doesNotMatch(content, re, `found banned pattern ${re} in ${name}`);
    }
  }
  assert.match(localMgrJs, /BACKOFF_STEPS_MS = \[2000, 4000, 8000, 16000, 32000, 60000\]/);
  assert.match(localMgrJs, /Open the Institutional EA desktop app on this computer to connect your trading engine\./);
  assert.ok(localMgrJs.includes("analytics\\/equity"), "Starter chart gating must include analytics equity requests");
  assert.match(pricingJs, /snap\.expiresAt \|\| snap\.trialEndsAt/, "expired paid plans must display their explicit expiry date");
});

test("How It Works removes the animated workstation visual and preserves all three steps", () => {
  assert.ok(html.includes("<h2>How It Works</h2>"));
  assert.ok(html.includes("Create an account, connect MT5 and monitor a practice session."));
  assert.ok(!html.includes("iea-workstation-visual"));
  assert.ok(!html.includes("how-it-works-workstation.svg"));
  for (const step of ["Create Your Account", "Connect MetaTrader 5", "Monitor & Stay in Control"]) {
    assert.ok(html.includes(step), "missing How It Works step: " + step);
  }
});

test("hero preserves its original appearance with a bottom-only background fade", () => {
  assert.match(html, /Automated MetaTrader 5 Trading/);
  assert.match(html, /Trade with Structure, Discipline, and Built-In Risk Protection/);
  assert.match(html, /Connect MetaTrader 5, review market structure, manage risk and monitor trading from one dashboard\./);
  assert.match(html, /Starts in practice mode by default\. You stay in control at every step\./);
  assert.match(html, /src="\/Instituitional%20EA%20hero\.mp4\?v=20261223"/);
  assert.match(html, /poster="\/hero-poster\.jpg\?v=20261223"/);
  assert.match(html, /autoplay muted loop playsinline preload="auto"/);
  assert.match(html, /data-iea-hero-video-play/);
  assert.match(html, /var heroVideoHtml = prefersReducedMotion\s*\?\s*""\s*:/);
  assert.match(html, /var heroVideoPlayHtml = prefersReducedMotion\s*\?\s*""\s*:/);
  assert.match(html, /heroVideoHtml \+/);
  assert.match(html, /filter:\s*blur\(3\.5px\)/);
  assert.match(html, /transform:\s*scale\(1\.06\)/);
  assert.match(html, /background-color:\s*#000000/);
  assert.match(html, /--iea-shell-public-header-offset:\s*var\(--iea-shell-header-h\)/);
  assert.match(html, /padding-top:\s*var\(--iea-shell-public-header-offset\)/);
  assert.match(html, /min-height:\s*calc\(100vh - var\(--iea-shell-public-header-offset\)\)/);
  assert.match(html, /min-height:\s*calc\(100svh - var\(--iea-shell-public-header-offset\)\)/);
  assert.match(html, /@media \(max-width: 1100px\)[\s\S]*?--iea-shell-public-header-offset:\s*72px/);
  assert.match(html, /@media \(max-width: 600px\)[\s\S]*?--iea-shell-public-header-offset:\s*70px/);
  assert.match(html, /border-bottom:\s*1px solid var\(--iea-shell-border\)/);
  assert.match(html, /linear-gradient\([\s\S]*to bottom,[\s\S]*transparent 72%,[\s\S]*var\(--iea-shell-bg\) 100%/);
  assert.match(html, /linear-gradient\([\s\S]*rgba\(0,\s*0,\s*0,\s*0\.56\)/);
  assert.doesNotMatch(html.match(/\.iea-hero-overlay\s*\{[\s\S]*?\n      \}/)?.[0] || "", /to right|radial-gradient/i);
  assert.match(html, /prefers-reduced-motion:\s*reduce/);
});

test("hero headline rotates through five marketing phrases every five seconds", () => {
  assert.ok(html.includes('<h1 class="iea-hero-phrase-shuffle" data-iea-hero-shuffle>'));
  assert.ok(html.includes('<span class="iea-hero-phrase" aria-live="off">Trade with Structure, Discipline, and Built-In Risk Protection</span>'));
  assert.doesNotMatch(html, /iea-hero-typewriter|iea-hero-word/);
  assert.doesNotMatch(premiumMotionJs, /animateHeroHeadline|iea-hero-typewriter/);
  assert.doesNotMatch(premiumMotionCss, /iea-hero-typewriter|iea-hero-word/);
  assert.ok(html.includes('src="/hero-phrase-shuffle.js?v=20261227-2"'));
  for (const phrase of [
    "Trade with Structure, Discipline, and Built-In Risk Protection",
    "Trade Smarter with Precision, Control, and Risk-First Protection",
    "Bring Institutional Discipline to Every Trading Decision",
    "Navigate the Markets with Clarity, Confidence, and Control",
    "Build Consistency with Structured Strategies and Intelligent Risk Management",
  ]) assert.ok(heroPhraseJs.includes(phrase), "missing rotating hero phrase: " + phrase);
  assert.ok(heroPhraseJs.includes("}, 5000);"), "phrases must rotate every five seconds");
  assert.ok(heroPhraseJs.includes("next === current"), "the next phrase must differ from the current phrase");
  assert.ok(heroPhraseJs.includes("prefers-reduced-motion"));
  assert.ok(premiumMotionCss.includes(".iea-hero-phrase.is-changing"));
  assert.ok(premiumMotionCss.includes("transition: opacity 380ms ease"));
});

test("all asset references in index.html are root-relative for nested routes", () => {
  assert.doesNotMatch(html, /(src|href)="\.\//);
  assert.match(html, /src="\/runtime-config\.js"/);
  assert.match(html, /src="\/pricing-shared\.js"/);
  assert.match(html, /src="\/local-service-manager\.js"/);
  assert.match(html, /src="\/electron-api-web\.js(?:\?v=[\w.-]+)?"/);
  assert.match(html, /src="\/assets\/index-a574b316\.js(?:\?[^"]*)?"/);
  assert.match(html, /href="\/assets\/index-1dd25618\.css"/);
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

test("sign out clears state, preserves theme, hard-redirects to /, and never opens pairing", () => {
  assert.match(html, /window\.location\.replace\("\/"\)/);
  assert.match(html, /k !== "institutional_ea_theme"/);
  assert.match(html, /iea:stop-background/);
  assert.match(html, /pageshow/);
  assert.match(js, /window\.signOut/);
  assert.doesNotMatch(js, /else ae\(!0\)/);
});

test("Cloud Pairing modal, triggers, and API methods are completely removed", () => {
  for (const term of [
    "Cloud Pairing",
    "6-Character Pairing Code",
    "AFX982",
    "Pair Desktop",
    "Bot Management",
    "authenticate this companion",
    "Pair Device",
    "Agent Cloud Pairing",
    "getPairingStatus",
    "submitPairingCode",
    "disconnectPairing",
    "onPairingStatusChanged",
  ]) {
    assert.ok(!js.toLowerCase().includes(term.toLowerCase()), "found removed term in JS bundle: " + term);
    assert.ok(!html.toLowerCase().includes(term.toLowerCase()), "found removed term in index.html: " + term);
    assert.ok(!adapter.toLowerCase().includes(term.toLowerCase()), "found removed term in adapter: " + term);
  }
  assert.ok(!js.includes("PairingModal"), "found PairingModal in bundle");
  assert.ok(!js.includes("isPairingOpen"), "found isPairingOpen in bundle");
  assert.ok(js.includes("iea:stop-background"), "bundle must listen to iea:stop-background");
  assert.doesNotMatch(html, /navigator\.serviceWorker\.getRegistrations/, "legacy global service-worker cleanup must stay removed");
});

test("cross-platform PWA manifest, install guidance and service worker are configured safely", () => {
  assert.match(html, /<link rel="manifest" href="\/site\.webmanifest"/);
  assert.match(html, /apple-mobile-web-app-capable/);
  assert.match(html, /apple-touch-icon/);
  assert.match(html, /src="\/pwa-install\.js"/);
  assert.match(pwaInstallJs, /navigator\.serviceWorker\.register/);
  assert.match(pwaInstallJs, /beforeinstallprompt/);
  assert.match(pwaInstallJs, /appinstalled/);
  assert.match(pwaInstallJs, /navigator\.standalone/);
  assert.match(pwaInstallJs, /Add to Home Screen/);
  assert.match(pwaInstallJs, /Add to Dock/);
  assert.match(pwaInstallJs, /iea-pwa-install-banner/);
  assert.match(pwaInstallCss, /position:\s*fixed/);
  assert.match(pwaInstallCss, /z-index:\s*4000/);
  assert.match(pwaInstallCss, /safe-area-inset-bottom/);
  assert.equal(pwaManifest.display, "standalone");
  assert.equal(pwaManifest.start_url, "/");
  assert.equal(pwaManifest.scope, "/");
  assert.ok(pwaManifest.icons.some((icon) => icon.sizes === "192x192"));
  assert.ok(pwaManifest.icons.some((icon) => icon.sizes === "512x512"));
  assert.match(pwaWorker, /CACHE_PREFIX/);
  assert.match(pwaWorker, /request\.mode === "navigate"/);
  assert.match(pwaWorker, /key\.startsWith\(CACHE_PREFIX\)/);
  assert.match(pwaWorker, /url\.pathname !== "\/runtime-config\.js"/);
  assert.doesNotMatch(pwaWorker, /api\//i);
  assert.ok(vercel.headers.some((entry) => entry.source === "/service-worker.js" &&
    entry.headers.some((header) => header.key === "Service-Worker-Allowed" && header.value === "/")));
  assert.ok(vercel.headers.some((entry) => entry.source === "/site.webmanifest" &&
    entry.headers.some((header) => header.key === "Content-Type" && header.value === "application/manifest+json")));
});

test("hero edge gradients are isolated from pricing styles and theme toggle shares institutional_ea_theme", () => {
  assert.doesNotMatch(pricingJs, /gradient/i);
  assert.doesNotMatch(css, /gradient/i);
  assert.match(html, /data-iea-theme-toggle/);
  assert.match(html, /institutional_ea_theme/);
  assert.match(html, /prefers-color-scheme: light/);
  assert.match(html, /#000000/);
});

test("dashboard and every authenticated route inherit the landing page dark and light theme", () => {
  assert.match(html, /href="\/dashboard-theme\.css\?v=20261231-3"/);
  assert.match(html, /institutional_ea_theme/);
  assert.match(js, /const x1=T\.createContext/);
  assert.match(js, /pr="institutional_ea_theme"/);
  assert.match(js, /data-theme/);
  assert.match(dashboardThemeCss, /html\.dark,[\s\S]*?--iea-bg-canvas:\s*var\(--iea-shell-bg\)/);
  assert.match(dashboardThemeCss, /html\.light,[\s\S]*?--iea-bg-canvas:\s*var\(--iea-shell-bg\)/);
  for (const token of [
    "--iea-surface-card",
    "--iea-surface-card-alt",
    "--iea-surface-inset",
    "--iea-sidebar-bg",
    "--iea-sidebar-text",
    "--iea-text-primary",
    "--iea-text-secondary",
    "--iea-accent-primary",
    "--iea-chart-bg",
    "--iea-tooltip-bg",
    "--institutional-ea-bg",
    "--institutional-ea-card",
  ]) {
    assert.ok(dashboardThemeCss.includes(token), "missing shared dashboard theme token " + token);
  }
  assert.match(dashboardThemeCss, /body\.iea-mode-dashboard #root/);
  assert.match(dashboardThemeCss, /body\[data-iea-route="dashboard"\] #root/);
  assert.match(dashboardThemeCss, /\[class~="bg-\[#0A0A0C\]"\]/);
  assert.match(dashboardThemeCss, /\[class~="text-\[#E5E7EB\]"\]/);
  assert.match(dashboardThemeCss, /\[class~="border-white\/10"\]/);
  assert.doesNotMatch(dashboardThemeCss, /LIVE_TRADING_ENABLED|EXECUTION_MODE|supabase|fetch\(/i);
});

test("user-visible copy contains no developer-facing jargon", () => {
  for (const jargon of [
    "Svc Offline",
    "Cached DEMO",
    "DEMO LOCK",
    "LIVE_TRADING_ENABLED",
    "OHLC bars",
    "Drawings sync issue",
    "LOCALHOST ONLY",
    "R9.3",
    "v1.3 · DEMO",
    "v1.3.5",
  ]) {
    assert.ok(!js.includes(jargon), "found developer jargon in JS bundle: " + jargon);
    assert.ok(!html.includes(jargon), "found developer jargon in index.html: " + jargon);
  }
  for (const jargon of ["localhost", "127.0.0.1", "SQLite", "TODO", "lorem"]) {
    assert.ok(!html.toLowerCase().includes(jargon.toLowerCase()), "found developer jargon in index.html: " + jargon);
  }
  assert.doesNotMatch(html.replace(/flowType:\s*"pkce"/g, ""), /pkce/i);
});

test("Supabase auth events are subscribed before session restoration and win restore races", () => {
  const subscriptionIndex = html.indexOf("supa.auth.onAuthStateChange(function (event, session)");
  const restoreIndex = html.indexOf("var response = await supa.auth.getSession()");
  assert.ok(subscriptionIndex >= 0 && restoreIndex >= 0);
  assert.ok(subscriptionIndex < restoreIndex, "auth listener must be installed before getSession()");
  assert.match(html, /var authStateRevision = 0/);
  assert.match(html, /event === "INITIAL_SESSION"/);
  assert.match(html, /authStateRevision === restoreRevision/);
  assert.match(html, /Fail closed only when Supabase has not supplied a newer auth event/);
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
  assert.doesNotMatch(html, /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9/);
  assert.match(html, /window\.__IEA_CONFIG__\.supabase/);
  assert.match(html, /#iea-header \{ left:0 !important; right:0 !important; width:100% !important;/);
  assert.match(html, /#iea-auth-form-container form \{ display:flex; flex-direction:column;/);
  assert.match(html, /@media \(max-width: 760px\)/);
});

test("Vercel disables cleanUrls conflict and rewrites SPA routes cleanly without breaking API/assets", () => {
  assert.equal(vercel.buildCommand, "npm run build");
  assert.equal(vercel.outputDirectory, "dist");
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
  assert.ok(!catchAll.source.includes("\\\\"), "catch-all regex must not contain double-escaped backslashes");
  const re = new RegExp("^" + catchAll.source + "$");
  assert.ok(re.test("/positions"));
  assert.ok(re.test("/sign-in"));
  assert.ok(!re.test("/api/health"));
  assert.ok(!re.test("/assets/index-a574b316.js"));
  assert.ok(!re.test("/runtime-config.js"));
  assert.ok(!re.test("/institutional-ea-logo.png"));
});

test("Vercel CSP permits Supabase SDK and API origins and build script blocks service_role keys", () => {
  const csp = vercel.headers
    .find((h) => h.source === "/(.*)")
    .headers.find((h) => h.key === "Content-Security-Policy").value;
  assert.match(csp, /https:\/\/cdn\.jsdelivr\.net/);
  assert.match(csp, /https:\/\/\*\.supabase\.co/);
  assert.match(csp, /wss:\/\/\*\.supabase\.co/);
  assert.match(csp, /connect-src 'self'/);
  assert.ok(csp.includes("https://api.institutionalea.com"));
  assert.match(build, /VITE_API_BASE/);
  assert.ok(adapter.includes("https://api.institutionalea.com"));
  assert.doesNotMatch(csp, /127\.0\.0\.1:8765|localhost:8765|institutional-ea\.yourdomain\.com/);
  assert.match(build, /VITE_SUPABASE_URL/);
  assert.match(build, /VITE_SUPABASE_ANON_KEY/);
  assert.match(build, /process\.env\.VERCEL === "1"/);
  assert.match(build, /Production deployment is missing Supabase browser configuration/);
  assert.match(build, /VITE_SUPABASE_PUBLISHABLE_KEY/);
  assert.match(build, /service_role/);
  assert.match(build, /sb_secret_/);
});

test("all public marketing and legal routes define real content and aliases", () => {
  for (const route of ["/features", "/platform", "/pricing", "/about", "/contact", "/downloads", "/terms", "/privacy"]) {
    assert.ok(html.includes('"' + route + '":'), "missing marketing route definition " + route);
  }
  for (const alias of ["/home", "/index.html", "/login", "/signin", "/signup", "/register", "/auth/sign-in", "/auth/sign-up", "/docs"]) {
    assert.ok(html.includes('"' + alias + '":'), "missing route alias " + alias);
  }
});


test("public, authentication and dashboard surfaces share the dashboard brand palette in both themes", () => {
  assert.ok(html.includes('href="/site-theme-tokens.css?v=20261231-1"'));
  for (const token of [
    "--iea-shell-bg", "--iea-shell-card", "--iea-shell-card-alt",
    "--iea-shell-header-bg", "--iea-shell-input-bg", "--iea-shell-text",
    "--iea-shell-accent", "--iea-shell-accent-soft", "--iea-shell-border",
  ]) assert.ok(sharedThemeCss.includes(token), "missing shared brand token " + token);
  assert.ok(sharedThemeCss.includes("html.dark,"));
  assert.ok(sharedThemeCss.includes("--iea-shell-bg: #0A0A0C"));
  assert.ok(sharedThemeCss.includes("html.light,"));
  assert.ok(sharedThemeCss.includes("--iea-shell-bg: #F4F7FB"));
  assert.ok(sharedThemeCss.includes("--iea-shell-accent: #2563EB"));
  assert.ok(dashboardThemeCss.includes("--iea-bg-canvas: var(--iea-shell-bg)"));
  assert.ok(sharedThemeCss.includes("body.iea-mode-public"));
  assert.ok(sharedThemeCss.includes("body.iea-mode-auth"));
  assert.doesNotMatch(sharedThemeCss, /(^|\\n)\\s*(animation|transition)\\s*:/i);
  assert.doesNotMatch(sharedThemeCss, /@keyframes/i);
  assert.ok(html.includes('href="/premium-motion.css?v=20261227-3"'));
});
