# Institutional EA — Production Engine Connection Audit

**Audit date:** 2026-12-20  
**Audited branch:** `main`  
**Target website:** `https://www.institutionalea.com/`  
**Supabase project:** Institutional EA (`itnxilvehaeokxvauujk`, eu-west-1)  
**Scope:** repository source/tree, web adapter, VPS gateway, desktop reference, Supabase schema/migrations/functions/advisors, and the two supplied screenshots.

## Executive finding

The checked-in repository is not a complete trading-engine implementation. It contains a static/minified web UI, a web-to-gateway adapter, an incomplete VPS gateway with mock handlers, and a desktop-reference Electron application. The actual Python/MT5 engine, MQL5 EA source, runtime configuration, and the deployment-side engine service are not present in this repository tree. Therefore a complete live-trading repair cannot safely be implemented from this repository alone.

The supplied desktop screenshot shows MT5 connected and the bot marked Running, but its title/status also reads **DEMO** and **LIVE_TRADING_ENABLED=false**. It demonstrates a connected chart/account UI, not proof that live order execution is enabled. The website screenshot shows Cached DEMO, Svc Offline, MT5 OFF, and a disconnected chart.

## Confirmed code-level blockers

1. **Web adapter disabled by default.** `public/runtime-config.js` leaves `window.__IEA_CONFIG__.apiBase` undefined. `public/electron-api-web.js` then deliberately does not install `window.electronAPI`, leaving the UI in its built-in mock/cached mode.
2. **Login points at the visitor's localhost.** `public/index.html` submits to `http://127.0.0.1:8765/api/login`. In a hosted browser this is the end user's own machine, not the trading VPS. The gateway source exposes `POST /login`, not `POST /api/login`.
3. **Gateway allowlist rejects its own paths.** `vps-gateway/src/index.ts` stores `/api/...` values in `ALLOWED_PATHS`, but strips the leading slash before checking membership. This causes valid API paths to miss the allowlist.
4. **Gateway and upstream engine share the same host/port configuration.** The gateway defaults to `127.0.0.1:8765` and its proxy/SSE code also forwards to `127.0.0.1:8765`. This creates a port collision/self-proxy design unless a separate engine host/port is introduced.
5. **Gateway auth is not a working user session.** The TypeScript gateway sets a static cookie but does not show a session/JWT verification middleware that populates `req.user`; handlers require `req.user`. Login derives the role from `req.ip` rather than a verified Supabase user identity/email. This is both a functionality and authorization defect.
6. **Trading endpoints are mock implementations.** The TypeScript gateway initializes hard-coded mock status/metrics, returns empty positions/orders, and returns a success-shaped response for an order without forwarding it to the engine. The legacy JavaScript gateway has similar mock behavior.
7. **SSE is not connected to a distinct engine service.** The gateway's event handler connects back to its own configured host/port and comments describe the real engine integration as future work.
8. **Web API adapter does not establish a verified live session.** It relies on cross-origin cookies and gateway calls but no reliable auth/session bootstrap is wired to the existing Supabase identity.
9. **Source-of-truth UI is missing.** The production dashboard JavaScript is a 797 KB minified bundle; original frontend source/components/build configuration are not in the repository tree. Editing the minified bundle directly would be brittle and is not an acceptable responsive-layout repair strategy.
10. **Engine assets/source are absent.** The desktop reference points to `config/` and `mql5/Experts/PythonBridgeEA.mq5`, but neither the engine source nor those directories are present in the repository tree.

## Supabase findings

The connected Supabase project is ACTIVE_HEALTHY and has migrations through `20261202000008`. It already contains relevant data structures, including:

- `trading_accounts`, `bot_instances`, `bot_configs`, `bot_commands`, `bot_events`
- `bridge_devices`, `bridge_pairing_sessions`
- `market_candles`, `raw_open_positions`, `raw_deals`, `raw_orders`
- `risk_rules`, `risk_limits_local_snapshot`
- `profiles`, `entitlements`, and device/mobile pairing tables

This is useful groundwork, but schema presence does not establish that the website or gateway currently writes/reads the required live data. The current gateway source does not implement a Supabase-backed broker/engine session, account selector, realtime event pipeline, or validated command queue.

Supabase security/performance advisors report warnings including authenticated execution of several SECURITY DEFINER functions, mutable function search paths, RLS init-plan inefficiencies, duplicate indexes, and multiple permissive policies. These need targeted review before expanding gateway access. Do not disable RLS or broadly grant access as a shortcut.

## Requested changes — safe implementation boundary

### Account compatibility
Implement an explicit account-capability adapter in the actual engine/bridge layer for:
- retail demo accounts;
- retail real accounts;
- cent/micro accounts;
- prop-firm accounts.

