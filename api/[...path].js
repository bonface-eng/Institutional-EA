import { randomUUID } from "node:crypto";
import { URL } from "node:url";

const READ_ONLY = new Map([
  ["/api/status", { upstream: "/api/status", kind: "json" }],
  ["/api/dashboard-snapshot", { upstream: "/api/status", kind: "dashboard" }],
  ["/api/mt5/snapshot", { upstream: "/api/mt5/snapshot", kind: "json" }],
  ["/api/health", { upstream: "/api/health", kind: "json" }],
  ["/api/health/selfcheck", { upstream: "/api/health/selfcheck", kind: "json" }],
  ["/api/sync/health", { upstream: "/api/sync/health", kind: "json" }],
  ["/api/market/candles", { upstream: "/api/market/candles", kind: "json" }],
  ["/api/chart/drawings", { upstream: "/api/chart/drawings", kind: "json" }],
  ["/api/analytics/equity", { upstream: "/api/analytics/equity", kind: "json" }],
  ["/api/signals", { upstream: "/api/signals", kind: "json" }],
  ["/api/trades/history", { upstream: "/api/trades/history", kind: "trades" }],
  ["/api/trades/replay", { upstream: "/api/trades/replay", kind: "json" }],
  ["/api/trades/screenshots", { upstream: "/api/trades/screenshots", kind: "json" }],
  ["/api/mobile-sync/cloud-bundle", { upstream: "/api/mobile-sync/cloud-bundle", kind: "bundle" }],
  ["/api/alerts", { upstream: "/api/alerts", kind: "json" }],
  ["/api/audit", { upstream: "/api/audit", kind: "json" }],
  ["/api/metrics", { upstream: "/api/mobile-sync/cloud-bundle?candles=0&drawings=0&limit=1", kind: "metrics" }],
  ["/api/positions", { upstream: "/api/mobile-sync/cloud-bundle?candles=0&drawings=0&limit=1", kind: "positions" }],
  ["/api/pending-orders", { upstream: "/api/mobile-sync/cloud-bundle?candles=0&drawings=0&limit=1", kind: "orders" }],
  ["/api/logs", { upstream: "/api/logs", kind: "logs" }],
  ["/api/events", { upstream: "/api/events", kind: "sse" }],
  ["/api/engine/health", { upstream: "/api/health", kind: "json" }],
  ["/api/engine/status", { upstream: "/api/engine/status", kind: "json" }],
  ["/api/engine/mt5/status", { upstream: "/api/mt5/snapshot", kind: "json" }],
]);

const ACCOUNT_ROUTE_MAP = new Map([
  ["snapshot", { upstream: "/api/mt5/snapshot", kind: "json" }],
  ["metrics", { upstream: "/api/mobile-sync/cloud-bundle?candles=0&drawings=0&limit=1", kind: "metrics" }],
  ["positions", { upstream: "/api/mobile-sync/cloud-bundle?candles=0&drawings=0&limit=1", kind: "positions" }],
  ["pending-orders", { upstream: "/api/mobile-sync/cloud-bundle?candles=0&drawings=0&limit=1", kind: "orders" }],
  ["trades", { upstream: "/api/trades/history", kind: "trades" }],
  ["history", { upstream: "/api/trades/history", kind: "trades" }],
  ["equity", { upstream: "/api/analytics/equity", kind: "json" }],
  ["signals", { upstream: "/api/signals", kind: "json" }],
  ["candles", { upstream: "/api/market/candles", kind: "json" }],
  ["drawings", { upstream: "/api/chart/drawings", kind: "json" }],
  ["replay", { upstream: "/api/trades/replay", kind: "json" }],
  ["screenshots", { upstream: "/api/trades/screenshots", kind: "json" }],
  ["alerts", { upstream: "/api/alerts", kind: "json" }],
  ["audit", { upstream: "/api/audit", kind: "json" }],
  ["events", { upstream: "/api/events", kind: "sse" }],
]);

const ACCOUNT_SELECT = "id,user_id,account_number,broker_name,server_name,currency,account_type,is_active,last_synced_at,created_at";

