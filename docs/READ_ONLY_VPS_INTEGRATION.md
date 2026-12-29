# Institutional EA authenticated VPS account-control integration

## Production hostname responsibilities

- `https://www.institutionalea.com` is the canonical public frontend.
- `https://api.institutionalea.com` is the central Vercel API. It authenticates browser requests, verifies Supabase identity, account ownership, and entitlement, and brokers allowlisted reads and operations.
- `https://mt5-api.institutionalea.com` is the Contabo VPS HTTPS entry point. It is not called directly by browser code and must never receive browser Supabase tokens.
- Supabase remains the authentication and database source of truth.

The browser sends its short-lived Supabase access token to the central API. The central API verifies that token with Supabase Auth, checks entitlement using the user's token, and reads the user's trading-account rows under RLS. It then sends the server-only `VPS_ENGINE_API_KEY` and verified account ID to the VPS gateway. The gateway replaces that key with the selected account's private Companion token when calling the loopback-only Companion service.

Never put `VPS_ENGINE_API_KEY`, `MT5_COMPANION_TOKEN`, a Supabase secret key, or a service-role key in a `VITE_*` variable or browser bundle.

## DNS and Vercel configuration

1. Keep `www.institutionalea.com` attached to the frontend Vercel project and configure it as canonical.
2. Attach `api.institutionalea.com` to the same Vercel project/deployment that contains `api/[...path].js`. Vercel routes `/api/*` to the serverless function; this hostname is not the VPS.
3. Point `mt5-api.institutionalea.com` to the Contabo VPS IPv4 address `213.199.46.25`.
4. Enable HTTPS/TLS for all three hostnames. Redirect the apex `institutionalea.com` to `https://www.institutionalea.com`.
5. In Supabase Auth URL Configuration, set the Site URL to `https://www.institutionalea.com` and allow the production callback URLs used by the application.

DNS and custom-domain assignments are external control-panel changes; they are not performed by a Git commit.

## Vercel environment variables

Public build-time variables:

- `VITE_PUBLIC_SITE_URL=https://www.institutionalea.com`
- `VITE_API_BASE=https://api.institutionalea.com`
- `VITE_SUPABASE_URL=https://<project-ref>.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY=<publishable key>` (or the existing supported anon-key variable)

Server-only variables:

- `SUPABASE_URL=https://<project-ref>.supabase.co`
- `SUPABASE_ANON_KEY=<publishable or legacy anon key>`
- `VPS_ENGINE_BASE_URL=https://mt5-api.institutionalea.com`
- `VPS_ENGINE_API_KEY=<same random 32+ character secret configured on the VPS>`
- `PUBLIC_APP_ORIGINS=https://institutionalea.com,https://www.institutionalea.com`
- `API_CANONICAL_HOST=api.institutionalea.com`

The API uses the signed-in user's token for Supabase Auth, RLS-scoped account reads, and entitlement RPC calls. Do not configure a Supabase service-role key for this integration.

## Browser and API security

The web adapter calls only `https://api.institutionalea.com/api/*`, sends the user's short-lived Supabase bearer token, and omits cookies. CORS permits only the configured frontend origins and GET, POST, and OPTIONS. The VPS key is never exposed to the browser.

The central API forwards a request only after verifying the user's identity, entitlement, and ownership of the selected active account. The VPS gateway independently verifies the server-to-server key and exact configured account ID. The Companion independently validates its own account token.

## API surface

GET routes provide account status, dashboard snapshots, metrics, positions, pending orders, logs, events, engine/MT5 status, candles, chart drawings, analytics, signals, trade history/replay/screenshots, alerts, audit, and supported mobile sync data. Chart routes continue to require the appropriate entitlement.

The central API exposes only these explicit POST operations:

- Engine: `/api/engine/start`, `stop`, `restart`, `pause`, `resume`, `emergency-stop`, `clear-emergency-stop`.
- MT5: `/api/mt5/connect`, `disconnect`, `sync`, `deploy-ea`.
- Trade management: `/api/trades/modify`, `close`, `close-all-bot`.
- Pending orders: `/api/orders/cancel`, `cancel-all`.
- Configuration: `/api/config/preview`, `apply`, `rollback`.
- Operations: `/api/operations/run`, `cancel`; error resolution and log clearing.
- Supported alerts, Telegram test, ATI, and mobile-sync operations.

Unknown paths and unsupported methods are rejected. POST bodies must be bounded JSON objects; browser-supplied terminal or filesystem paths are rejected. Emergency stop, clearing an emergency stop, closing all bot-owned positions, and cancel-all require explicit confirmation. The Companion remains the authoritative validator for each operation. Arbitrary HTTP paths are never proxied.

