# Institutional EA — Production Integration Audit

**Audit Date:** 2026-12-21
**Audited Branch:** `main`
**Web Repository:** `C:\Users\Gackstone_Baraka\Downloads\BM Institutional EA`
**Engine Repository:** Not present in current workspace
**VPS:** Contabo, Ubuntu 26.04, IP: 213.199.46.25, user: iea-deploy
**Supabase Project:** `itnxilvehaeokxvauujk` (eu-west-1)
**Production Website:** https://institutionalea.com

---

## Executive Summary

The repository contains a static web UI, a web-to-gateway adapter, an **incomplete VPS gateway with mock handlers**, and a desktop-reference Electron application. The actual Python trading engine, MT5 terminal, bridge process, and VPS deployment are **not present** in this repository. 

**Critical finding:** The website currently displays "engine online" status but shows **no trading data** because the gateway returns **mock/placeholder responses** for all trading-data endpoints. The causes are code-level bugs, missing infrastructure, and absent security boundaries.

**No production database rows, risk rules, account records, or live-trading settings were modified during this audit.**

---

## Confirmed Code-Level Blockers

### 1. Gateway allowlist strips leading slash — all API paths return 404
- **File:** `vps-gateway/src/index.ts` (line 233 in `index.js`)
- **Root cause:** `allowlistProxy` normalizes `originalPath.startsWith("/") ? originalPath.slice(1) : originalPath`, then checks against `ALLOWED_PATHS` which contains values **with** leading slashes (`/api/status`, `/api/metrics`, etc.)
- **Effect:** Every trading-data proxy request is normalized to `api/status`, `api/metrics`, etc., which are **not** in the `ALLOWED_PATHS` Set → `404 Not found`
- **Fix:** Remove the `slice(1)` normalization, or remove leading slashes from `ALLOWED_PATHS`. The former is correct since all entries in `ALLOWED_PATHS` include the leading `/`.

### 2. All trading-data endpoints return mock/placeholder data
- **Files:** `vps-gateway/index.js` endpoints `/api/status`, `/api/metrics`, `/api/positions`, `/api/pending-orders`
- **Root cause:** Each handler returns a hard-coded mock object instead of querying the Python engine:
  - `/api/status` → `{status: "STOPPED", uptime: 0, memoryMb: 0}` (line 358-363)
  - `/api/metrics` → `{positionsCount: 0, openPositions: 0, pendingOrders: 0, dailyPnl: 0, balance: 10000, equity: 10000}` (line 368-376)
  - `/api/positions` → `{positions: [], total: 0}` (line 381)
  - `/api/pending-orders` → `{orders: [], total: 0}` (line 386)
- **Effect:** The frontend always sees zero positions, zero orders, demo balance regardless of actual engine state
- **Fix:** Replace mock returns with calls to the Python engine API. If the engine is unavailable, return explicit 503 with structured error — **never** fabricate data.

### 3. Gateway auth uses `req.ip` for role, not Supabase identity
- **File:** `vps-gateway/index.js` `ensureAuthenticated` (line 140-146) and `login` route (line 167-217)
- **Root cause:** `ensureAuthenticated` checks `req.session.user` which is set during login from `req.ip || "unknown"` (line 189). The `getRole` function (auth.js line 31-40) matches the IP against configured `GATEWAY_TRADER_EMAILS` — **not** against the Supabase authenticated user.
- **Effect:** No per-user account isolation. Any visitor who knows the gateway URL can access endpoints if they match the hard-coded trader email, or anyone can access viewer endpoints. No account ownership enforcement.
- **Fix:** Replace IP-based role assignment with Supabase JWT verification. Map `auth.uid()` to an authorized bridge/device/account and enforce account ownership on every read/command.