Normalize account currency, contract size, tick value/size, volume min/max/step, leverage, margin mode, symbol aliases/suffixes, and broker execution constraints from live MT5 symbol/account metadata. Do not infer account type from balance alone. A broker/prop-firm restriction or MT5 rejection must be surfaced accurately, not bypassed.

### Daily loss / risk controls
The requested daily-loss blocker cannot be responsibly removed by deleting a UI banner or bypassing a server-side check. First trace the actual engine's risk evaluation and distinguish:
- display-only daily loss indicator;
- strategy entry gate;
- broker/prop-firm mandatory drawdown rule;
- emergency/operational kill switch.

If the user wants the strategy-level daily-loss gate disabled, implement an explicit, auditable per-account configuration with default state preserved and clear visibility. Never override broker/prop-firm hard limits, margin checks, MT5 trade permissions, or emergency stop/close controls. The actual engine source is required to make this change correctly.

### Website-to-engine architecture
Use the Windows VPS/bridge as the only MT5 execution authority:

`Browser (institutionalea.com) → HTTPS/WSS → authenticated VPS gateway → localhost-only engine API → MT5 terminal/EA`

Use separate configuration values for gateway listen address/port and engine upstream address/port. The browser must never call its own `127.0.0.1`. The gateway should validate Supabase JWTs server-side, map verified `auth.uid()` to an authorized bridge/device/account, and enforce account ownership/entitlement on every read and command. Do not put MT5 passwords, Supabase service-role keys, or long-lived bridge secrets in browser code.

Recommended flow:
1. User signs in with Supabase Auth on the website.
2. User pairs an installed Windows bridge using a short-lived, single-use pairing code.
3. Bridge authenticates to the gateway using a revocable device credential stored securely on Windows.
4. Bridge opens an outbound TLS WebSocket/SSE channel; no inbound MT5 port is exposed to the public internet.
5. Gateway routes account-scoped commands to the selected bridge; bridge validates and executes through the real engine/MT5.
6. Bridge publishes account metrics, OHLC candles, positions, orders, trade history, bot state, logs and SMC overlays to the gateway; persist history/snapshots in Supabase and stream live updates to the browser.
7. UI shows explicit LIVE / DEMO / CENT / PROP labels and stale-data timestamps. Disconnected state must never display cached values as live.

## Required implementation and acceptance tests

- Separate `GATEWAY_PORT` from `ENGINE_HOST` / `ENGINE_PORT`; verify no self-proxy loop.
- Correct API route allowlist normalization and test every allowlisted path.
- Replace IP-derived roles and static cookie checks with verified Supabase JWT/session middleware.
- Fix login route and remove all browser-side localhost URLs.
- Remove all mock-success trading handlers from production builds. An unavailable engine must return an explicit 503/409, never success.
- Implement authenticated bridge pairing, device revocation, heartbeat, reconnect/backoff, and account ownership checks.
- Implement account-type normalization using MT5 metadata and broker constraints.
- Trace risk controls in the actual engine; keep mandatory hard limits and emergency controls.
- Restore source-controlled frontend components and build pipeline; do not patch minified JS.
- Implement responsive desktop/tablet/mobile layouts and chart lifecycle states.
- Add contract tests for status, account metrics, candles, positions, history, SMC overlays, start/pause/resume/stop, close-position, and emergency close.
- Use a mock engine for CI only; add an explicit test proving mock mode cannot place live orders.
- Test disconnect, expired JWT, revoked bridge, multiple accounts, stale candles, timezone handling, and reconnection.
- Run Supabase security/performance checks and verify RLS policies with user A/user B isolation tests.

## Deployment order

1. Obtain and audit the actual engine/bridge repository and current VPS service configuration.
2. Build/fix the bridge + gateway integration and test with a mock engine.
3. Run integration tests against an isolated MT5 demo terminal.
4. Deploy gateway behind TLS with outbound bridge connectivity and verified Supabase auth.
5. Deploy the website with a real gateway URL and verify account/candle freshness.
6. Validate demo, cent and prop-firm metadata and restrictions.
7. Only after independent acceptance, consider enabling live execution for explicitly authorized accounts. Do not automatically enable live trading as part of deployment.

## Missing inputs required to complete the implementation

- The GitHub repository containing the actual Python/Node trading engine, MQL5 EA, config and risk-management source.
- The actual VPS gateway/bridge deployment configuration (secrets must not be pasted into GitHub or chat).
- Confirmation of the intended production Supabase Auth identity mapping and which accounts/devices are authorized to trade.

**No production database rows, risk rules, account records, or live-trading settings were modified during this audit.**