const OPERATOR_CONTROL_ACTIONS = new Map([
  ["/api/engine/start", { action: "start", upstream: "/api/engine/start", confirmationRequired: true }],
  ["/api/engine/stop", { action: "stop", upstream: "/api/engine/stop", confirmationRequired: true }],
  ["/api/engine/pause", { action: "pause", upstream: "/api/engine/pause", confirmationRequired: false }],
  ["/api/engine/resume", { action: "resume", upstream: "/api/engine/resume", confirmationRequired: false }],
]);

function resolveOperatorAction(path) {
  return OPERATOR_CONTROL_ACTIONS.get(path) || null;
}


function json(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(payload));
}

function bearerToken(req) {
  const value = String(req.headers.authorization || "");
  const match = value.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

function maskAccountNumber(value) {
  const raw = String(value ?? "");
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length <= 4) return "••••";
  return "••••" + digits.slice(-4);
}

function sanitize(value, key = "") {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => sanitize(item));
  if (typeof value !== "object") {
    if (/^(account_number|login)$/i.test(key)) return maskAccountNumber(value);
    return value;
  }
  const output = {};
  for (const [childKey, childValue] of Object.entries(value)) {
    if (/(password|token|secret|api.?key|credential|terminal.?path|file.?path|private.?key)/i.test(childKey)) continue;
    output[childKey] = sanitize(childValue, childKey);
  }
  return output;
}

function isChartPath(path, route) {
  const upstreamPath = String(route?.upstream || "").split("?")[0];
  const chartRoutes = [
    "/api/market/candles", "/api/chart/drawings", "/api/analytics/equity",
    "/api/signals", "/api/trades/replay", "/api/trades/screenshots",
    "/api/mobile-sync/cloud-bundle",
  ];
  return chartRoutes.includes(path) || chartRoutes.includes(upstreamPath);
}

function accountIdFromPath(path) {
  const parts = path.split("/").filter(Boolean);
  if (parts.length === 2 && parts[0] === "api" && parts[1] === "accounts") return null;
  if (parts.length === 4 && parts[0] === "api" && parts[1] === "accounts" && /^[A-Za-z0-9-]{1,80}$/.test(parts[2])) {
    return { id: parts[2], action: parts[3] };
  }
  return undefined;
}

function resolveRoute(path) {
  if (READ_ONLY.has(path)) return READ_ONLY.get(path);
  const accountRoute = accountIdFromPath(path);
  if (accountRoute && ACCOUNT_ROUTE_MAP.has(accountRoute.action)) {
    return { ...ACCOUNT_ROUTE_MAP.get(accountRoute.action), accountId: accountRoute.id };
  }
  return null;
}

function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return parsed.host.toLowerCase() === String(req.headers.host || "").toLowerCase()
      && (parsed.protocol === "https:" || parsed.hostname === "localhost");
  } catch {
    return false;
  }
}

function configFromEnv(requireVps = true) {
  const supabaseUrl = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
  const supabaseKey = process.env.SUPABASE_ANON_KEY
    || process.env.SUPABASE_PUBLISHABLE_KEY
    || process.env.VITE_SUPABASE_ANON_KEY
    || process.env.VITE_SUPABASE_PUBLISHABLE_KEY
    || "";
  const vpsBase = String(process.env.VPS_ENGINE_BASE_URL || "").replace(/\/+$/, "");
  const vpsKey = process.env.VPS_ENGINE_API_KEY || "";
  const operatorAccountId = String(process.env.IEA_OPERATOR_ACCOUNT_ID || "").trim();
  if (!supabaseUrl || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl)) {
    throw new Error("SUPABASE_URL is missing or invalid");
  }
  if (!supabaseKey) throw new Error("SUPABASE_ANON_KEY or SUPABASE_PUBLISHABLE_KEY is required");
  if (requireVps && (!vpsBase || !/^https:\/\//i.test(vpsBase) || !vpsKey || vpsKey.length < 32)) {
    throw new Error("VPS_ENGINE_BASE_URL and a 32+ character VPS_ENGINE_API_KEY are required");
  }
  if (requireVps && !/^[A-Za-z0-9_-]{3,80}$/.test(operatorAccountId)) {
    throw new Error("IEA_OPERATOR_ACCOUNT_ID is missing or invalid");
  }
  return { supabaseUrl, supabaseKey, vpsBase, vpsKey, operatorAccountId };
}

async function fetchJson(url, options, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal, cache: "no-store" });
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { error: "INVALID_UPSTREAM_JSON" }; }
    return { response, data };
  } finally {
    clearTimeout(timer);
  }
}

