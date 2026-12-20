# Manual Test Checklist — VPS Demo-Account Stage

## Purpose
Verify the Institutional EA VPS gateway demo flow using the mock engine. All tests assume:
- Gateway running at `http://127.0.0.1:8765` (with auth enabled, `TRADING_ENABLED=false`)
- Mock engine running at `http://127.0.0.1:9876`
- Browser at `https://institutional-ea.yourdomain.com` (Vercel UI)
- TOTP 2FA with valid 6-digit code

---

## Test 1: Viewer Read-Only Check

| Step | Action | Expected Result |
|---|---|---|
| 1 | Navigate to `https://institutional-ea.yourdomain.com` | Login overlay `#iea-login-overlay` is visible |
| 2 | Enter **viewer** email (not in `GATEWAY_TRADER_EMAILS`) + valid password + TOTP | Login succeeds; role = `viewer` |
| 3 | Dashboard loads without error | UI shows read-only view |
| 4 | Attempt trade command (e.g., start bot) | Returns `"Live trading is disabled. Set TRADING_ENABLED=true in .env to enable."` (403) |
| 5 | View positions/metrics | Displays mock data (empty positions, balance = 10000) |
| 6 | Check `GET /api/audit` | Returns append-only log entries; no secret values visible |

**Pass criteria**: Viewer can read dashboard data; trade commands are gated by `TRADING_ENABLED=false` and role restrictions.

---

## Test 2: Trader with `TRADING_ENABLED=false` Rejected

| Step | Action | Expected Result |
|---|---|---|
| 1 | Login with **trader** email (in `GATEWAY_TRADER_EMAILS`) + valid password + TOTP | Login succeeds; role = `trader`; `tradingEnabled: false` |
| 2 | Attempt `POST /api/trade/order` | `403: Live trading is disabled. Set TRADING_ENABLED=true in .env to enable.` |
| 3 | Attempt `POST /api/trade/close-all` (without `confirm=true`) | `400: Missing confirm flag. Set confirm=true to close all positions.` |
| 4 | Attempt `POST /api/trade/close-all` (with `confirm=true`) | `403: Live trading is disabled. Close-all blocked when TRADING_ENABLED=false.` |
| 5 | Attempt `POST /api/trade/emergency-kill-switch` | `200: {"success": true, "message": "Emergency kill switch activated"}` (always works for authenticated users) |
| 6 | Check `GET /api/status` | `{"status": "STOPPED", "uptime": 0, "memoryMb": 0}` |

**Pass criteria**: Trader can login but all trade commands are blocked when `TRADING_ENABLED=false`; emergency kill-switch always works.

---

## Test 3: Trader with `TRADING_ENABLED=true` on DEMO Account

| Step | Action | Expected Result |
|---|---|---|
| 1 | Edit `.env` on gateway VPS: set `TRADING_ENABLED=true` |
| 2 | Restart gateway service (`nssm restart "Institutional-EA-Gateway"`) | Gateway picks up the change |
| 3 | Login with trader email + password + TOTP | `tradingEnabled: true` in auth response |
| 4 | Attempt `POST /api/trade/order` with valid body | `200: {"success": true, "message": "Order executed via <method>:<apiPath>"}` |
| 5 | Attempt `POST /api/trade/close-all` with `confirm=true` | `200: {"success": true, "closed_count": 0, "message": "All positions closed (confirmed)"}` |
| 6 | Attempt `POST /api/trade/emergency-kill-switch` | `200: {"success": true, "message": "Emergency kill switch activated"}` |
| 7 | Check audit log at `GET /api/audit` | Entry shows `action: trade:order` or `action: trade:close-all` with IP and timestamp |

**Pass criteria**: With `TRADING_ENABLED=true`, trader can execute trade commands; each command is audit-logged; emergency kill-switch still works.

**⚠️ Safety**: This test should only be done on a demo/test account, not a live MT5 account. The gateway proxies to 127.0.0.1:8765 where the mock engine runs — no real trades execute unless a real MT5 bridge is configured.

---

## Test 4: Kill Switch

| Step | Action | Expected Result |
|---|---|---|
| 1 | Login as trader (any TRADING_ENABLED setting) | Session cookie set |
| 2 | `POST /api/trade/emergency-kill-switch` (with valid CSRF token) | `200: {"success": true, "message": "Emergency kill switch activated"}` |
| 3 | Check `GET /api/status` (mock engine) | `{"status": "STOPPED", ...}` |
| 4 | Verify audit log entry | `action: trade:emergency-kill-switch`, `outcome: success` |

**Pass criteria**: Emergency kill-switch activates for any authenticated user, regardless of `TRADING_ENABLED` flag.

---

## Test 5: Reboot Recovery

| Step | Action | Expected Result |
|---|---|---|
| 1 | Note current gateway status (running, TRADING_ENABLED=false) | |
| 2 | Reboot Windows VPS | |
| 3 | After reboot, check gateway service | `nssm status "Institutional-EA-Gateway"` shows `Running` |
| 4 | Verify gateway auto-started on boot | Service startup type = `Automatic` (configured via NSSM) |
| 5 | Login and verify behavior | Same as before reboot: viewer role, trade commands gated, SSE connects |
| 6 | Check audit log continuity | Log entries from before reboot are still accessible at `GET /api/audit` |