The EA deployment endpoint uses only protected per-account terminal/data paths; browser-supplied filesystem paths are rejected. Initial EA bootstrap still requires a reviewed source to be copied/compiled and attached to an MT5 chart once, because the bridge cannot authenticate until an EA instance is running. Subsequent deployments can use the authenticated endpoint.

The first web release requires exactly one active account unless the request explicitly supplies an `accountId` owned by the signed-in user. Multiple active accounts require explicit selection; there is no implicit first-account fallback.

## VPS gateway and account isolation

Use the engine repository's `deploy/systemd/institutional-ea-public-gateway.service`, `deploy/systemd/institutional-ea-companion@.service`, `deploy/nginx/mt5-api.institutionalea.com.conf.example`, and the engine account-control gateway runbook.

For multi-account routing, the protected `/etc/institutional-ea/public-gateway.env` contains a shared `VPS_ENGINE_API_KEY` and `IEA_ACCOUNT_ROUTES_JSON`. Each exact `trading_accounts.id` maps to its own loopback Companion host/port and unique `MT5_COMPANION_TOKEN`. Each Companion has a separate MT5 terminal, Wine prefix, account environment, and bridge identity. Never commit actual credentials.

The public router binds to `127.0.0.1:8766`; each Companion binds to its own loopback port (8765 for the first account, then unique ports such as 8775). Nginx is the only public HTTPS entry point. Keep ports 8765, 8766, 5555, and 5556 private.

The web adapter exposes `getTradingAccounts()`, `setActiveTradingAccount(accountId)`, and `getActiveTradingAccountId()`. It validates selection against the authenticated central API account list, stores selection only for the current browser session, clears it on sign-out/user change, and sends the selected ID only to the central API. The browser never receives the shared VPS key or any per-account Companion token.

## Live, prop-firm, and cent account authorization

The account environment file `/etc/institutional-ea/accounts/<account>.env` is protected and loaded by both the Companion and engine process. Its safe defaults are DEMO mode and `LIVE_TRADING_ENABLED=false`.

A live profile is not activated merely by connecting a broker account. The engine requires all of the following before live start:

- `LIVE_TRADING_ENABLED=true` in the protected per-account VPS environment and the account configuration.
- An explicit account profile (`LIVE`, `PROP`, `CENT`, or `RETAIL`) and compatible execution mode.
- Exact MT5 login and broker-server match with the protected account environment.
- Broker-confirmed trade mode compatible with the selected profile.
- For cent accounts, broker-verified cent denomination and an explicit denomination factor greater than 1.
- For prop accounts, a configured prop profile and verified firm-specific limits.
- A connected account-bound EA bridge that confirms the explicit ENABLE command.

The Companion sends DISABLE to the EA when the engine is stopped or emergency-stopped. The existing engine includes LIVE, PROP, and RETAIL risk profiles and cent-account denomination detection. A generic PROP profile is not a substitute for a firm's current rulebook: verify that firm's daily loss, overall drawdown, trailing/static drawdown, news, weekend, minimum-day, lot-size, instrument, and execution restrictions before enabling a funded or evaluation account.

Do not enable live execution on all accounts globally. Provision and authorize each account separately. Accounts that are not explicitly provisioned must remain DEMO or disabled.

## Verification

From the frontend repository:

```bash
npm test
npm run build
```

From the engine repository:

```bash
python3 -m pytest tests/test_public_readonly_gateway.py tests/test_companion_control_service.py tests/test_read_only_monitoring_startup.py
```

Acceptance checks:

- The frontend and central API hostnames serve the expected deployments.
- An unauthenticated central API request returns 401.
- OPTIONS from an approved frontend origin returns 204 and permits only GET/POST/OPTIONS.
- An unapproved origin is rejected without a permissive CORS header.
- An unauthenticated VPS gateway request returns 401.
- A wrong `X-IEA-Account-Id` is rejected.
- Unknown mutation paths, arbitrary filesystem paths, oversized bodies, and unconfirmed destructive requests are rejected.
- Authenticated owner operations reach only that owner's Companion.
- Companion and gateway listeners remain loopback-only; only 80/443 are exposed publicly.
- DEMO remains the default and live execution remains disabled during integration acceptance.
- Real, prop-firm, and cent execution is tested on dedicated non-funded test accounts before any funded account is authorized.

A GitHub merge does not provision a trading-account row, account environment, Companion instance, MT5 login, compiled EA, or live broker authorization. Those are separate deployment and verification steps.
