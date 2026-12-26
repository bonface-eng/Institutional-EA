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
