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
