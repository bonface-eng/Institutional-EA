import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/[...path].js";
import { __testables } from "../api/[...path].js";

test("authenticated API maps dashboard read endpoints to existing Companion endpoints", () => {
  assert.equal(__testables.resolveRoute("/api/status").upstream, "/api/status");
  assert.equal(__testables.resolveRoute("/api/dashboard-snapshot").kind, "dashboard");
  assert.equal(__testables.resolveRoute("/api/market/candles").upstream, "/api/market/candles");
  assert.equal(__testables.resolveRoute("/api/signals").upstream, "/api/signals");
  assert.equal(__testables.resolveRoute("/api/trades/replay").upstream, "/api/trades/replay");
  assert.equal(__testables.resolveRoute("/api/mobile-sync/cloud-bundle").kind, "bundle");
  assert.equal(__testables.resolveRoute("/api/health/selfcheck").upstream, "/api/health/selfcheck");
  assert.equal(__testables.resolveRoute("/api/config").upstream, "/api/config");
  assert.equal(__testables.resolveRoute("/api/operations").upstream, "/api/operations");
  assert.equal(__testables.resolveRoute("/api/alerts/settings", "GET").kind, "json");
  assert.equal(__testables.resolveRoute("/api/alerts/settings", "POST").method, "POST");
  assert.equal(__testables.resolveRoute("/api/mobile-sync/status"), null);
  assert.equal(__testables.resolveRoute("/api/positions").kind, "positions");
  assert.equal(__testables.resolveRoute("/api/pending-orders").kind, "orders");
  assert.equal(__testables.resolveRoute("/api/accounts/abc-123/snapshot").upstream, "/api/mt5/snapshot");
  assert.equal(__testables.resolveRoute("/api/accounts/abc-123/signals").upstream, "/api/signals");
});

test("account-scoped control routes are explicitly mapped and legacy arbitrary routes stay blocked", () => {
  assert.equal(__testables.resolveRoute("/api/engine/start").upstream, "/api/engine/start");
  assert.equal(__testables.resolveRoute("/api/engine/start").method, "POST");
  assert.equal(__testables.resolveRoute("/api/trades/close-all-bot").method, "POST");
  assert.equal(__testables.resolveRoute("/api/orders/cancel-all").method, "POST");
  assert.equal(__testables.resolveRoute("/api/mt5/deploy-ea").method, "POST");
  assert.ok(__testables.CONTROL_ROUTES.has("/api/engine/emergency-stop"));
  assert.equal(__testables.resolveRoute("/api/trade/order"), null);
  assert.equal(__testables.resolveRoute("/api/accounts/abc-123/close"), null);
});

test("sensitive upstream fields are removed and account identifiers masked", () => {
  const safe = __testables.sanitize({
    account_number: "123456789",
    token: "do-not-return",
    nested: { password: "hidden", login: "12345678", balance: 25 },
  });
  assert.equal(safe.account_number, "••••6789");
  assert.equal("token" in safe, false);
  assert.equal("password" in safe.nested, false);
  assert.equal(safe.nested.login, "••••5678");
  assert.equal(safe.nested.balance, 25);
});

test("Starter chart access is gated separately from account metrics", () => {
  assert.equal(__testables.isChartPath("/api/signals"), true);
  assert.equal(__testables.isChartPath("/api/market/candles"), true);
  assert.equal(__testables.isChartPath("/api/positions"), false);
  assert.equal(__testables.isChartPath("/api/accounts/abc-123/signals", __testables.resolveRoute("/api/accounts/abc-123/signals")), true);
  assert.equal(__testables.isChartPath("/api/trades/replay", __testables.resolveRoute("/api/trades/replay")), true);
  assert.equal(__testables.isChartPath("/api/mobile-sync/cloud-bundle", __testables.resolveRoute("/api/mobile-sync/cloud-bundle")), true);
});