async function verifyUser(config, accessToken) {
  const result = await fetchJson(config.supabaseUrl + "/auth/v1/user", {
    method: "GET",
    headers: {
      apikey: config.supabaseKey,
      Authorization: "Bearer " + accessToken,
      Accept: "application/json",
    },
  });
  if (!result.response.ok || !result.data?.id) return null;
  if (result.data.email && !result.data.email_confirmed_at && !result.data.confirmed_at) return null;
  return result.data;
}

async function verifyOperator(config, accessToken) {
  const result = await fetchJson(config.supabaseUrl + "/rest/v1/rpc/is_iea_operator", {
    method: "POST",
    headers: {
      apikey: config.supabaseKey,
      Authorization: "Bearer " + accessToken,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: "{}",
  });
  if (!result.response.ok) throw new Error("Could not verify Institutional EA operator access");
  return result.data === true;
}


async function getOwnedAccounts(config, accessToken, userId) {
  const endpoint = new URL("/rest/v1/trading_accounts", config.supabaseUrl);
  endpoint.searchParams.set("select", ACCOUNT_SELECT);
  endpoint.searchParams.set("user_id", "eq." + userId);
  endpoint.searchParams.set("order", "created_at.desc");
  const result = await fetchJson(endpoint.toString(), {
    method: "GET",
    headers: {
      apikey: config.supabaseKey,
      Authorization: "Bearer " + accessToken,
      Accept: "application/json",
    },
  });
  if (!result.response.ok || !Array.isArray(result.data)) {
    throw new Error("Could not verify trading-account ownership");
  }
  return filterOwnedActiveAccounts(result.data, userId);
}

function filterOwnedActiveAccounts(rows, userId) {
  return rows
    .filter((row) => row && row.user_id === userId && Number(row.is_active) === 1)
    .map(normalizeTradingAccount);
}

function normalizeTradingAccount(row) {
  return {
    ...row,
    broker_name: row.broker_name ?? null,
    server_name: row.server_name ?? null,
    currency: row.currency ?? "USD",
    last_synced_at: row.last_synced_at ?? null,
  };
}

async function getEntitlement(config, accessToken) {
  const result = await fetchJson(config.supabaseUrl + "/rest/v1/rpc/get_iea_access", {
    method: "POST",
    headers: {
      apikey: config.supabaseKey,
      Authorization: "Bearer " + accessToken,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: "{}",
  });
  if (!result.response.ok || !result.data || typeof result.data !== "object") {
    throw new Error("Could not verify Institutional EA entitlement");
  }
  return result.data;
}

async function fetchVpsJson(config, accountId, path, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(new URL(path, config.vpsBase), {
      method: "GET",
      headers: {
        Authorization: "Bearer " + config.vpsKey,
        "X-IEA-Account-Id": accountId,
        Accept: "application/json",
        "Cache-Control": "no-store",
      },
      signal: controller.signal,
      cache: "no-store",
    });
    const raw = await response.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
    if (!response.ok || data === null) {
      throw new Error("VPS read-only endpoint failed with HTTP " + response.status);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}


async function insertOperatorAudit(config, accessToken, userId, accountId, action, eventType, resultStatus, requestId, engineState = null, details = "") {
  const response = await fetch(config.supabaseUrl + "/rest/v1/iea_operator_command_audit", {
    method: "POST",
    headers: {
      apikey: config.supabaseKey,
      Authorization: "Bearer " + accessToken,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({
      request_id: requestId,
      user_id: userId,
      account_id: accountId,
      action,
      event_type: eventType,
      result_status: resultStatus,
      engine_state: engineState ? String(engineState).slice(0, 80) : null,
      details: String(details || "").slice(0, 1000),
    }),
    cache: "no-store",
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error("Could not persist operator command audit event" + (detail ? ": " + detail.slice(0, 300) : ""));
  }
}

async function fetchVpsCommand(config, accountId, operatorUserId, path, body, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(new URL(path, config.vpsBase), {
      method: "POST",
      headers: {
        Authorization: "Bearer " + config.vpsKey,
        "X-IEA-Account-Id": accountId,
        "X-IEA-Operator-User-Id": operatorUserId,
        "Content-Type": "application/json",
        Accept: "application/json",
        "Cache-Control": "no-store",
      },
      body: JSON.stringify(body || {}),
      signal: controller.signal,
      cache: "no-store",
    });
    const raw = await response.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
    if (!response.ok || data === null) {
      const error = new Error("VPS control endpoint failed with HTTP " + response.status);
      error.statusCode = response.status;
      error.payload = data;
      throw error;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try { return JSON.parse(req.body || "{}"); } catch { throw new Error("INVALID_JSON_BODY"); }
  }
  let raw = "";
  for await (const chunk of req) {
    raw += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
    if (raw.length > 16384) throw new Error("REQUEST_BODY_TOO_LARGE");
  }
  try { return raw ? JSON.parse(raw) : {}; } catch { throw new Error("INVALID_JSON_BODY"); }
}

function buildUpstreamUrl(config, route, requestUrl) {
  const target = new URL(route.upstream, config.vpsBase);
  const upstreamPath = String(route.upstream || "").split("?")[0];
  const allowed = {
    "/api/logs": ["limit", "severity", "instrument", "component"],
    "/api/market/candles": ["symbol", "tf", "count", "from", "to"],
    "/api/chart/drawings": ["symbol", "tf", "count"],
    "/api/trades/replay": ["ticket", "tf"],
    "/api/trades/screenshots": ["ticket"],
    "/api/mobile-sync/cloud-bundle": ["candles", "drawings", "limit"],
  };
  for (const key of (allowed[upstreamPath] || [])) {
    const value = requestUrl.searchParams.get(key);
    if (value !== null && value.length <= 120) target.searchParams.set(key, value);
  }
  if (upstreamPath === "/api/logs" && !target.searchParams.has("limit")) target.searchParams.set("limit", "100");
  return target;
}

function transformBundle(kind, body) {
  const bundle = body && typeof body === "object" ? body : {};
  if (kind === "metrics") {
    const stats = bundle.stats || {};
    const account = bundle.account || {};
    return {
      ...stats,
      positionsCount: Number(stats.openPositionsCount || 0),
      openPositions: Number(stats.openPositionsCount || 0),
      pendingOrders: Number(stats.pendingOrdersCount || 0),
      dailyPnl: Number(stats.todayPnl || 0),
      balance: Number(account.balance || 0),
      equity: Number(account.equity || 0),
      currency: account.currency || stats.currency || "USD",
      updatedAt: account.updatedAt || bundle.meta?.generatedAt || null,
    };
  }
  if (kind === "positions") {
    const positions = Array.isArray(bundle.positions) ? bundle.positions : [];
    return { positions, total: positions.length, currency: bundle.account?.currency || "USD", updatedAt: bundle.account?.updatedAt || null };
  }
  if (kind === "orders") {
    const orders = Array.isArray(bundle.orders) ? bundle.orders : [];
    return { orders, total: orders.length, updatedAt: bundle.account?.updatedAt || null };
  }
  if (kind === "trades") {
    const trades = Array.isArray(bundle.trades) ? bundle.trades : Array.isArray(bundle.deals) ? bundle.deals : [];
    return { trades, total: trades.length };
  }
  return bundle;
}

async function streamSse(res, upstreamResponse) {
  res.statusCode = upstreamResponse.status;
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.setHeader("X-Read-Only-Mode", "enforced");
  res.flushHeaders?.();

  const reader = upstreamResponse.body?.getReader();
  if (!reader) {
    res.end();
    return;
  }
  const decoder = new TextDecoder();
  let buffer = "";
  let disconnected = false;
  res.on("close", () => { disconnected = true; });
  try {
    while (!disconnected) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        let line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (line.endsWith("\r")) line = line.slice(0, -1);
        if (line.startsWith("data:")) {
          const raw = line.slice(5).trim();
          try {
            line = "data: " + JSON.stringify(sanitize(JSON.parse(raw)));
          } catch {
            line = "data: " + JSON.stringify({ error: "INVALID_EVENT_PAYLOAD" });
          }
        }
        res.write(line + "\n");
      }
      if (buffer.length > 65536) buffer = "";
    }
  } catch {
    // Client disconnects and upstream stream resets are normal SSE lifecycle events.
  } finally {
    try { await reader.cancel(); } catch {}
    if (!res.writableEnded) res.end();
  }
}

async function handler(req, res) {
  let requestUrl;
  try { requestUrl = new URL(req.url, "https://" + (req.headers.host || "institutionalea.com")); }
  catch { return json(res, 400, { error: "INVALID_URL" }); }

  const path = requestUrl.pathname;
  const controlAction = resolveOperatorAction(path);
  const route = resolveRoute(path);
  if (req.method !== "GET" && !(req.method === "POST" && controlAction)) {
    return json(res, 405, { error: "METHOD_NOT_ALLOWED" });
  }
  if (!originAllowed(req)) return json(res, 403, { error: "ORIGIN_NOT_ALLOWED" });
  if (path !== "/api/accounts" && path !== "/api/control-info" && !route && !controlAction) {
    return json(res, 404, { error: "NOT_FOUND" });
  }

  const accessToken = bearerToken(req);
  if (!accessToken) return json(res, 401, { error: "AUTHENTICATION_REQUIRED" });

  let baseConfig;
  try { baseConfig = configFromEnv(false); } catch (error) {
    return json(res, 503, { error: "SERVER_CONFIGURATION_ERROR", message: error.message });
  }

  let user;
  try { user = await verifyUser(baseConfig, accessToken); } catch {
    return json(res, 401, { error: "INVALID_SESSION" });
  }
  if (!user) return json(res, 401, { error: "INVALID_SESSION" });

  let operator = false;
  try { operator = await verifyOperator(baseConfig, accessToken); } catch {
    return json(res, 503, { error: "OPERATOR_VERIFICATION_UNAVAILABLE" });
  }

  if (path === "/api/accounts" && !operator) {
    let entitlement;
    try { entitlement = await getEntitlement(baseConfig, accessToken); } catch {
      return json(res, 503, { error: "ENTITLEMENT_VERIFICATION_UNAVAILABLE" });
    }
    const entitled = entitlement.authenticated === true
      && ["trialing", "active"].includes(String(entitlement.status || "").toLowerCase());
    if (!entitled) {
      return json(res, 403, { error: "ACTIVE_ENTITLEMENT_REQUIRED", entitlementStatus: entitlement.status || "none" });
    }
    let accounts;
    try { accounts = await getOwnedAccounts(baseConfig, accessToken, user.id); } catch {
      return json(res, 503, { error: "ACCOUNT_OWNERSHIP_VERIFICATION_UNAVAILABLE" });
    }
    return json(res, 200, {
      accounts: accounts.map((account) => ({
        id: account.id,
        account_number: maskAccountNumber(account.account_number),
        broker_name: account.broker_name,
        server_name: account.server_name,
        currency: account.currency,
        account_type: account.account_type,
        last_synced_at: account.last_synced_at,
      })),
      timestamp: new Date().toISOString(),
    });
  }

  if (!operator) return json(res, 403, { error: "OPERATOR_ACCESS_REQUIRED" });

  let config;
  try { config = configFromEnv(true); } catch (error) {
    return json(res, 503, { error: "SERVER_CONFIGURATION_ERROR", message: error.message });
  }
  const accountId = config.operatorAccountId;

  if (path === "/api/accounts") {
    return json(res, 200, {
      accounts: [{
        id: accountId,
        account_number: "",
        broker_name: null,
        server_name: null,
        currency: null,
        account_type: "operator-configured",
        last_synced_at: null,
      }],
      timestamp: new Date().toISOString(),
    });
  }

  if (path === "/api/control-info") {
    return json(res, 200, {
      baseUrl: "https://" + req.headers.host,
      token: null,
      transport: "same-origin-supabase-operator-only",
    });
  }

  if (controlAction) {
    let body;
    try { body = await readJsonBody(req); } catch (error) {
      return json(res, error.message === "REQUEST_BODY_TOO_LARGE" ? 413 : 400, { error: error.message || "INVALID_JSON_BODY" });
    }
    const requestId = randomUUID();
    try {
      await insertOperatorAudit(
        config, accessToken, user.id, accountId, controlAction.action,
        "REQUESTED", "REQUESTED", requestId, null, "Supabase operator command accepted by gateway"
      );
    } catch {
      return json(res, 503, { error: "OPERATOR_AUDIT_UNAVAILABLE", message: "The command was not sent because its audit record could not be saved." });
    }

    if (controlAction.confirmationRequired && body.confirmed !== true) {
      await insertOperatorAudit(
        config, accessToken, user.id, accountId, controlAction.action,
        "RESULT", "FAILED", requestId, null, "Rejected: explicit UI confirmation was not supplied"
      ).catch(() => {});
      return json(res, 400, { error: "CONFIRMATION_REQUIRED" });
    }
    try {
      const result = await fetchVpsCommand(
        config,
        accountId,
        user.id,
        controlAction.upstream,
        controlAction.confirmationRequired ? { confirmed: true } : {}
      );
      await insertOperatorAudit(
        config, accessToken, user.id, accountId, controlAction.action,
        "RESULT", result.success === false ? "FAILED" : "SUCCESS", requestId,
        result.state || null, result.message || "VPS command returned"
      ).catch(() => {});
      return json(res, result.success === false ? 409 : 200, sanitize(result));
    } catch (error) {
      await insertOperatorAudit(
        config, accessToken, user.id, accountId, controlAction.action,
        "RESULT", "FAILED", requestId, null,
        error?.payload?.error || error?.message || "VPS control endpoint unavailable"
      ).catch(() => {});
      const status = Number(error?.statusCode || 503);
      return json(res, status === 401 || status === 403 ? 503 : status, {
        error: "VPS_CONTROL_UNAVAILABLE",
        message: error?.payload?.error || error?.message || "The VPS control endpoint is unavailable",
      });
    }
  }

  const requestedAccountId = route.accountId || requestUrl.searchParams.get("accountId");
  if (requestedAccountId && requestedAccountId !== accountId) {
    return json(res, 403, { error: "ACCOUNT_ACCESS_DENIED" });
  }

  if (route.kind === "dashboard") {
    try {
      const results = await Promise.all([
        fetchVpsJson(config, accountId, "/api/status"),
        fetchVpsJson(config, accountId, "/api/mobile-sync/cloud-bundle?candles=0&drawings=0&limit=1"),
        fetchVpsJson(config, accountId, "/api/logs?limit=50"),
      ]);
      const status = results[0];
      const bundle = results[1];
      const logs = results[2];
      return json(res, 200, sanitize({
        status,
        metrics: transformBundle("metrics", bundle),
        positions: transformBundle("positions", bundle),
        pendingOrders: transformBundle("orders", bundle),
        logs,
        fetchedAt: new Date().toISOString(),
      }));
    } catch {
      return json(res, 503, { error: "VPS_UNAVAILABLE", message: "The VPS monitoring gateway is unavailable" });
    }
  }

  const target = buildUpstreamUrl(config, route, requestUrl);
  const controller = new AbortController();
  const timeoutMs = route.kind === "sse" ? 55000 : 12000;
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  if (route.kind === "sse") res.on("close", () => controller.abort());

  try {
    const upstream = await fetch(target, {
      method: "GET",
      headers: {
        Authorization: "Bearer " + config.vpsKey,
        "X-IEA-Account-Id": accountId,
        Accept: route.kind === "sse" ? "text/event-stream" : "application/json",
        "Cache-Control": "no-store",
      },
      signal: controller.signal,
      cache: "no-store",
    });

    if (!upstream.ok) {
      const raw = await upstream.text();
      let detail = {};
      try { detail = JSON.parse(raw); } catch {}
      return json(res, upstream.status === 401 || upstream.status === 403 ? 503 : upstream.status, {
        error: "VPS_GATEWAY_ERROR",
        message: detail.error || "The VPS monitoring gateway rejected the request",
      });
    }

    if (route.kind === "sse") {
      await streamSse(res, upstream);
      return;
    }

    const body = await upstream.json();
    const transformed = route.kind === "json" ? body : transformBundle(route.kind, body);
    return json(res, 200, sanitize(transformed));
  } catch (error) {
    if (!res.writableEnded) {
      return json(res, 503, {
        error: "VPS_UNAVAILABLE",
        message: error?.name === "AbortError" ? "The VPS request timed out" : "The VPS monitoring gateway is unavailable",
      });
    }
  } finally {
    clearTimeout(timeout);
  }
}

export const __testables = {
  READ_ONLY,
  OPERATOR_CONTROL_ACTIONS,
  resolveOperatorAction,
  ACCOUNT_ROUTE_MAP,
  accountIdFromPath,
  resolveRoute,
  maskAccountNumber,
  sanitize,
  isChartPath,
  originAllowed,
  transformBundle,
  normalizeTradingAccount,
  filterOwnedActiveAccounts,
};

export default handler;
