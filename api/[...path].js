import { URL } from "node:url";

const READ_ROUTES = new Map([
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
  ["/api/config", { upstream: "/api/config", kind: "json" }],
  ["/api/config/history", { upstream: "/api/config/history", kind: "json" }],
  ["/api/operations", { upstream: "/api/operations", kind: "json" }],
  ["/api/errors", { upstream: "/api/errors", kind: "json" }],
  ["/api/risk/decisions", { upstream: "/api/risk/decisions", kind: "json" }],
  ["/api/alerts/settings", { upstream: "/api/alerts/settings", kind: "json" }],
  ["/api/btcusd/status", { upstream: "/api/btcusd/status", kind: "json" }],
  ["/api/ati/status", { upstream: "/api/ati/status", kind: "json" }],
  ["/api/ati/audits", { upstream: "/api/ati/audits", kind: "json" }],
  ["/api/ati/candidates", { upstream: "/api/ati/candidates", kind: "json" }],
  ["/api/ati/execution", { upstream: "/api/ati/execution", kind: "json" }],
  ["/api/ati/reports/daily", { upstream: "/api/ati/reports/daily", kind: "json" }],
  ["/api/ati/reports/weekly", { upstream: "/api/ati/reports/weekly", kind: "json" }],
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

const CONTROL_ROUTES = new Map([
  "/api/engine/start", "/api/engine/stop", "/api/engine/restart",
  "/api/engine/pause", "/api/engine/resume", "/api/engine/emergency-stop",
  "/api/engine/clear-emergency-stop", "/api/mt5/connect", "/api/mt5/disconnect",
  "/api/btcusd/enable", "/api/btcusd/disable", "/api/btcusd/start",
  "/api/btcusd/stop", "/api/btcusd/pause", "/api/btcusd/resume",
  "/api/mt5/sync", "/api/mt5/deploy-ea", "/api/trades/modify", "/api/trades/close",
  "/api/trades/close-all-bot", "/api/orders/cancel", "/api/orders/cancel-all", "/api/config/preview",
  "/api/config/apply", "/api/config/rollback", "/api/operations/run",
  "/api/operations/cancel", "/api/errors/resolve", "/api/logs/clear",
  "/api/alerts/settings", "/api/alerts/test", "/api/telegram/test",
  "/api/mobile-sync/enable", "/api/mobile-sync/disable",
  "/api/mobile-sync/pairing-code", "/api/mobile-sync/devices/revoke",
  "/api/mobile-sync/devices/revoke-all", "/api/ati/sync", "/api/ati/audit-all",
  "/api/ati/train", "/api/ati/approve", "/api/ati/rollback",
].map((path) => [path, { upstream: path, kind: "control", method: "POST" }]));

const MAX_UPSTREAM_BYTES = 4 * 1024 * 1024;
async function readBoundedJson(response, maxBytes = MAX_UPSTREAM_BYTES) {
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    throw new Error("UPSTREAM_RESPONSE_TOO_LARGE");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("EMPTY_UPSTREAM_RESPONSE");
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new Error("UPSTREAM_RESPONSE_TOO_LARGE");
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder().decode(bytes));
  } finally {
    try { await reader.cancel(); } catch {}
  }
}

// Existing installations use both legacy and current column names. Fetch only
// through the caller’s RLS context; expose an explicit safe projection below.
const ACCOUNT_SELECT = "*";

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

function resolveRoute(path, method = "GET") {
  if (String(method).toUpperCase() === "POST" && CONTROL_ROUTES.has(path)) return CONTROL_ROUTES.get(path);
  if (READ_ROUTES.has(path)) return READ_ROUTES.get(path);
  if (CONTROL_ROUTES.has(path)) return CONTROL_ROUTES.get(path);
  const accountRoute = accountIdFromPath(path);
  if (accountRoute && ACCOUNT_ROUTE_MAP.has(accountRoute.action)) {
    return { ...ACCOUNT_ROUTE_MAP.get(accountRoute.action), accountId: accountRoute.id };
  }
  return null;
}

