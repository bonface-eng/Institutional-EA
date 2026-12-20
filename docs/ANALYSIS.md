# PHASE 0 - ANALYSIS

## Electron API Methods (from preload.cjs)

| Method | IPC Channel | Args | Return Shape | Category |
|---|---|---|---|---|
| `platform` | — | — | `string` (e.g. "win32") | System |
| `getBotState` | `get-bot-state` | — | `{ status: "STOPPED"\|"STARTING"\|"RUNNING"\|"PAUSED"\|"ERROR", ... }` | Engine |
| `startBot` | `start-bot` | — | `{ success, message }` | Engine |
| `stopBot` | `stop-bot` | — | `{ success, message }` | Engine |
| `pauseTrading` | `pause-trading` | — | `{ success, message }` | Engine |
| `resumeTrading` | `resume-trading` | — | `{ success, message }` | Engine |
| `restartServices` | `restart-services` | — | `{ success, message }` | Engine |
| `closeAllPositions` | `close-all-positions` | `confirm: boolean` | `{ success, closed_count, failed_count, message }` | Engine/OS |
| `getServices` | `get-services` | — | `{ engine, bridge, institutional_ea, telegram, health, logs }` states | Engine |
| `getAccountMetrics` | `get-account-metrics` | — | `{ accountNumber, broker, balance, equity, profit, dailyPnl, margin, freeMargin, marginLevel, currency, leverage, tradeMode, profile, positionsCount }` | Engine |
| `getPositions` | `get-positions` | — | `position[]` (see below) | Engine |
| `getLogs` | `get-logs` | `limit: number` | `logItem[]` | Engine/OS |
| `saveLogExport` | `save-log-export` | `filename: string, content: string` | `{ saved: boolean, canceled: boolean, error?: string }` | Engine/OS |
| `clearLogs` | `clear-logs` | — | `void` | Engine/OS |
| `scanMT5Terminals` | `scan-mt5-terminals` | — | `device[]` (MT5 terminal info) | Engine/OS |
| `launchMT5` | `launch-mt5` | `executablePath: string` | `{ success, message }` | Engine/OS |
| `deployEA` | `deploy-ea` | `targetExpertsDir: string` | `{ success, message }` | Engine/OS |
| `modifyPosition` | `modify-position` | `ticket: number, sl: number, tp: number` | `{ success, message }` | Engine/OS |
| `closePosition` | `close-position` | `ticket: number, volume: number` | `{ success, ticket, message }` | Engine/OS |
| `setBreakEven` | `set-breakeven` | `ticket: number` | `{ success, message }` | Engine/OS |
| `setTrailingStop` | `set-trailing-stop` | `ticket: number, points: number` | `{ success, message }` | Engine/OS |
| `getPendingOrders` | `get-pending-orders` | — | `order[]` | Engine |
| `placePendingOrder` | `place-pending-order` | `order: {symbol, type, volume, price, sl, tp, ...}` | `{ success, ticket, message }` | Engine/OS |
| `modifyPendingOrder` | `modify-pending-order` | `ticket: number, price: number, sl: number, tp: number` | `{ success, message }` | Engine/OS |
| `cancelPendingOrder` | `cancel-pending-order` | `ticket: number` | `{ success, message }` | Engine/OS |
| `cancelAllPendingOrders` | `cancel-all-pending-orders` | — | `{ success, cancelled_count, message }` | Engine/OS |
| `emergencyKillSwitch` | `emergency-kill-switch` | `closeAll: boolean` | `{ success, message }` | Engine/OS |
| `getPairingStatus` | `get-pairing-status` | — | `{ configured, authenticated, user, profile, subscription, entitlement, connectivity }` | Cloud |
| `submitPairingCode` | `submit-pairing-code` | `code: string, instanceName: string` | `{ success, message }` | Cloud |
| `disconnectPairing` | `disconnect-pairing` | — | `{ success, message }` | Cloud |
| `getTelegramStatus` | `get-telegram-status` | — | `{ isPaired, botTokenMasked, chatIdMasked, botUsername, enabled }` | Cloud |
| `startTelegramPairing` | `start-telegram-pairing` | `botToken: string` | `{ success, chatId, botUsername, message }` | Cloud |
| `disconnectTelegram` | `disconnect-telegram` | — | `{ success, message }` | Cloud |
| `testTelegramMessage` | `test-telegram-message` | — | `{ success, message }` | Cloud |
| `completeOnboarding` | `complete-onboarding` | — | `{ success, message }` | Cloud/Onboarding |
| `runDiagnostics` | `run-diagnostics` | — | `diagnosticResult[]` | Engine |
| `getConfig` | `get-config` | — | `configuration object` | Engine |
| `saveConfig` | `save-config` | `cfg: object` | `{ success, message }` | Engine |
| `controlRequest` | `control-request` | `method: string, apiPath: string, body: object` | `any` | Gateway |
| `getControlConnectionInfo` | `get-control-connection-info` | — | `{ baseUrl: string, token: string \| null }` | Gateway |
| `getControlServiceStatus` | `get-control-service-status` | — | `{ status: "ONLINE"\|"OFFLINE"\|"STARTING", lastError?: string }` | Gateway |
| `reconnectControlService` | `reconnect-control-service` | — | `{ status: string, lastError?: string }` | Gateway |
| `onControlServiceStatus` | `control-service-status` | `callback: (status) => void` | `void` | Gateway |
| `onLogReceived` | `log-received` | `callback: (log) => void` | `void` | Engine |
| `onStateChanged` | `state-changed` | `callback: (state) => void` | `void` | Engine |
| `onMetricsChanged` | `metrics-changed` | `callback: (metrics) => void` | `void` | Engine |
| `onPositionsChanged` | `positions-changed` | `callback: (positions) => void` | `void` | Engine |
| `onPendingOrdersChanged` | `pending-orders-changed` | `callback: (orders) => void` | `void` | Engine |
| `onPairingStatusChanged` | `pairing-status-changed` | `callback: (status) => void` | `void` | Cloud |
| `notifyAppReady` | `notify-app-ready` | — | `void` | Engine |
| `reportRendererError` | `report-renderer-error` | `payload: object` | `void` | System |
| `fallbackReload` | `fallback-reload` | — | `void` | System |
| `fallbackResetSettings` | `fallback-reset-settings` | — | `void` | System |
| `fallbackOpenLogs` | `fallback-open-logs` | — | `void` | System |
| `cloudGetState` | `cloud-get-state` | — | `{ configured, authenticated, user, profile, subscription, entitlement, connectivity, ... }` | Cloud |
| `cloudSignInBrowser` | `cloud-sign-in-browser` | — | `{ ok, loginUrl }` | Cloud |
| `cloudSignInPassword` | `cloud-sign-in-password` | `email, password` | `{ session, ... }` | Cloud |
| `cloudSignUp` | `cloud-sign-up` | `fullName, email, password` | `{ ok, needsEmailVerification, state }` | Cloud |
| `cloudSignOut` | `cloud-sign-out` | — | `{ ok, state, remoteRevoked, warning }` | Cloud |
| `cloudRecoverPassword` | `cloud-recover-password` | `email` | `{ ok: boolean }` | Cloud |
| `cloudResendVerification` | `cloud-resend-verification` | `email` | `{ ok: boolean }` | Cloud |
| `cloudRefresh` | `cloud-refresh` | — | `state` | Cloud |
| `cloudGetPayments` | `cloud-get-payments` | — | `payment[]` | Cloud |
| `cloudSubmitPayment` | `cloud-submit-payment` | `payload: object` | `created payment` | Cloud |
| `cloudGetDevices` | `cloud-get-devices` | — | `device[]` | Cloud |
| `cloudRevokeDevice` | `cloud-revoke-device` | `deviceId: string` | `revoked device` | Cloud |
| `cloudOpenExternalPortal` | `cloud-open-external-portal` | `routePath: string` | `{ ok, url }` | Cloud |
| `cloudMobilePairing` | `cloud-mobile-pairing` | `action, payload` | `supabase fetch result` | Cloud |
| `cloudMobilePushSnapshot` | `cloud-mobile-push-snapshot` | `snapshot` | `supabase fetch result` | Cloud |
| `minimizeWindow` | `minimize-window` | — | `void` | System |
| `maximizeWindow` | `maximize-window` | — | `void` | System |
| `closeWindow` | `close-window` | — | `void` | System |