test("bundle transformations return stable dashboard response shapes", () => {
  const metrics = __testables.transformBundle("metrics", {
    stats: { openPositionsCount: 2, pendingOrdersCount: 1, todayPnl: 8.5 },
    account: { balance: 100, equity: 108.5, currency: "USD" },
  });
  assert.equal(metrics.positionsCount, 2);
  assert.equal(metrics.pendingOrders, 1);
  assert.equal(metrics.dailyPnl, 8.5);
  assert.equal(metrics.equity, 108.5);
});


test("trading accounts use the deployed Supabase schema and exclude inactive or foreign rows", () => {
  const rows = [
    {
      id: "account-1",
      user_id: "user-1",
      account_number: "12345678",
      broker_name: "Example Broker",
      server_name: "Example-Demo",
      currency: "USD",
      account_type: "hedging",
      is_active: 1,
      last_synced_at: "2026-12-22T10:00:00Z",
    },
    { id: "inactive", user_id: "user-1", is_active: 0 },
    { id: "foreign", user_id: "user-2", is_active: 1 },
  ];
  const accounts = __testables.filterOwnedActiveAccounts(rows, "user-1");
  assert.equal(accounts.length, 1);
  assert.equal(accounts[0].id, "account-1");
  assert.equal(accounts[0].broker_name, "Example Broker");
  assert.equal(accounts[0].server_name, "Example-Demo");
  assert.equal(accounts[0].currency, "USD");
  assert.equal(accounts[0].last_synced_at, "2026-12-22T10:00:00Z");
  assert.equal(accounts[0].is_active, 1);
  assert.equal(__testables.ACCOUNT_SELECT, "*"); // RLS-scoped legacy schema compatibility; output is explicitly projected.
});


test("missing account metrics remain unknown instead of becoming fabricated zero values", () => {
  const metrics=__testables.transformBundle("metrics",{stats:{},account:{}});
  assert.equal(metrics.balance,null);
  assert.equal(metrics.equity,null);
  assert.equal(metrics.dailyPnl,null);
  assert.equal(metrics.positionsCount,null);
  assert.equal(metrics.currency,null);
});
test("missing position and order arrays are treated as unavailable, not empty accounts", () => {
  assert.throws(()=>__testables.transformBundle("positions",{}),/Position data is missing/);
  assert.throws(()=>__testables.transformBundle("orders",{}),/Pending-order data is missing/);
});

test("every VPS service-control route is rejected before authentication or network access", async () => {
  const routes = [...__testables.CONTROL_ROUTES.keys()];
  assert.ok(routes.length > 0, "control route inventory must not be empty");
  for (const path of routes) {
    const res = {
      statusCode: 0,
      headers: {},
      writableEnded: false,
      setHeader(name, value) { this.headers[name] = value; },
      end(body) { this.body = body; this.writableEnded = true; },
    };
    await handler({
      method: "POST",
      url: path,
      headers: { host: "institutionalea.com", origin: "https://institutionalea.com" },
    }, res);
    assert.equal(res.statusCode, 503, path + " must remain disabled");
    assert.equal(JSON.parse(res.body).error, "VPS_SERVICE_CONTROLS_DISABLED", path);
  }
});

test("production VPS proxy configuration accepts only the dedicated MT5 gateway origin", () => {
  const names = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "VPS_ENGINE_BASE_URL", "VPS_ENGINE_API_KEY"];
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  try {
    process.env.SUPABASE_URL = "https://example-project.supabase.co";
    process.env.SUPABASE_ANON_KEY = "sb_publishable_test";
    process.env.VPS_ENGINE_API_KEY = "x".repeat(40);
    process.env.VPS_ENGINE_BASE_URL = "https://mt5-api.institutionalea.com";
    assert.equal(__testables.configFromEnv(true).vpsBase, "https://mt5-api.institutionalea.com");

    process.env.VPS_ENGINE_BASE_URL = "https://api.institutionalea.com";
    assert.throws(() => __testables.configFromEnv(true), /VPS_ENGINE_BASE_URL must be/);
    process.env.VPS_ENGINE_BASE_URL = "http://mt5-api.institutionalea.com";
    assert.throws(() => __testables.configFromEnv(true), /VPS_ENGINE_BASE_URL must be/);
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});