### 4. Gateway and engine share `127.0.0.1:8765` — self-proxy design
- **File:** `vps-gateway/index.js` config (line 28-29), proxy targets (line 321-325), SSE forward (line 320-337)
- **Root cause:** `bindIp` defaults to `127.0.0.1`, `port` defaults to `8765`. The proxy constructs `targetUrl = `http://${bindIp}:${port}${originalPath}`` (line 239). The SSE forward also fetches from `http://${bindIp}:${port}/api/events` (line 320-325).
- **Effect:** If the gateway and engine run on the same host/port, the gateway proxies to itself. The engine must listen on a **different** host/port. The browser must never call `127.0.0.1:8765` directly.
- **Fix:** Separate `GATEWAY_PORT` from `ENGINE_HOST`/`ENGINE_PORT`. The gateway proxies to the engine upstream address. The frontend authenticates through the Vercel API route, not directly to the gateway.

### 5. No Supabase-backed bridge/auth session — IP-derived roles only
- **File:** `vps-gateway/index.js`, `middleware.js`, `auth.js`
- **Root cause:** No Supabase JWT verification middleware exists. The login route sets `req.session.user = {role, email: userEmail}` where `email = req.ip`. There is no Supabase `onAuthStateChange`, no JWT extraction, no `req.user` population from a Supabase token.
- **Effect:** The gateway has **no** knowledge of the Supabase authenticated user. The website's Supabase auth (Phase 1-13) is isolated from the gateway. No per-user, per-account access control is possible.
- **Fix:** Implement server-side Supabase auth middleware that verifies the user's JWT, extracts `auth.uid()`, maps it to an authorized bridge device/account, and enforces RLS/account ownership on every request.

### 6. Frontend has no confirmed server-side integration for trading-data endpoints
- **File:** `public/index.html`, `public/assets/index-ZucdWRb2.js` (minified)
- **Root cause:** The frontend JavaScript bundle (797 KB minified) has no original source in the repository. The `electron-api-web.js` falls back to mock mode when `window.__IEA_CONFIG__.apiBase` is undefined (runtime-config.js line 17-22). No Vercel server-side routes proxy to the VPS engine with Supabase auth.
- **Effect:** The dashboard has no verified data source. Status shows "online" (mock) but positions/orders/equity are always zero.
- **Fix:** Create Vercel API routes that: (1) verify Supabase authenticated user, (2) map user → authorized account, (3) forward authorized requests to VPS gateway with server-only API key, (4) return sanitized JSON to the browser. The browser must never communicate directly with the VPS or see the API secret.

### 7. Python engine, MT5, and bridge not installed on VPS
- **Status:** The actual Python trading engine, MT5 terminal under Wine, bridge process, and per-account service identities are **not present** in the current workspace or VPS configuration.
- **Impact:** No real telemetry can be collected. All endpoints must return explicit unavailable states until the full stack is deployed.

### 7. Supabase tables exist but are not populated with account data
- **Audit finding (from production_engine_connection_audit.md):**
  - Tables: `trading_accounts`, `bot_instances`, `bot_configs`, `bot_commands`, `bot_events`, `bridge_devices`, `bridge_pairing_sessions`, `market_candles`, `raw_open_positions`, `raw_deals`, `raw_orders`, `risk_rules`, `risk_limits_local_snapshot`, `profiles`, `entitlements`
  - **But:** "Schema presence does not establish that the website or gateway currently writes/reads the required live data. The current gateway source does not implement a Supabase-backed broker/engine session, account selector, realtime event pipeline, or validated command queue."
- **Status:** Zero records in `trading_accounts`, `bot_instances`, etc. (per audit)
- **Fix:** Implement account registration/provisioning workflow. Create account-to-engine mappings. Populate Supabase from actual engine discovery, not mock data.

---

## Required Implementation Plan

### Phase A: VPS Provisioning (immediate, on Contabo 213.199.46.25)
1. **Create restricted deployment user** `iea-deploy` without root access
2. **Configure sudoers** for exact approved script only (`/usr/local/sbin/iea-deploy-bootstrap`)
3. **Install Ubuntu 26.04** dependencies: Python, Wine, Xvfb, Caddy, systemd, Git, UFW, TLS dependencies
4. **Create root-owned provisioning script** `/usr/local/sbin/iea-deploy-bootstrap` (idempotent, validated, logged, rollback-capable)
5. **Configure UFW firewall:** Allow only HTTPS (443), block 8765/5555/5556 from internet
6. **Generate TLS certificate** for production hostname (not self-signed in production)
7. **Install Caddy** as HTTPS reverse proxy terminating TLS, proxying to engine API

