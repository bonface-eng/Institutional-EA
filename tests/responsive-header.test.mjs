import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");

test("tablet header collapses navigation and account actions into a single aligned row", () => {
  assert.match(html, /@media \(max-width: 1100px\)[\s\S]*?#iea-header\s*\{[\s\S]*?display:\s*flex/);
  assert.match(html, /@media \(max-width: 1100px\)[\s\S]*?#iea-desktop-nav\s*\{[\s\S]*?display:\s*none\s*!important/);
  assert.match(html, /@media \(max-width: 1100px\)[\s\S]*?#iea-auth-buttons \.iea-hide-mobile\s*\{[\s\S]*?display:\s*none\s*!important/);
  assert.match(html, /@media \(max-width: 1100px\)[\s\S]*?#iea-menu-toggle\s*\{[\s\S]*?display:\s*inline-flex\s*!important/);
  assert.match(html, /\.iea-brand\s*\{[\s\S]*?min-width:\s*0[\s\S]*?flex:\s*1 1 auto/);
});

test("mobile navigation remains scrollable, touch-friendly and usable on short screens", () => {
  assert.match(html, /max-height:\s*calc\(100dvh - var\(--iea-shell-header-h\)\)/);
  assert.match(html, /overflow-y:\s*auto/);
  assert.match(html, /overscroll-behavior:\s*contain/);
  assert.match(html, /min-height:\s*44px/);
  assert.match(html, /grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(html, /env\(safe-area-inset-bottom\)/);
});

test("narrow phones keep the brand and header controls within the viewport", () => {
  assert.match(html, /@media \(max-width: 380px\)[\s\S]*?\.iea-brand span[\s\S]*?font-size:\s*0\.88rem/);
  assert.match(html, /text-overflow:\s*ellipsis/);
  assert.match(html, /#iea-theme-toggle,[\s\S]*?#iea-menu-toggle[\s\S]*?width:\s*38px/);
});

test("header download disclosures remain touch-friendly, keyboard accessible and viewport-safe", () => {
  assert.match(html, /\.iea-downloads-dropdown > summary,[\s\S]*?\.iea-mobile-downloads > summary[\s\S]*?min-height:\s*44px/);
  assert.match(html, /\.iea-downloads-dropdown > summary:focus-visible/);
  assert.match(html, /\.iea-mobile-downloads > summary:focus-visible/);
  assert.match(html, /width:\s*min\(248px, calc\(100vw - 24px\)\)/);
  assert.match(html, /max-height:\s*min\(60vh, 360px\)/);
  assert.match(html, /\.iea-mobile-downloads\[open\] > summary::after/);
  assert.match(html, /overflow-wrap:\s*anywhere/);
});

test("responsive navigation preserves accessible menu relationships and platform links", () => {
  assert.match(html, /aria-controls="iea-mobile-menu"/);
  assert.match(html, /aria-expanded="false"/);
  for (const platform of ["windows", "macos", "android", "ios"]) {
    assert.ok(html.includes('href="/downloads#' + platform + '"'), "missing " + platform + " mobile download link");
  }
});
