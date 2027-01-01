import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const js = await readFile(new URL("../public/signals-grid.js", import.meta.url), "utf8");
const css = await readFile(new URL("../public/signals-grid.css", import.meta.url), "utf8");
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");

test("Live Signal Grid script parses and is loaded by the website shell", () => {
  assert.doesNotThrow(() => new vm.Script(js));
  assert.match(html, /signals-grid\.css/);
  assert.match(html, /signals-grid\.js/);
  assert.match(html, /signals-grid\.css\?v=20270101-2/);
  assert.match(html, /signals-grid\.js\?v=20270101-2/);
});

test("signals are retrieved from authenticated engine-backed API routes", () => {
  assert.match(js, /Authorization:"Bearer "\+s\.access_token/);
  assert.match(js, /api\("\/api\/signals",s\)/);
  assert.match(js, /api\("\/api\/status",s\)/);
  assert.match(js, /api\("\/api\/positions",s\)/);
  assert.match(js, /api\("\/api\/trades\/history",s\)/);
  assert.match(js, /api\("\/api\/market\/candles\?symbol=/);
  assert.match(js, /iea\.activeTradingAccount\.v1/);
});

test("the UI does not fabricate signal data when the engine is unavailable", () => {
  assert.match(js, /No live signals have been received from the trading engine yet/);
  assert.match(js, /no sample signals are displayed/);
  assert.match(js, /Live data is unavailable/);
  assert.doesNotMatch(js, /\b49,024\.52\b|\b3,577\.63\b|\b81\.4%\b/);
});

test("filters and sort controls cover the requested signal grid workflow", () => {
  for (const label of ["All Bot Setups", "Active Positions", "Scanning Only", "Buy Side", "Sell Side", "Gold (XAUUSD)", "Bitcoin (BTCUSD)", "Confidence", "Instrument"]) {
    assert.ok(js.includes(label), "missing UI control: " + label);
  }
  assert.match(css, /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /@media\(max-width:950px\)/);
  assert.match(css, /@media\(max-width:600px\)/);
});

test("BE protection is derived from real break-even stop-loss levels, not generic SL presence", () => {
  assert.match(js, /p\.break_even_protected===true/);
  assert.match(js, /sl>=entry/);
  assert.match(js, /sl<=entry/);
  assert.match(js, /function isBotPosition/);
  assert.match(js, /t\.ownership/);
  assert.doesNotMatch(js, /p\.protected===true/);
});

test("the grid is limited to the authenticated signals route and does not alter other routes", () => {
  assert.ok(js.includes("document.body.classList.contains(\"iea-mode-dashboard\")"));
  assert.ok(js.includes("\"/signals\""));
  assert.match(js, /document\.body\.classList\.contains\("iea-mode-dashboard"\)/);
});