---

## Hardcoded `127.0.0.1:8765` Usage in the Bundle

The minified production bundle (`public/assets/index-ZucdWRb2.js`) contains the following references to the local engine endpoint:

| Pattern | Location & Context | Description |
|---|---|---|
| `http://127.0.0.1:8765` (default) | Sidebar status bar: `le ? \`${le.host}:${le.port}\` : "127.0.0.1:8765"` | Displayed when no cloud entitlement; shows local Wi-Fi gateway URL |
| `new EventSource(Vc)` | Dashboard chart data stream: `W=new EventSource(Vc)` where `Vc = ${Zt}/api/events?token=${encodeURIComponent(Nn)}` or `${Zt}/api/events` | SSE stream for live positions/trades metrics. `Zt` comes from `window.electronAPI.getControlConnectionInfo().then(k=>N(k.baseUrl||"http://127.0.0.1:8765"))` |
| `fetch(` | Various `fetch()` calls in the bundle connect to `http://127.0.0.1:8765` for control API (e.g. `Fe.getStatus()`, `Fe.getAnalyticsEquity()`, `Fe.getLogs()`, `Fe.getAudit()`, `Fe.getTradeReplay()`, `Fe.pauseEntries()`, `Fe.stopEngine()`, `Fe.closeAllBotPositions()`) | HTTP calls to the engine gateway for status, equity, logs, audit, trade replay, and control commands |
| `window.electronAPI.getControlConnectionInfo()` | Multiple places: reads the stored base URL from the Electron main process; defaults to `"http://127.0.0.1:8765"` if no cloud configuration | Retrieves the gateway base URL and auth token that the UI uses for all SSE and HTTP calls |
| `kt.getControlConnectionInfo()` / `Fe.getControlConnectionInfo()` | React hooks calling `window.electronAPI.getControlConnectionInfo()` | Same as above — used to populate the UI sidebar and rebuild the EventSource URL |