### Phase B: Python Engine & MT5 Installation
1. **Review** `docs/UBUNTU_WINE_MULTI_ACCOUNT_RUNBOOK.md` (not present — obtain from engine repo)
2. **Create per-account Linux service identities** with independent Wine prefixes and MT5 data directories
3. **Install MT5 terminal** under Wine for each account (correct broker demo server)
4. **Configure headless execution** using Xvfb or supported display approach
5. **Configure separate bridge process** per account with unique loopback ports
6. **Install systemd services:** `institutional-ea-engine@.service`, `institutional-ea-bridge@.service`, `institutional-ea-mt5@.service`
7. **Set EXECUTION_MODE=DEMO, LIVE_TRADING_ENABLED=false, REQUIRE_LIVE_CONFIRMATION=true**
8. **Verify service isolation:** Each account's Wine prefix, MT5 data, and bridge are completely separate
9. **Do not** create live trading connections or request broker passwords in chat/logs

### Phase B: VPS API Gateway Fixes
1. **Fix allowlist bug:** Remove `slice(1)` normalization or strip leading slashes from `ALLOWED_PATHS`
2. **Replace all mock endpoints** with Python engine API calls. Return 503 with structured error if engine unavailable — never fabricate data
3. **Implement Supabase JWT auth middleware:** Verify user's JWT, extract `auth.uid()`, map to authorized bridge device/account
4. **Separate GATEWAY_PORT from ENGINE_HOST/ENGINE_PORT:** Engine must not share host/port with gateway
5. **Add account-scoped authorization:** User A cannot retrieve User B's account by changing account ID
6. **Add structured error responses** with: account identifier, engine status, MT5 terminal status, broker connection status, last sync timestamp, data freshness, source of data, error information

### Phase C: Vercel Server-Side Integration
1. **Create Vercel API routes** for all protected endpoints:
   - `GET /api/engine/health`
   - `GET /api/engine/status`
   - `GET /api/engine/mt5/status`
   - `GET /api/accounts`
   - `GET /api/accounts/:accountId/snapshot`
   - `GET /api/accounts/:accountId/metrics`
   - `GET /api/accounts/:accountId/positions`
   - `GET /api/accounts/:accountId/pending-orders`
   - `GET /api/accounts/:accountId/trades`
   - `GET /api/accounts/:accountId/history`
   - `GET /api/accounts/:accountId/equity`
   - `GET /api/accounts/:accountId/signals`
   - `GET /api/accounts/:accountId/events`
2. **For each route:**
   - Verify current Supabase authenticated user (`getServerSession` with Supabase SDK)
   - Retrieve requested account using authenticated user's identity
   - Verify account ownership through RLS or trusted server-side check
   - Reject requests for accounts user does not own
   - Forward only authorized account requests to VPS gateway with server-only API key
   - Validate VPS response structure
   - Return sanitized structured JSON to frontend
3. **Configure Vercel environment variables:**
   - `VPS_ENGINE_API_KEY` → root-protected secret on VPS, never exposed to browser
   - `VPS_ENGINE_BASE_URL` → `https://api.institutionalea.com` (or actual VPS hostname)
   - If no suitable hostname: configure dedicated API hostname with valid TLS certificate
4. **Never** expose `VPS_ENGINE_API_KEY` or `VPS_ENGINE_BASE_URL` to the browser
5. **Never** write secrets to frontend JavaScript, HTML, runtime config, or browser storage

### Phase D: Supabase Data Model & Account Ownership
1. **Ensure Supabase schema** has required tables (already present per audit):
   - `trading_accounts`, `bot_instances`, `bot_events`, `bridge_devices`, etc.
2. **Implement account ownership RLS policies:**
   - Policies must enforce that users can only read/write their own accounts
   - Use `auth.uid()` for ownership checks
3. **Persist and associate:**
   - User ID → Trading account ID
   - Broker, broker server, account type, account currency
   - Engine instance ID, VPS service identity
   - Account service status, last synchronization time
   - Trading events, open positions, pending orders
   - Trade history, equity and balance snapshots