**Pass criteria**: Gateway resumes operation after reboot without manual intervention; all security settings preserved.

---

## Test 6: External Port Scan — 8765 and MT5 Ports Closed

| Step | Action | Expected Result |
|---|---|---|
| 1 | From an external network (or simulated), attempt `curl http://YOUR_VPS_PUBLIC_IP:8765` | Connection refused or filtered (gateway binds to 127.0.0.1 only) |
| 2 | Attempt `curl http://YOUR_VPS_PUBLIC_IP:5555` (MT5 bridge) | Connection refused (Windows Firewall blocks from internet) |
| 3 | Attempt `curl http://YOUR_VPS_PUBLIC_IP:5556` (MT5 IPC) | Connection refused (Windows Firewall blocks from internet) |
| 4 | Verify `curl -I https://api.institutional-ea.yourdomain.com` | Returns 200 with TLS termination (Cloudflare Tunnel / Caddy) |
| 5 | Check Windows Firewall rules | `BLOCK 8765 from Internet`, `Block MT5 Bridge Ports` rules present and active |

**Pass criteria**: Gateway port (8765) and MT5 bridge ports (5555, 5556) are NOT publicly accessible; only HTTPS via reverse proxy works.

---

## Test 7: CSP and SSE Connectivity

| Step | Action | Expected Result |
|---|---|---|
| 1 | Open browser devtools → Network tab | SSE connection to `/api/events` established |
| 2 | Verify no CSP errors in console | `Content-Security-Policy` does not block `connect-src` or `event-source` |
| 3 | Disconnect/reconnect network | SSE reconnects automatically (EventSource default behavior) |
| 4 | Check `X-Request-ID` header on API responses | Present on all responses (requestIdMiddleware) |

**Pass criteria**: SSE stream delivers heartbeat events every ~25s; no CSP-related console errors.

---

## Test 8: CSRF Token Flow

| Step | Action | Expected Result |
|---|---|---|
| 1 | Login via `POST /api/login` (with valid credentials) | Response includes `X-XSRF-Token` header; `req.session.csrfToken` set |
| 2 | Extract `X-XSRF-Token` value from response | |
| 3 | Use the token in `X-XSRF-Token` header on `POST /api/trade/order` | `200` if trader role + TRADING_ENABLED; `403` if invalid/missing token |
| 4 | Omit `X-XSRF-Token` header on `POST /api/trade/order` | `403: Invalid or missing CSRF token` |
| 5 | Send wrong CSRF token | `403: Invalid or missing CSRF token` |

**Pass criteria**: Double-submit CSRF protection works: token from login header must be sent back on state-changing requests.

---

## Test 9: Login Lockout (Rate Limiting)

| Step | Action | Expected Result |
|---|---|---|
| 1 | Send 11 consecutive `POST /api/login` with wrong credentials (rapidly) | 10th request returns `429: Too many requests, please try again later.` with `retryAfter` |
| 11th+ request continues to return 429 | Until the rate limit window resets (1 minute) |
| 5 | Wait 65 seconds and retry | Login with wrong credentials succeeds (rate limit resets) |

**Pass criteria**: Rate limiter (`authLimiter`, 10 per minute) correctly throttles login attempts.

---

## Summary of Pass/Fail Criteria

| Test | Pass If |
|---|---|
| 1 (Viewer) | Dashboard loads; trade commands blocked; audit log works |
| 2 (Trader no trade) | All trade commands return 403; emergency kill works |
| 3 (Trader with trade) | Trade commands succeed with `TRADING_ENABLED=true`; audit logged |
| 4 (Kill switch) | Works for any authenticated user |
| 5 (Reboot) | Service auto-starts; behavior unchanged |
| 6 (Port scan) | 8765/5555/5556 not publicly accessible |
| 7 (CSP/SSE) | No CSP errors; SSE heartbeat every ~25s |
| 8 (CSRF) | Token required on trade routes; omitted/wrong → 403 |
| 9 (Lockout) | 10/login rate limit; 429 after 10 failures |

---

## Notes & Assumptions

- **Mock engine only**: All position/trade data is synthetic (mock engine at 127.0.0.1:9876). Real MT5 integration is UNVERIFIED against this test suite.
- **TRADING_ENABLED=false**: Default safe default; live trading not enabled without explicit `.env` change + gateway restart.
- **Auth required**: All API endpoints except `GET /api/health` and `GET /api/404` require valid session cookie + (for state-changing routes) CSRF token.
- **No real trades**: Test 3 (`TRADING_ENABLED=true`) should only be done with demo/test MT5 accounts. Do not enable on production without sign-off.
- **CSRF is new**: The double-submit token replacement for `csurf` is freshly deployed; verify the flow works with your specific frontend framework.