**SSE Stream Details:**
- URL pattern: `{baseUrl}/api/events?token={jwt}` (or without token if no auth)
- Events received: `snapshot` (account/positions snapshot), `mt5_sync`, `engine_state`, `log`
- Heartbeat/reconnect is handled client-side via `onerror`/`onopen` on the EventSource
- Falls back to polling mode if SSE fails (`a("LIVE_SSE")` → `"POLLING"`)

---

## Unsafe Handlers to Expose Remotely (Web Gateway Recommendations)

| Handler | Why Unsafe | Recommendation |
|---|---|---|
| `launch-mt5` | Launches local MT5 terminal executable; can be used to start unauthorized MT5 instance | **Replace** with gateway endpoint that validates user + TRADING_ENABLED flag; or disable in web mode |
| `deploy-ea` | Deploys EA binary to MQL5 Experts directory; can execute arbitrary code on the system | **Disable** in web mode, or expose only behind admin role with explicit confirmation |
| `scan-mt5-terminals` | Scans for MT5 terminals on the local network; reveals local network topology | **Disable** in web mode |
| `save-log-export` | Exports arbitrary log content; may contain sensitive account data, passwords, tokens | **Replace** with gateway endpoint that sanitizes logs and requires trader role |
| `clear-logs` | Clears the application log file; destructive action | **Require** explicit confirm flag + trader role + TRADING_ENABLED=true |
| `close-all-positions` | Closes ALL open positions in MT5; irreversible, large P&L impact | **Require** `confirm: true` body flag + trader role + TRADING_ENABLED=true. Always reject in web mode unless explicitly enabled. |
| `emergency-kill-switch` | Emergency kill — immediate stop of all trading; can close positions | **Always allow** for authenticated users (viewer role sufficient), but require confirmation flag for close-all subset |
| `place-pending-order` | Places new pending orders in MT5; can open new trades with margin requirements | **Require** trader role + TRADING_ENABLED=true + input validation (zod schema) |
| `modify-position` / `set-breakeven` / `set-trailing-stop` | Modifies existing positions SL/TP; can change risk exposure | **Require** trader role + TRADING_ENABLED=true + validation |
| `cancel-pending-order` / `cancel-all-pending-orders` | Cancels pending orders; can remove active orders | **Require** trader role + TRADING_ENABLED=true |
| `start-bot` / `stop-bot` / `pause-trading` / `resume-trading` | Controls the bot engine state | **Require** trader role + TRADING_ENABLED=true (for start/stop), but **always allow** for authenticated users (pause/resume should work even in demo mode) |
| `get-config` | Returns full configuration including potentially sensitive settings | **Require** viewer role; redact sensitive fields |
| `save-config` | Saves configuration; could overwrite critical settings | **Require** trader role |
| `cloud-sign-in-password` | Password-based sign-in; if exposed remotely creates auth attack surface | **Keep behind cloud auth only** — do not expose via gateway; use existing Supabase auth |
| `cloud-sign-up`, `cloud-recover-password`, `cloud-resend-verification` | Cloud account management — keep as-is, not gateway-proxied |
| `launchMT5`, `scanMT5Terminals`, `saveLogExport`, `clearLogs` | OS-level actions | **Do NOT expose** via web gateway; these are desktop-only actions |

