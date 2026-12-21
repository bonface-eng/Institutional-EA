# Fixed VPS Gateway Index

## Bug: Gateway allowlist strips leading slash — all API paths return 404

**File:** `vps-gateway/index.js` line 233

**Root cause:** 
```javascript
function allowlistProxy(originalPath) {
  return async (req, res, next) => {
    const normalized = originalPath.startsWith("/") ? originalPath.slice(1) : originalPath;
    if (!ALLOWED_PATHS.has(normalized)) {
      return res.status(404).json({error: "Not found"});
    }
```

The `allowlistProxy` function normalizes paths by **removing** the leading `/` before checking against `ALLOWED_PATHS`. However, `ALLOWED_PATHS` is a `Set` containing values **with** leading slashes:
```javascript
const ALLOWED_PATHS = new Set([
  "/api/events",
  "/api/status",
  "/api/metrics",
  "/api/positions",
  "/api/pending-orders",
  // ... all entries have leading /
]);
```

**Effect:** 
- Request comes in for `/api/status`
- `originalPath` = `/api/status`
- `normalized` = `api/status` (leading `/` removed)
- `ALLOWED_PATHS.has("api/status")` → `false` (set contains `/api/status`)
- Returns `404 Not found`

**Result:** ALL trading-data proxy requests (`/api/metrics`, `/api/positions`, `/api/pending-orders`, etc.) return 404, which causes the frontend to display "engine offline" or show placeholder/mock data because the proxy never reaches the engine.

**Fix:** Remove the `slice(1)` normalization. The simplest fix is to change line 233 from:
```javascript
const normalized = originalPath.startsWith("/") ? originalPath.slice(1) : originalPath;
```
to:
```javascript
const normalized = originalPath;
```

Or alternatively, remove the leading slashes from all `ALLOWED_PATHS` entries. The former is preferred since the gateway should proxy the exact path received.

**Additional fix needed:** Replace all mock endpoint handlers with real engine API calls. Currently:
- `/api/status` → returns `{status: "STOPPED", uptime: 0, memoryMb: 0}` (mock)
- `/api/metrics` → returns `{positionsCount: 0, openPositions: 0, dailyPnl: 0, balance: 10000, equity: 10000}` (mock)
- `/api/positions` → returns `{positions: [], total: 0}` (mock)
- `/api/pending-orders` → returns `{orders: [], total: 0}` (mock)

These must be replaced with calls to the Python engine. If the engine is unavailable, return explicit 503 with structured error — **never** fabricate data.

## Updated allowlistProxy (fixed)

```javascript
function allowlistProxy(originalPath) {
  return async (req, res, next) => {
    // REMOVED: const normalized = originalPath.startsWith("/") ? originalPath.slice(1) : originalPath;
    // FIX: Use the path as-is
    if (!ALLOWED_PATHS.has(originalPath)) {
      return res.status(404).json({error: "Not found"});
    }

    const targetUrl = `http://${env.bindIp}:${env.port}${originalPath}`;
    // ... rest of proxy logic unchanged
  };
}
```

## Mock Endpoint Replacements

### `/api/status` — Replace mock with engine status
**Before:**
```javascript
app.get("/api/status", ensureViewerOrTrader, (req, res) => {
  const mockEngineState = {
    status: "STOPPED",
    uptime: 0,
    memoryMb: 0,
  };
  return res.json(mockEngineState);
});
```

**After:** Proxy to engine at `http://${bindIp}:${port}/api/status`
If engine unreachable, return 503:
```javascript
app.get("/api/status", ensureViewerOrTrader, (req, res) => {
  // Proxy handled by allowlistProxy middleware
  // If we reach here directly (no proxy), engine unavailable
  return res.status(503).json({
    error: "Engine unreachable",
    details: "Could not connect to trading engine",
    status: "UNKNOWN",
    timestamp: new Date().toISOString(),
  });
});
```

### `/api/metrics` — Replace mock with real metrics
**Before:**
```javascript
app.get("/api/metrics", ensureViewerOrTrader, (req, res) => {
  const mockMetrics = {
    positionsCount: 0,
    openPositions: 0,
    pendingOrders: 0,
    dailyPnl: 0,
    balance: 10000,
    equity: 10000,
  };
  return res.json(mockMetrics);
});
```

**After:** Proxy to engine. Return 503 if engine unavailable.

### `/api/positions` — Replace mock with real positions
**Before:**
```javascript
app.get("/api/positions", ensureViewerOrTrader, (req, res) => {
  return res.json({positions: [], total: 0});
});
```

**After:** Proxy to engine. Return actual positions list (may be empty = no open positions, but return `[]` not mock shape).

### `/api/pending-orders` — Replace mock with real pending orders
**Before:**
```javascript
app.get("/api/pending-orders", ensureViewerOrTrader, (req, res) => {
  return res.json({orders: [], total: 0});
});
```

**After:** Proxy to engine. Return actual pending orders list.

## Complete Fixed Gateway Index.js Changes

1. **Fix allowlistProxy:** Remove `slice(1)` normalization (line 233)
2. **Replace `/api/status` handler:** Remove mock, rely on proxy (or add explicit 503)
3. **Replace `/api/metrics` handler:** Remove mock, rely on proxy
4. **Replace `/api/positions` handler:** Remove mock, rely on proxy
5. Replace `/api/pending-orders` handler: Remove mock, rely on proxy
6. All other endpoints (`/api/trade/*`, `/api/events`, `/api/logs`, `/api/audit`, `/api/health`, `/api/control-info`) can remain as-is or be updated to proxy if needed

## Verification
After fix:
- `curl https://vps/in/api/status` should proxy to engine at 127.0.0.1:8765/api/status
- If engine returns `{status: "RUNNING", ...}`, frontend sees real status
- If engine is down, returns 503, frontend shows offline state (NOT mock "STOPPED")
- Positions endpoint returns actual positions list from engine
- No more 404s from allowlist mismatch