4. **Use foreign keys and indexes** for performance
5. **Implement migrations** for schema changes, test before deployment
6. **Do not store** broker passwords or VPS API secrets in ordinary trading-account metadata
7. **If account not configured:** return `ACCOUNT_NOT_CONFIGURED` state clearly
8. **If MT5 connected but no positions:** return actual empty positions list, show correct empty state

### Phase E: Real Telemetry Collection Pipeline
1. **MT5 → Python engine:** Bridge process collects market data, positions, orders, trade history
2. **Python engine → VPS gateway:** Engine API endpoints serve real data (not mock)
3. **VPS gateway → Vercel API:** Server-only requests with API key validation
4. **Vercel API → Browser:** Sanitized JSON with proper state distinctions:
   - LIVE / DEMO / CENT / PROP labels
   - Stale-data timestamps (never display cached as live)
   - Empty states accurately (no positions = empty positions list)
   - Distinct states: online / offline / MT5 disconnected / broker auth failure / no account configured / stale telemetry warning / API error with retry
5. **Respect account currency and broker precision** (USD vs cent-account values)
6. **Do not combine** USD and cent-account values without proper normalization
7. **Do not infer** profit or account balance from placeholder values
8. **Use efficient polling** or event-driven mechanism. Avoid excessively frequent polling.
9. **If historical info unavailable:** clearly distinguish unavailable history from zero performance

### Phase F: Frontend Dashboard Fixes
1. **Audit every dashboard component** showing engine status, metrics, positions, orders, performance
2. **Replace hard-coded/mock values** with new authenticated Vercel API
3. **Implement states for every component:**
   - Initial loading state
   - Real online state (with data freshness timestamp)
   - Offline state
   - MT5 disconnected state
   - Broker authentication failure state
   - No account configured state
   - No positions state (display empty positions UI)
   - No historical data state (show appropriate message, not fabricated data)
   - Stale telemetry warning (data older than threshold)
   - API error and retry state
4. **Engine status indicator** based on actual health and connection responses
5. **If VPS reachable but MT5 disconnected:** show that distinction clearly
6. **If Python engine running but no account configured:** do not display fully operational trading status
7. **Preserve existing Institutional EA visual design and responsive layout**
8. **Do not redesign unrelated website pages**

### Phase G: Real-Server Acceptance Tests
Execute against actual VPS and deployed services:

**VPS provisioning:**
- Confirm Ubuntu 26.04 version
- Confirm required packages installed
- Confirm Wine installation and version
- Confirm service users created with correct permissions
- Confirm protected environment files (`/etc/institutional-ea/api.env`)
- Confirm systemd services installed and running
- Confirm firewall configuration (UFW, only HTTPS 443 open)
- Confirm HTTPS certificate valid for production hostname

**API security:**
- Valid API credential accepted (constant-time comparison)
- Missing credential rejected (401)
- Invalid credential rejected (401)
- Revoked credential rejected
- API secret **never** returned to the browser
- API secret **never** appears in logs or stdout
- Public access to internal MT5 bridge ports blocked (127.0.0.1 only)

**Account authorization:**
- Authenticated user can retrieve **their own** account
- Unauthenticated request rejected (401/403)
- User A cannot retrieve User B's account (403)
- Invalid account ID rejected (404/400)
- Account mapping cannot be manipulated by changing request parameters

**Engine and MT5:**
- Python service status checked (active/inactive)
- Bridge service status checked (connected/disconnected)
- MT5 terminal process checked (running/stopped)
- Broker login status checked (authenticated/unauthenticated)
- Actual account snapshot retrieved (real data or ACCOUNT_NOT_CONFIGURED)
- Actual open positions retrieved (empty list or real positions)
- Actual pending orders retrieved (empty list or real orders)
- Actual history retrieved where available (empty or real entries)
- Data freshness timestamp verified (within acceptable threshold)

**Frontend:**
- Website retrieves **actual** VPS data (not placeholder)
- Account metrics displayed correctly (from real API)
- Empty positions displayed accurately (empty state UI)
- Engine/MT5 status distinction works (LIVE vs DEMO vs OFFLINE)
- API failure produces clear error state (not silent fallback)
- Dashboard refresh retrieves updated information

