import test from "node:test";
import assert from "node:assert/strict";
import { __testables } from "../api/[...path].js";

test("read-only API maps dashboard endpoints to existing Companion endpoints", () => {
  assert.equal(__testables.resolveRoute("/api/status").upstream, "/api/status");
  assert.equal(__testables.resolveRoute("/api/dashboard-snapshot").kind, "dashboard");
  assert.equal(__testables.resolveRoute("/api/market/candles").upstream, "/api/market/candles");
  assert.equal(__testables.resolveRoute("/api/signals").upstream, "/api/signals");
  assert.equal(__testables.resolveRoute("/api/trades/replay").upstream, "/api/trades/replay");
  assert.equal(__testables.resolveRoute("/api/mobile-sync/cloud-bundle").kind, "bundle");
  assert.equal(__testables.resolveRoute("/api/health/selfcheck").upstream, "/api/health/selfcheck");
  assert.equal(__testables.resolveRoute("/api/mobile-sync/status"), null);
  assert.equal(__testables.resolveRoute("/api/positions").kind, "positions");
  assert.equal(__testables.resolveRoute("/api/pending-orders").kind, "orders");
  assert.equal(__testables.resolveRoute("/api/accounts/abc-123/snapshot").upstream, "/api/mt5/snapshot");
  assert.equal(__testables.resolveRoute("/api/accounts/abc-123/signals").upstream, "/api/signals");
});

test("mutating and unknown routes are not mapped", () => {
  assert.equal(__testables.resolveRoute("/api/engine/start"), null);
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

test("Starter chart access is gated separately from read-only account metrics", () => {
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


test("trading accounts normalize audited Supabase column names for the dashboard", () => {
  const account = __testables.normalizeTradingAccount({
    id: "account-1",
    user_id: "user-1",
    account_number: "12345678",
    broker: "Example Broker",
    broker_server: "Example-Demo",
    account_currency: "USD",
    account_type: "demo",
    account_status: "configured",
    last_sync: "2026-12-22T10:00:00Z",
  });
  assert.equal(account.broker_name, "Example Broker");
  assert.equal(account.server_name, "Example-Demo");
  assert.equal(account.currency, "USD");
  assert.equal(account.last_synced_at, "2026-12-22T10:00:00Z");
  assert.equal(account.account_status, "configured");
});