function allowedBrowserOrigins() {
  // The apex domain is actively used by existing dashboard sessions, while
  // www remains the canonical public hostname. Keep both exact HTTPS origins
  // allowed even when PUBLIC_APP_ORIGINS is explicitly configured in Vercel.
  const requiredOrigins = [
    "https://institutionalea.com",
    "https://www.institutionalea.com",
  ];
  const configuredOrigins = String(process.env.PUBLIC_APP_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  return [...new Set([...requiredOrigins, ...configuredOrigins])];
}

function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost") return false;
    return allowedBrowserOrigins().includes(parsed.origin);
  } catch {
    return false;
  }
}

function applyCors(req, res) {
  const origin = req.headers.origin;
  if (origin && originAllowed(req)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Cache-Control, Pragma, Accept");
  res.setHeader("Access-Control-Max-Age", "600");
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
  let vpsOrigin = "";
  try { vpsOrigin = new URL(vpsBase).origin; } catch {}
  if (!supabaseUrl || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl)) {
    throw new Error("SUPABASE_URL is missing or invalid");
  }
  if (!supabaseKey) throw new Error("SUPABASE_ANON_KEY or SUPABASE_PUBLISHABLE_KEY is required");
  if (requireVps && (vpsOrigin !== "https://mt5-api.institutionalea.com" || !vpsKey || vpsKey.length < 32)) {
    throw new Error("VPS_ENGINE_BASE_URL must be https://mt5-api.institutionalea.com and VPS_ENGINE_API_KEY must contain at least 32 characters");
  }
  return { supabaseUrl, supabaseKey, vpsBase, vpsKey };
}

async function fetchJson(url, options, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal, cache: "no-store", redirect: "error" });
    const data = await readBoundedJson(response);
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
  return result.data;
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
    .filter((row) => row && row.user_id === userId && (
      row.is_active !== undefined && row.is_active !== null
        ? row.is_active === true || row.is_active === 1 || row.is_active === "1"
        : ["configured", "connecting", "synced"].includes(String(row.account_status || "").toLowerCase())
    ))
    .map(normalizeTradingAccount);
}

