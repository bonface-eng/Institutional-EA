import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const bundle = await readFile(new URL("../public/assets/index-a574b316.js", import.meta.url), "utf8");
const shell = await readFile(new URL("../public/index.html", import.meta.url), "utf8");

test("the authenticated app initializes on the trading dashboard overview", () => {
  assert.match(bundle, /T\.useState\("dashboard"\)/);
  assert.match(bundle, /l==="dashboard"&&r\.jsx\(hj/);
});

test("opening the protected dashboard route resets an already-mounted screen to the overview", () => {
  assert.match(shell, /window\.dispatchEvent\(new Event\("locationchange"\)\)/);
  assert.ok(
    bundle.includes('window.addEventListener("locationchange",W)'),
    "The dashboard app must observe outer-router location changes"
  );
  assert.ok(
    bundle.includes('window.location.pathname.replace(/\\/+$/,"")==="/dashboard")t("dashboard")'),
    "The /dashboard route must select the dashboard overview"
  );
});

test("Event Logs remains a separate navigation screen", () => {
  assert.match(bundle, /logs:\{label:"Event Logs"/);
  assert.match(bundle, /l==="logs"&&r\.jsx\(bj/);
});


test("dashboard runtime stays dormant until an authenticated dashboard route is active", () => {
  assert.match(bundle, /const\[dashboardActive,setDashboardActive\]=T\.useState\(/);
  assert.match(bundle, /window\.addEventListener\("locationchange",sync\)/);
  assert.match(bundle, /window\.addEventListener\("supabase:sign-in",sync\)/);
  assert.match(bundle, /window\.addEventListener\("supabase:sign-out",sync\)/);
  assert.match(bundle, /if\(!dashboardActive\)return;Ye\(\),ei\(\),Pt\(\),Yt\(\)/);
  assert.match(bundle, /if\(!dashboardActive\)return null;return r\.jsxs\("div"/);
  assert.match(bundle, /\},\[dashboardActive,Ye,ei,Pt,Yt\]\)/);
});


test("deferred dashboard mounting preserves the native Electron workspace", () => {
  assert.match(bundle, /return !window\.__IEA_WEB_MODE__\|\|\(active&&!!window\.__IEA_SUPABASE_SESSION\)/);
  assert.match(bundle, /setDashboardActive\(!window\.__IEA_WEB_MODE__\|\|\(active&&!!window\.__IEA_SUPABASE_SESSION\)\)/);
});

test("sidebar features render as one flat, aligned navigation list without category headers", () => {
  assert.ok(bundle.includes("Je.flatMap(W=>W.items).map(Ie=>"));
  assert.ok(bundle.includes('"data-testid":"sidebar-feature-link"'));
});

test("sidebar keeps all navigation and utility actions in one scrollable list with a clear footer", () => {
  const navStart = bundle.indexOf('aria-label":"Screen Navigation"');
  const navEnd = bundle.indexOf('),r.jsx("div",{style:{paddingLeft:', navStart);
  const nav = bundle.slice(navStart, navEnd);
  assert.ok(nav.includes("sidebar-feature-link"));
  assert.ok(nav.includes("sidebar-sign-out-button"));
  assert.ok(nav.includes("sidebar-help-button"));
  assert.ok(nav.includes("Pe.icon"));
  assert.ok(nav.includes("it.icon"));
  assert.ok(!nav.includes("Protected connection"));
  assert.ok(!nav.includes("? Glossary"));
  assert.ok(!nav.includes("Refresh terminal telemetry"));
  assert.ok(!nav.includes("children:\"Sync\""));
  assert.ok(bundle.includes("min-h-0 px-3 py-2 overflow-y-auto overflow-x-hidden"));
  assert.ok(!bundle.includes("px-3 py-3 border-t border-iea-borderSubtle space-y-1 shrink-0"));
});
