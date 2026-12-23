import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/[...path].js";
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

test("only the four explicitly allowlisted operator control routes resolve", () => {
  assert.equal(__testables.resolveOperatorAction("/api/engine/start").action, "start");
  assert.equal(__testables.resolveOperatorAction("/api/engine/stop").action, "stop");
  assert.equal(__testables.resolveOperatorAction("/api/engine/pause").action, "pause");
  assert.equal(__testables.resolveOperatorAction("/api/engine/resume").action, "resume");
  assert.equal(__testables.resolveOperatorAction("/api/engine/restart"), null);
  assert.equal(__testables.resolveOperatorAction("/api/mt5/connect"), null);
  assert.equal(__testables.resolveOperatorAction("/api/trades/close"), null);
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


test("trading accounts use the deployed Supabase schema and exclude inactive or foreign rows", () => {
  const rows = [
    {
      id: "account-1",
      user_id: "user-1",
      account_number: "12345678",
      broker_name: "Example Broker",
      server_name: "Example-Demo",
      currency: "USD",
      account_type: "demo",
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
});


test("unconfirmed Supabase email sessions cannot reach protected routes", async () => {
  const oldFetch = globalThis.fetch;
  const oldEnv = Object.fromEntries([
    "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "VPS_ENGINE_BASE_URL",
    "VPS_ENGINE_API_KEY", "IEA_OPERATOR_ACCOUNT_ID",
  ].map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_key",
    VPS_ENGINE_BASE_URL: "https://engine.example.com",
    VPS_ENGINE_API_KEY: "vps-test-api-key-with-more-than-thirty-two-characters",
    IEA_OPERATOR_ACCOUNT_ID: "primary-demo-mt5",
  });
  let vpsCalls = 0;
  globalThis.fetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: "c588255e-daec-4067-970c-a2d284c1e424", email: "unconfirmed@example.com" }), { status: 200 });
    }
    if (parsed.pathname === "/rest/v1/rpc/is_iea_operator") {
      return new Response("false", { status: 200 });
    }
    vpsCalls += 1;
    return new Response(JSON.stringify({ success: true, state: "RUNNING" }), { status: 200 });
  };
  const req = {
    method: "POST",
    url: "/api/engine/start",
    headers: {
      host: "institutionalea.com",
      origin: "https://institutionalea.com",
      authorization: "Bearer unconfirmed-session",
    },
    body: { confirmed: true },
  };
  const res = {
    statusCode: 0,
    headers: {},
    writableEnded: false,
    setHeader(name, value) { this.headers[name] = value; },
    end(body) { this.body = body; this.writableEnded = true; },
  };
  try {
    await handler(req, res);
    assert.equal(res.statusCode, 401);
    assert.equal(JSON.parse(res.body).error, "INVALID_SESSION");
    assert.equal(vpsCalls, 0);
  } finally {
    globalThis.fetch = oldFetch;
    for (const [key, value] of Object.entries(oldEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("a signed-in non-operator cannot use web controls even if otherwise subscribed", async () => {
  const oldFetch = globalThis.fetch;
  const oldEnv = Object.fromEntries([
    "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "VPS_ENGINE_BASE_URL",
    "VPS_ENGINE_API_KEY", "IEA_OPERATOR_ACCOUNT_ID",
  ].map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_key",
    VPS_ENGINE_BASE_URL: "https://engine.example.com",
    VPS_ENGINE_API_KEY: "vps-test-api-key-with-more-than-thirty-two-characters",
    IEA_OPERATOR_ACCOUNT_ID: "primary-demo-mt5",
  });
  const calls = [];
  globalThis.fetch = async (url) => {
    const parsed = new URL(url);
    calls.push(parsed.pathname);
    if (parsed.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({
        id: "c588255e-daec-4067-970c-a2d284c1e424",
        email: "subscriber@example.com",
        email_confirmed_at: "2026-12-01T00:00:00.000Z",
      }), { status: 200 });
    }
    if (parsed.pathname === "/rest/v1/rpc/is_iea_operator") {
      return new Response("false", { status: 200 });
    }
    return new Response(JSON.stringify({ success: true, state: "RUNNING" }), { status: 200 });
  };
  const req = {
    method: "POST",
    url: "/api/engine/start",
    headers: {
      host: "institutionalea.com",
      origin: "https://institutionalea.com",
      authorization: "Bearer valid-subscriber-session",
    },
    body: { confirmed: true },
  };
  const res = {
    statusCode: 0,
    headers: {},
    writableEnded: false,
    setHeader(name, value) { this.headers[name] = value; },
    end(body) { this.body = body; this.writableEnded = true; },
  };
  try {
    await handler(req, res);
    assert.equal(res.statusCode, 403);
    assert.equal(JSON.parse(res.body).error, "OPERATOR_ACCESS_REQUIRED");
    assert.deepEqual(calls, ["/auth/v1/user", "/rest/v1/rpc/is_iea_operator"]);
  } finally {
    globalThis.fetch = oldFetch;
    for (const [key, value] of Object.entries(oldEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});


test("an allowlisted operator can send a confirmed Start through the server-side VPS gateway", async () => {
  const oldFetch = globalThis.fetch;
  const oldEnv = Object.fromEntries([
    "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "VPS_ENGINE_BASE_URL",
    "VPS_ENGINE_API_KEY", "IEA_OPERATOR_ACCOUNT_ID",
  ].map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_key",
    VPS_ENGINE_BASE_URL: "https://engine.example.com",
    VPS_ENGINE_API_KEY: "server-only-vps-api-key-with-at-least-thirty-two-characters",
    IEA_OPERATOR_ACCOUNT_ID: "primary-demo-mt5",
  });
  let vpsRequest;
  const auditEvents = [];
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({
        id: "3bd74c87-d3b9-44dc-9f98-dcabfcf2e5fe",
        email: "operator@example.com",
        email_confirmed_at: "2026-12-01T00:00:00.000Z",
      }), { status: 200 });
    }
    if (parsed.pathname === "/rest/v1/rpc/is_iea_operator") {
      return new Response("true", { status: 200 });
    }
    if (parsed.pathname === "/rest/v1/iea_operator_command_audit") {
      auditEvents.push(JSON.parse(options.body));
      return new Response("", { status: 201 });
    }
    vpsRequest = { url: parsed.toString(), options };
    return new Response(JSON.stringify({ success: true, message: "started", state: "RUNNING" }), { status: 200 });
  };
  const req = {
    method: "POST",
    url: "/api/engine/start",
    headers: {
      host: "institutionalea.com",
      origin: "https://institutionalea.com",
      authorization: "Bearer valid-operator-session",
    },
    body: { confirmed: true },
  };
  const res = {
    statusCode: 0,
    headers: {},
    writableEnded: false,
    setHeader(name, value) { this.headers[name] = value; },
    end(body) { this.body = body; this.writableEnded = true; },
  };
  try {
    await handler(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(JSON.parse(res.body).state, "RUNNING");
    assert.equal(vpsRequest.options.method, "POST");
    assert.equal(vpsRequest.options.headers.Authorization, "Bearer server-only-vps-api-key-with-at-least-thirty-two-characters");
    assert.equal(vpsRequest.options.headers["X-IEA-Account-Id"], "primary-demo-mt5");
    assert.equal(vpsRequest.options.headers["X-IEA-Operator-User-Id"], "3bd74c87-d3b9-44dc-9f98-dcabfcf2e5fe");
    assert.deepEqual(JSON.parse(vpsRequest.options.body), { confirmed: true });
    assert.equal(JSON.stringify(JSON.parse(res.body)).includes("server-only-vps-api-key"), false);
    assert.equal(auditEvents.length, 2);
    assert.deepEqual(auditEvents.map((event) => [event.event_type, event.result_status]), [
      ["REQUESTED", "REQUESTED"],
      ["RESULT", "SUCCESS"],
    ]);
    assert.equal(auditEvents[0].request_id, auditEvents[1].request_id);
    assert.equal(auditEvents[0].user_id, "3bd74c87-d3b9-44dc-9f98-dcabfcf2e5fe");
    assert.equal(auditEvents[0].action, "start");
  } finally {
    globalThis.fetch = oldFetch;
    for (const [key, value] of Object.entries(oldEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