function normalizeTradingAccount(row) {
  return {
    ...row,
    broker_name: row.broker_name ?? row.broker ?? null,
    server_name: row.server_name ?? row.broker_server ?? null,
    currency: row.currency ?? row.account_currency ?? null,
    last_synced_at: row.last_synced_at ?? row.last_sync ?? null,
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
      redirect: "error",
    });
    const data = await readBoundedJson(response);
    if (!response.ok || data === null) {
      throw new Error("VPS endpoint failed with HTTP " + response.status);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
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

function finiteNumberOrNull(value) {
  if(value===null || value===undefined || value==="") return null;
  const number=Number(value);
  return Number.isFinite(number) ? number : null;
}
function transformBundle(kind,body) {
  if(!body || typeof body!=="object" || Array.isArray(body)) throw new Error("Invalid read-only cloud bundle response");
  const bundle=body;
  if(kind==="metrics") {
    const stats=bundle.stats && typeof bundle.stats==="object" ? bundle.stats : {};
    const account=bundle.account && typeof bundle.account==="object" ? bundle.account : {};
    return {...stats,positionsCount:finiteNumberOrNull(stats.openPositionsCount),openPositions:finiteNumberOrNull(stats.openPositionsCount),pendingOrders:finiteNumberOrNull(stats.pendingOrdersCount),dailyPnl:finiteNumberOrNull(stats.todayPnl),balance:finiteNumberOrNull(account.balance),equity:finiteNumberOrNull(account.equity),currency:account.currency ?? stats.currency ?? null,updatedAt:account.updatedAt ?? bundle.meta?.generatedAt ?? null};
  }
  if(kind==="positions") {
    if(!Array.isArray(bundle.positions)) throw new Error("Position data is missing from the read-only cloud bundle");
    return {positions:bundle.positions,total:bundle.positions.length,currency:bundle.account?.currency ?? null,updatedAt:bundle.account?.updatedAt ?? null};
  }
  if(kind==="orders") {
    if(!Array.isArray(bundle.orders)) throw new Error("Pending-order data is missing from the read-only cloud bundle");
    return {orders:bundle.orders,total:bundle.orders.length,updatedAt:bundle.account?.updatedAt ?? null};
  }
  if(kind==="trades") {
    const trades=Array.isArray(bundle.trades)?bundle.trades:Array.isArray(bundle.deals)?bundle.deals:null;
    if(!trades) throw new Error("Trade-history data is missing from the upstream response");
    return {trades,total:trades.length};
  }
  return bundle;
}

async function streamSse(res, upstreamResponse) {
  res.statusCode = upstreamResponse.status;
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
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
  if (!originAllowed(req)) return json(res, 403, { error: "ORIGIN_NOT_ALLOWED" });
  applyCors(req, res);

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.setHeader("Content-Length", "0");
    return res.end();
  }
  if (req.method !== "GET" && req.method !== "POST") return json(res, 405, { error: "METHOD_NOT_ALLOWED" });

  const canonicalApiHost = String(process.env.API_CANONICAL_HOST || "").trim().toLowerCase();
  if (canonicalApiHost && String(req.headers.host || "").split(":")[0].toLowerCase() !== canonicalApiHost) {
    return json(res, 421, { error: "API_HOST_MISMATCH" });
  }

  let requestUrl;
  try {
    requestUrl = new URL(req.url, "https://" + (req.headers.host || "institutionalea.com"));
  } catch {
    return json(res, 400, { error: "INVALID_URL" });
  }

  const path = requestUrl.pathname;
  if (path !== "/api/accounts" && path !== "/api/control-info" && !resolveRoute(path)) {
    return json(res, 404, { error: "NOT_FOUND" });
  }

  // Fail closed: all VPS service/control commands remain disabled until the
  // EA safety review, VPS configuration review, and explicit release approval
  // are complete. This guard runs before authentication, env lookup, or fetch.
  if (req.method === "POST" && CONTROL_ROUTES.has(path)) {
    return json(res, 503, {
      error: "VPS_SERVICE_CONTROLS_DISABLED",
      message: "VPS service commands are disabled pending completion of the EA safety prerequisites.",
    });
  }

  const accessToken = bearerToken(req);
  if (!accessToken) return json(res, 401, { error: "AUTHENTICATION_REQUIRED" });

  let config;
  const needsVps = path !== "/api/accounts" && path !== "/api/control-info";
  try { config = configFromEnv(needsVps); } catch (error) {
    return json(res, 503, { error: "SERVER_CONFIGURATION_ERROR" });
  }

  let user;
  try { user = await verifyUser(config, accessToken); } catch {
    return json(res, 401, { error: "INVALID_SESSION" });
  }
  if (!user) return json(res, 401, { error: "INVALID_SESSION" });

  let entitlement;
  try { entitlement = await getEntitlement(config, accessToken); } catch {
    return json(res, 503, { error: "ENTITLEMENT_VERIFICATION_UNAVAILABLE" });
  }
  const entitled = entitlement.authenticated === true && ["trialing", "active"].includes(String(entitlement.status || "").toLowerCase());
  if (!entitled) return json(res, 403, { error: "ACTIVE_ENTITLEMENT_REQUIRED", entitlementStatus: entitlement.status || "none" });

  if (path === "/api/control-info") {
    if (req.method !== "GET") return json(res, 405, { error: "METHOD_NOT_ALLOWED" });
    return json(res, 200, { baseUrl: "https://" + req.headers.host, token: null, transport: "central-api-account-control" });
  }

  let accounts;
  try { accounts = await getOwnedAccounts(config, accessToken, user.id); } catch {
    return json(res, 503, { error: "ACCOUNT_OWNERSHIP_VERIFICATION_UNAVAILABLE" });
  }

  if (path === "/api/accounts") {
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

  const route = resolveRoute(path, req.method);
  if (!route) return json(res, 404, { error: "NOT_FOUND" });
  if (route.method && req.method !== route.method) return json(res, 405, { error: "METHOD_NOT_ALLOWED" });
  if (!route.method && req.method !== "GET") return json(res, 405, { error: "METHOD_NOT_ALLOWED" });
  const requestedAccountId = route.accountId || requestUrl.searchParams.get("accountId");
  let account;
  if (requestedAccountId) {
    account = accounts.find((item) => item.id === requestedAccountId);
    if (!account) return json(res, 403, { error: "ACCOUNT_ACCESS_DENIED" });
  } else {
    if (accounts.length === 0) return json(res, 409, { error: "TRADING_ACCOUNT_NOT_PROVISIONED" });
    if (accounts.length > 1) return json(res, 409, { error: "ACCOUNT_SELECTION_REQUIRED" });
    account = accounts[0];
  }

  if (route.kind === "control") {
    let body = req.body;
    try {
      if (typeof body === "string") body = JSON.parse(body);
      if (Buffer.isBuffer(body)) body = JSON.parse(body.toString("utf8"));
    } catch {
      return json(res, 400, { error: "INVALID_JSON_BODY" });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json(res, 400, { error: "JSON_OBJECT_REQUIRED" });
    }
    if (Buffer.byteLength(JSON.stringify(body), "utf8") > 65536) {
      return json(res, 413, { error: "REQUEST_BODY_TOO_LARGE" });
    }
    if (["terminal_path", "executable_path", "data_folder", "experts_dir"].some((key) => Object.prototype.hasOwnProperty.call(body, key))) {
      return json(res, 400, { error: "CLIENT_FILESYSTEM_PATHS_NOT_ALLOWED" });
    }
    if (["/api/engine/emergency-stop", "/api/engine/clear-emergency-stop", "/api/trades/close-all-bot"].includes(path) && body.confirmed !== true) {
      return json(res, 400, { error: "EXPLICIT_CONFIRMATION_REQUIRED" });
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const upstream = await fetch(new URL(route.upstream, config.vpsBase), {
        method: "POST",
        headers: {
          Authorization: "Bearer " + config.vpsKey,
          "X-IEA-Account-Id": account.id,
          "Content-Type": "application/json",
          Accept: "application/json",
          "Cache-Control": "no-store",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
        cache: "no-store",
        redirect: "error",
      });
      const data = await readBoundedJson(upstream);
      return json(res, upstream.status, sanitize(data));
    } catch (error) {
      return json(res, 503, {
        error: "VPS_UNAVAILABLE",
        message: error?.name === "AbortError" ? "The VPS control request timed out" : "The VPS account control gateway is unavailable",
      });
    } finally {
      clearTimeout(timeout);
    }
  }

  if (isChartPath(path, route) && entitlement.chart_access !== true) {
    return json(res, 403, { error: "CHART_ACCESS_NOT_INCLUDED" });
  }

  if (route.kind === "dashboard") {
    try {
      const results = await Promise.all([
        fetchVpsJson(config, account.id, "/api/status"),
        fetchVpsJson(config, account.id, "/api/mobile-sync/cloud-bundle?candles=0&drawings=0&limit=1"),
        fetchVpsJson(config, account.id, "/api/logs?limit=50"),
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
      return json(res, 503, { error: "VPS_UNAVAILABLE", message: "The VPS account control gateway is unavailable" });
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
        "X-IEA-Account-Id": account.id,
        Accept: route.kind === "sse" ? "text/event-stream" : "application/json",
        "Cache-Control": "no-store",
      },
      signal: controller.signal,
      cache: "no-store",
      redirect: "error",
    });

    if (!upstream.ok) {
      try { await upstream.body?.cancel(); } catch {}
      return json(res, 503, { error: "VPS_GATEWAY_ERROR" });
    }

    if (route.kind === "sse") {
      await streamSse(res, upstream);
      return;
    }

    const body = await readBoundedJson(upstream);
    const transformed = route.kind === "json" ? body : transformBundle(route.kind, body);
    return json(res, 200, sanitize(transformed));
  } catch (error) {
    if (!res.writableEnded) {
      return json(res, 503, {
        error: "VPS_UNAVAILABLE",
        message: error?.name === "AbortError" ? "The VPS request timed out" : "The VPS account control gateway is unavailable",
      });
    }
  } finally {
    clearTimeout(timeout);
  }
}

export const __testables = {
  readBoundedJson,
  READ_ROUTES,
  CONTROL_ROUTES,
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
  configFromEnv,
  ACCOUNT_SELECT,
};

export default handler;
