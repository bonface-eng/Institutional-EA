import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const bundle = await readFile(new URL("../public/assets/index-a574b316.js", import.meta.url), "utf8");
const terminal = await readFile(new URL("../public/mt5-terminal.css", import.meta.url), "utf8");
const shell = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const bundlePath = fileURLToPath(new URL("../public/assets/index-a574b316.js", import.meta.url));

test("Positions page displays MT5 account metrics and connection-aware empty states", () => {
  assert.match(bundle, /iea-mt5-account-summary/);
  assert.match(bundle, /sectionMenu/);
  assert.match(bundle, /sortPosition/);
  assert.match(bundle, /sortedPositions/);
  assert.match(bundle, /•••/);
  assert.match(bundle, /Free margin/);
  assert.match(bundle, /Margin level/);
  assert.match(bundle, /Disconnected — live positions are unavailable/);
  assert.match(bundle, /Connected — no open positions/);
  assert.match(bundle, /Position data unavailable/);
  assert.match(bundle, /Stale data/);
  assert.match(bundle, /Last sync:/);
  assert.match(bundle, /History unavailable — MT5/);
  assert.match(bundle, /historyStale/);
});

test("Positions page retains ticket details and existing modify, close and cancel controls", () => {
  assert.match(bundle, /Modify SL/);
  assert.match(bundle, /Apply the updated stop loss and take profit to position/);
  assert.match(bundle, /Close/);
  assert.match(bundle, /Cancel order/);
  assert.match(bundle, /BUY_STOP_LIMIT/);
  assert.match(bundle, /SELL_STOP_LIMIT/);
  assert.match(bundle, /Stop loss/);
  assert.match(bundle, /Take profit/);
  assert.match(bundle, /iea-mt5-desktop-details/);
});

test("History page filters and sorts real MT5 deal fields", () => {
  assert.match(bundle, /THIS_WEEK/);
  assert.match(bundle, /LAST_MONTH/);
  assert.match(bundle, /CUSTOM/);
  assert.match(bundle, /Search symbol, ticket/);
  assert.match(bundle, /PROFIT_DESC/);
  assert.match(bundle, /Showing /);
  assert.match(bundle, /setInterval\(\(\)=>\{if\(document\.visibilityState==="visible"\)t\(\)\},30000\)/);
  assert.match(bundle, /Previous/);
  assert.match(bundle, /Next/);
  assert.ok(bundle.includes('f=>String(f.status||"").toUpperCase()==="CLOSED"'));
  assert.match(bundle, /f\.entry_price\?\?f\.open_price/);
  assert.match(bundle, /correlation_id/);
  assert.match(bundle, /toDate=v=>/);
  assert.match(bundle, /dateTime=v=>/);
  assert.match(bundle, /commission/);
  assert.match(bundle, /swap/);
});

test("MT5 terminal provides mobile rows, sticky desktop tables and safe-area spacing", () => {
  assert.match(terminal, /@media\(max-width:767px\)/);
  assert.match(terminal, /@media\(min-width:768px\)/);
  assert.match(terminal, /@media\(max-width:900px\)/);
  assert.match(terminal, /@media\(min-width:901px\)/);
  assert.match(terminal, /position:sticky/);
  assert.match(terminal, /safe-area-inset-bottom/);
  assert.match(terminal, /overflow:auto/);
});

test("MT5 terminal stylesheet and dashboard bundle are cache-busted", () => {
  assert.match(shell, /mt5-terminal\.css\?v=20261231-1/);
  assert.match(shell, /index-a574b316\.js\?v=[\w.-]+/);
});

test("Dashboard bundle parses as valid JavaScript before browser runtime", () => {
  assert.doesNotThrow(() => execFileSync(process.execPath, ["--check", bundlePath], { stdio: "pipe" }));
});