**Safety:**
- Demo-only mode verified (EXECUTION_MODE=DEMO)
- Live trading remains disabled (LIVE_TRADING_ENABLED=false)
- No real orders are placed (verified through API calls and engine logs)

For every test, record:
- Test name
- Actual command or request (method, URL, headers, body)
- Expected result
- Actual result
- Pass/fail
- Evidence or log reference

Do not mark an unexecuted test as passed.

If MT5 authentication cannot be completed because broker details or credentials are unavailable, report the exact blocked tests and finish every other possible test.

### Phase H: Deployment and GitHub Management
1. Create feature branch in web repo: `feat/production-vps-telemetry`
2. Create feature branch in engine repo (when available): same
3. Make changes in appropriate repositories only
4. Run all relevant tests and quality checks
5. Do **not** use force push
6. Do **not** delete existing production configuration or user data
7. Do **not** overwrite existing secrets
8. Commit meaningful changes with descriptive messages
9. Push branches to corresponding GitHub repositories
10. Create pull requests through established workflow
11. Deploy only after confirming relevant checks pass
12. Do **not** claim deployment succeeded merely because GitHub accepted a push

### Phase I: Required Documentation
**In web repository:**
- `docs/VPS_API_INTEGRATION.md` — VPS API endpoint contract, auth flow, error formats
- `docs/FRONTEND_TRADING_TELEMETRY.md` — Telemetry pipeline, state chart, data freshness rules
- `docs/VERCEL_ENVIRONMENT_CONFIGURATION.md` — VPS_ENGINE_API_KEY, VPS_ENGINE_BASE_URL setup
- `docs/PRODUCTION_ACCEPTANCE_REPORT.md` — Final verification results

**In engine repository (when available):**
- `docs/VPS_PROVISIONING.md` — Full provisioning script, firewall config, service users
- `docs/UBUNTU_WINE_MULTI_ACCOUNT_RUNBOOK.md` — Per-account Wine prefixes, MT5 isolation
- `docs/VPS_API_SECURITY.md` — Auth middleware, API key management, rate limits
- `docs/MT5_TELEMETRY_API.md` — Bridge protocol, data formats, heartbeat mechanism
- `docs/PRODUCTION_ACCEPTANCE_REPORT.md` — Engine/MT5 deployment verification

Documentation must reflect **actual implemented configuration**, not intended future functionality.

### Phase J: Execution Rules
- Work autonomously through all tasks that can safely be completed with available access
- Do not stop after the audit
- Do not ask for approval for routine code changes, tests, documentation, or safe deployment steps
- Do not invent broker credentials, API responses, VPS state, or successful test results
- Do not expose secrets in chat or source code
- Do not grant unrestricted root access
- Do not disable security controls to make integration work
- Do not enable live trading
- If essential external detail is missing, complete all independent tasks and clearly identify the exact remaining blocker
- If operation requires interactive authentication, request that authentication securely rather than asking user to paste passwords

### Phase K: Final Completion Report Classifications
- **COMPLETE:** verified working on actual production infrastructure
- **PARTIAL:** implemented but not fully verified
- **BLOCKED:** cannot proceed without external requirement
- **NOT IMPLEMENTED:** not completed

**Final goal:** Working Institutional EA website at https://institutionalea.com that retrieves actual trading account and MT5 data from the VPS through a secure authenticated server-to-server API.

A green engine indicator without actual telemetry is **not** an acceptable completion result.

---

## Immediate Next Steps

1. **Create the production integration audit** (complete — above)
2. **Provision the VPS** with restricted deployment user and dependencies
3. **Install and configure** the Python trading engine, Wine, MT5, and bridge processes
4. **Fix the VPS gateway** allowlist bug and replace all mock endpoints
5. **Implement Supabase JWT auth middleware** in the gateway
6. **Separate gateway port from engine upstream** host/port
7. **Create Vercel API routes** with Supabase auth + VPS API key
8. **Populate Supabase** with account-to-engine mappings
9. **Execute acceptance tests** against actual infrastructure
10. **Deploy and verify** end-to-end flow