---

## Recommended Gateway Design Trade-offs

### Architecture Overview
```
Browser (Vercel) → HTTPS → VPS Gateway (Node/TypeScript) → 127.0.0.1:8765 (Engine)
                                    ↘️ SSE /api/events stream
```

### Key Design Decisions

1. **Allowlist-Only Proxy** (strict, safe)
   - Gateway only proxies explicitly allowlisted paths (e.g. `/api/events`, `/api/status`, `/api/equity`, `/api/logs`, `/api/trades/*`)
   - Any unlisted path returns `404` — no generic proxy
   - **Trade-off**: Requires maintaining a path list, but prevents accidental exposure

2. **Authentication**: Argon2-bcrypt password + TOTP 2FA
   - Password stored as argon2 hash in `.env` (never committed)
   - TOTP generated by authenticator app (QR code on first login)
   - Short-lived session cookie (`httpOnly`, `Secure`, `SameSite=Strict`)
   - CSRF tokens on state-changing requests
   - **Trade-off**: Adds login step for users, but essential for security

3. **Authorization**: Two roles
   - `viewer`: Read-only — can get status, metrics, positions, logs, SSE stream
   - `trader`: Can send command-affecting requests (start, stop, close, modify, order placement)
   - Trade-affecting commands need **both** trader role **AND** `TRADING_ENABLED=true` env flag
   - `emergency-kill-switch` and `stop/pause` always work for authenticated users (even in demo mode)

4. **Origin CORS**: Allowlist only `https://[YOUR_DOMAIN]`
   - No wildcards. Requests with missing/other Origin on state-changing routes get `403`
   - SSE connections must include credentials/token in query params

5. **Destructive Actions**: Require `confirm` flag
   - `close-all`, `kill-switch` (with close-all subset) require body `{"confirm": true}`
   - Prevents CSRF or accidental triggering

6. **Input Validation**: zod schemas on every route
   - Request body/query validated against strict schemas
   - Rate limiting on auth endpoints (10/min, lockout after 5 failed)
   - Max request size (100kb)

7. **SSE Proxy**: Forward events with heartbeat
   - Proxy forwards SSE events from engine to browser
   - Heartbeat every 25s; client must reconnect on disconnect
   - Clean reconnect behavior with token retention

8. **Engine-Unreachable**: Return `503` with clear body, never hang
   - Gateway has timeout (e.g. 5s) for engine calls
   - If engine down, return `503` and UI falls back to last-known state or poll mode

9. **Bind to 127.0.0.1 only**: Gateway listens on `127.0.0.1:PORT`
   - Public exposure via reverse proxy (Cloudflare Tunnel or Caddy with TLS)
   - Never expose gateway port directly to internet

10. **Config via Environment Variables**
    - `GATEWAY_PASSWORD` (argon2 hash)
    - `GATEWAY_TOTP_SECRET`
    - `GATEWAY_ROLES` (comma-separated list of emails/IDs for trader role)
    - `TRADING_ENABLED` (default: `false`)
    - `GATEWAY_ORIGIN_ALLOWLIST` (comma-separated)
    - `.env.example` included in repo (no real secrets)

### Files to Create in `vps-gateway/`
- `src/index.ts` — Express (or Fastify) server
- `src/routes.ts` — All proxy + SSE routes
- `src/middleware.ts` — Auth, CSRF, validation, CORS, rate limit, helmet
- `src/schemas.ts` — zod schemas for all routes
- `src/auth.ts` — Password/2FA verification
- `tsconfig.json`
- `.env.example`
- `README.md` for the gateway

### What NOT to do (per hard rules)
- ❌ No generic `/proxy*` endpoint that forwards anything
- ❌ No secrets, config/, data/, logs, or .exe files committed
- ❌ No real trades from tests — use mock engine
- ❌ No bypassing/removing license or cloud sign-in
- ❌ No editing minified bundle in `public/assets` unless absolutely necessary
- ❌ No `git push --force` or history rewriting