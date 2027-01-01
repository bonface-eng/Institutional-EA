import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const dashboardBundle = await readFile(new URL("../public/assets/index-a574b316.js", import.meta.url), "utf8");
const vercel = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));

test("landing page exposes a responsive Download app CTA that routes to the protected downloads hub", () => {
  const start = html.indexOf("function renderLandingPage()");
  const end = html.indexOf("function renderMarketingPage(", start);
  assert.ok(start >= 0 && end > start, "landing renderer should be present");
  const landing = html.slice(start, end);
  assert.match(landing, /iea-landing-download-cta/);
  assert.ok(landing.includes('href="/downloads" data-iea-nav aria-label="View Institutional EA downloads"'));
  assert.match(landing, /Download app/);
});

test("download menus animate open, respect reduced motion and stay click-persistent until selection", () => {
  assert.match(html, /@keyframes iea-download-menu-enter/);
  assert.match(html, /prefers-reduced-motion: reduce/);
  assert.match(html, /iea-downloads-dropdown\[open\] \.iea-downloads-menu/);
  assert.match(html, /iea-mobile-downloads\[open\] \.iea-mobile-downloads-menu/);
  assert.match(html, /if \(downloadChoice\) closeDownloadsDisclosures\(null\)/);
  const start = html.indexOf("// Downloads disclosures are click/tap toggles:");
  const end = html.indexOf("// ── Event Wiring", start);
  const handlers = html.slice(start, end);
  assert.doesNotMatch(handlers, /addEventListener\("pointerout"/);
  assert.doesNotMatch(handlers, /addEventListener\("focusout"/);
});

test("desktop and mobile headers expose all four download platforms", () => {
  for (const platform of ["windows", "macos", "android", "ios"]) {
    assert.ok(html.includes('href="/downloads#' + platform + '"'), "missing " + platform + " option");
  }
  assert.match(html, /iea-downloads-dropdown/);
  assert.match(html, /iea-mobile-downloads/);
  assert.match(html, /data-iea-path="\/downloads"/);
});

test("authenticated dashboard sidebar exposes the shared Downloads route", () => {
  assert.match(html, /function ensureDashboardDownloadsItem\(\)/);
  assert.match(html, /item\.dataset\.testid = "sidebar-downloads-button"/);
  assert.match(html, /item\.setAttribute\("aria-label", "Downloads"\)/);
  assert.match(html, /item\.addEventListener\("click", function \(\) \{\s*navigate\("\/downloads"\)/);
  assert.match(html, /ensureDashboardDownloadsItem\(\);\s*var sidebar = document\.querySelector\('\[data-testid="terminal-hover-sidebar"\]'\)/);
  assert.match(html, /observeDashboardDownloadsSidebar\(\)/);
});

test("downloads route gates installers behind PIN access", () => {
  assert.match(html, /function renderDownloadsPage\(\)/);
  for (const platform of ["windows","android"]) assert.ok(html.includes('data-download-platform="'+platform+'"'));
  assert.match(html, /id="iea-download-access-panel"/);
  assert.doesNotMatch(html, /releases\/download\/Setup\.exe\/InstitutionalEA-Setup\.exe/);
  assert.doesNotMatch(html, /releases\/download\/apk\/InstitutionalEA\.apk/);
  assert.ok(vercel.rewrites.some((rule) => rule.source === "/downloads" && rule.destination === "/index.html"));
});

test("downloads screen omits the removed MT5 and Android install copy", () => {
  const start = html.indexOf("function renderDownloadsPage()");
  const end = html.indexOf("function renderMarketingPage(", start);
  assert.ok(start >= 0 && end > start, "downloads renderer should be present");
  const downloads = html.slice(start, end);
  assert.doesNotMatch(downloads, /Connect the app to MT5 on your PC to view account data and control the bot/i);
  assert.doesNotMatch(downloads, /Keep your PC and MT5 terminal running during local execution/i);
  assert.doesNotMatch(downloads, /SHA-256:\s*7d04bfbe960c2226c669c861079c09caf2eea9c63ee8076dfe7055a29a1db87d/i);
  assert.doesNotMatch(downloads, /Install on Android:/i);
});

test("downloads copy separates local desktop execution from cloud-hosted trading", () => {
  assert.match(html, /Local Windows execution/);
  assert.match(html, /Web dashboard and cloud services/);
  assert.match(html, /does not create a cloud server/i);
  assert.match(html, /separately configured server/i);
  assert.match(html, /Keep both running and online during local execution/i);
});

test("Windows application guide explains requirements, MT5 connection, safe setup and trading workflow", () => {
  assert.match(html, /How it works for the Windows application/);
  assert.match(html, /function windowsSetupGuideMarkup\(\)/);
  assert.match(html, /reads the signed-in account/i);
  assert.match(html, /MetaTrader 5 desktop installed/i);
  assert.match(html, /deploys its EA/i);
  assert.match(html, /More info[\s\S]*Run anyway/i);
  assert.match(html, /8e6138c233b9125a8c745a20824fdc9d8848dc4cf1a9948cb9111f75f53b513b/);
  assert.match(html, /data-iea-open-windows-guide/);
});

test("authenticated cloud dashboard displays maintenance notice with Windows download and shared setup guide", () => {
  assert.match(html, /function showCloudMaintenanceNotice\(\)/);
  assert.match(html, /Cloud services are temporarily under maintenance/);
  assert.match(html, /showCloudMaintenanceNotice\(\);/);
  assert.match(html, /download: true/);
  assert.match(html, /sessionStorage\.getItem\("iea_cloud_maintenance_notice_v1"\)/);
  assert.match(html, /content: windowsSetupGuideMarkup\(\)/);
});

test("all download platforms have distinct accessible device icons", () => {
  assert.match(html, /function platformDeviceIcon\(platform\)/);
  for (const platform of ["windows", "macos", "android", "ios"]) {
    assert.ok(html.includes('platformDeviceIcon("' + platform + '")'), "missing " + platform + " icon");
  }
  assert.match(html, /iea-device-icon/);
});

test("application titlebar omits the duplicated Practice Mode brand labels", () => {
  assert.doesNotMatch(dashboardBundle, /children:mt\.brand\.subtitle/);
  assert.doesNotMatch(dashboardBundle, /className:"text-\[10px\] font-mono text-iea-textMuted hidden sm:inline",children:"Practice Mode"/);
});

test("dashboard mobile navigation exposes sidebar actions through sign out", () => {
  assert.match(html, /function ensureDashboardMobileMenu\(\)/);
  assert.match(html, /dashboard-mobile-menu-toggle/);
  assert.match(html, /sidebar-sign-out-button/);
  assert.match(html, /Dashboard navigation/);
  assert.match(html, /window\.innerWidth >= 1024/);
  assert.match(html, /original\.click\(\)/);
});

test("maintenance notice uses its dedicated dark-blue theme and concise shared guide", () => {
  assert.match(html, /iea-maintenance-modal/);
  assert.match(html, /variant: "maintenance"/);
  assert.match(html, /More info/);
  assert.match(html, /Run anyway/);
  assert.match(html, /Cloud bot access will resume as soon as possible/);
});

test("shared header uses the soft segmented design and scales cleanly across tablet and mobile", () => {
  assert.match(html, /Neumorphic responsive header system/);
  assert.match(html, /--iea-header-raised/);
  assert.match(html, /--iea-header-pill/);
  assert.match(html, /border-radius: 20px/);
  assert.match(html, /@media \(max-width: 1100px\)/);
  assert.match(html, /@media \(max-width: 600px\)/);
  assert.match(html, /@media \(max-width: 360px\)/);
  assert.match(html, /env\(safe-area-inset-top\)/);
  assert.match(html, /#iea-mobile-menu nav > a\[aria-current="page"\]/);
  assert.match(html, /aria-controls="iea-mobile-menu"/);
  assert.match(html, /data-iea-theme-toggle/);
  assert.match(html, /grid-template-columns: repeat\(6, minmax\(0, 1fr\)\)/);
  assert.match(html, /grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(html, /aria-label="Terminal Top Status Bar"/);
  assert.match(html, /aria-label="Engine and MT5 Controls"/);
});

test("download platform cards use the supplied native platform logo artwork", () => {
  assert.match(html, /platform-windows\.svg/);
  assert.match(html, /platform-android\.svg/);
  assert.match(html, /platform-apple\.svg/);
  assert.match(html, /macos: '<img src="\/images\/platform-apple\.svg"/);
  assert.match(html, /ios: '<img src="\/images\/platform-apple\.svg"/);
  assert.match(html, /windows: '<img src="\/images\/platform-windows\.svg"/);
  assert.match(html, /android: '<img src="\/images\/platform-android\.svg"/);
  assert.match(html, /\.iea-device-icon img/);
  assert.match(html, /background: #071e3b/);
});

test("Downloads menus stay open after pointer and focus leave, and close only on outside interaction or Escape", () => {
  const start = html.indexOf("// Downloads disclosures are click/tap toggles:");
  const end = html.indexOf("// ── Event Wiring", start);
  assert.ok(start >= 0 && end > start, "Downloads disclosure handlers should be present");
  const handlers = html.slice(start, end);
  assert.match(handlers, /document\.addEventListener\("pointerdown"/);
  assert.match(handlers, /if \(!inside\) closeDownloadsDisclosures\(null\)/);
  assert.match(handlers, /event\.key === "Escape"/);
  assert.doesNotMatch(handlers, /addEventListener\("pointerout"/);
  assert.doesNotMatch(handlers, /addEventListener\("focusout"/);
});
