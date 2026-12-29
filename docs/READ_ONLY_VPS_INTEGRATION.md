# Institutional EA central API and read-only VPS integration

## Production hostname responsibilities

- `https://www.institutionalea.com` is the canonical public frontend for visitors and signed-in users.
- `https://api.institutionalea.com` is the central Vercel API origin. It authenticates browser requests, verifies Supabase identity, account ownership and entitlement, and brokers approved read-only requests.
- `https://mt5-api.institutionalea.com` is the dedicated Contabo VPS read-only gateway. It is not a browser-facing API and must never receive browser Supabase tokens.
- Supabase remains the authentication and database source of truth.

The browser obtains its short-lived Supabase access token from the Supabase client and sends it over HTTPS to `api.institutionalea.com`. The central API verifies that token with Supabase Auth, checks entitlement with the user's token, and reads the user's trading-account rows under RLS. It then sends a separate server-only `VPS_ENGINE_API_KEY` plus the verified account ID to `mt5-api.institutionalea.com`. The VPS gateway replaces that key with the private Companion token when calling the loopback-only Companion service.

Never put `VPS_ENGINE_API_KEY`, `MT5_COMPANION_TOKEN`, a Supabase secret key, or a service-role key in a `VITE_*` variable or browser bundle.

## DNS and Vercel configuration

1. Keep `www.institutionalea.com` attached to the frontend Vercel project and configure it as the canonical public domain.
2. Attach `api.institutionalea.com` to the same Vercel project/deployment that contains `api/[...path].js`. Vercel must route `/api/*` requests on this hostname to the serverless function. The API hostname is not the VPS.
3. Point `mt5-api.institutionalea.com` to the Contabo VPS IPv4 address `213.199.46.25`. Do not point `api.institutionalea.com` to the VPS.
4. Enable HTTPS/TLS for all three hostnames. Redirect the apex `institutionalea.com` to `https://www.institutionalea.com` in the Vercel domain settings.
5. In Supabase Auth URL Configuration, set the Site URL to `https://www.institutionalea.com` and allow the production auth callback URLs under that hostname (including `https://www.institutionalea.com/auth/callback` and the password-reset route used by the application).

DNS and custom-domain assignments are external control-panel changes; they are not performed by a Git commit.

## Vercel environment variables

Configure the following in the frontend Vercel project. Apply public build variables to Production (and Preview only where intentionally configured).

### Public build-time variables

- `VITE_PUBLIC_SITE_URL=https://www.institutionalea.com`
- `VITE_API_BASE=https://api.institutionalea.com`
- `VITE_SUPABASE_URL=https://<project-ref>.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY=<publishable key>` (or the existing supported anon-key variable)

### Server-only variables

- `SUPABASE_URL=https://<project-ref>.supabase.co`
- `SUPABASE_ANON_KEY=<publishable or legacy anon key>`
- `VPS_ENGINE_BASE_URL=https://mt5-api.institutionalea.com`
- `VPS_ENGINE_API_KEY=<same random 32+ character secret configured on the VPS>`
- `PUBLIC_APP_ORIGINS=https://institutionalea.com,https://www.institutionalea.com`
- `API_CANONICAL_HOST=api.institutionalea.com`

The API function uses the signed-in user's access token for Supabase Auth, RLS-scoped trading-account reads, and entitlement RPC calls. Do not configure a Supabase service-role key for this integration.

## Browser/API security

The web adapter calls only `https://api.institutionalea.com/api/*`, uses HTTPS, sends the user's short-lived Supabase bearer token, and omits cookies. The central API enables CORS only for the configured public frontend origin and only permits GET plus preflight OPTIONS. It does not expose the VPS key to the browser. All application data endpoints remain read-only; non-GET methods return HTTP 405.

The central API forwards to the VPS only after verifying the user's identity, entitlement and ownership of the selected active account. The VPS gateway independently verifies the server-to-server key and exact configured account ID.

## Read-only API surface

- GET `/api/accounts`
- GET `/api/dashboard-snapshot`
- GET `/api/status`
- GET `/api/metrics`
- GET `/api/positions`
- GET `/api/pending-orders`
- GET `/api/logs?limit=50`
- GET `/api/events` (optional server-sent event proxy)
- GET `/api/engine/health`
- GET `/api/engine/status`
- GET `/api/engine/mt5/status`
- GET `/api/mt5/snapshot`
- GET `/api/health`
- GET `/api/health/selfcheck`
- GET `/api/sync/health`
- GET `/api/market/candles` (chart entitlement required)
- GET `/api/chart/drawings` (chart entitlement required)
- GET `/api/analytics/equity` (chart entitlement required)
- GET `/api/signals` (chart entitlement required)
- GET `/api/trades/history`
- GET `/api/trades/replay` (chart entitlement required)
- GET `/api/trades/screenshots` (chart entitlement required)
- GET `/api/mobile-sync/cloud-bundle` (chart entitlement required)
- GET `/api/alerts`
- GET `/api/audit`
- GET `/api/accounts/:accountId/snapshot` and the supported account-scoped read endpoints.

All non-GET methods return HTTP 405. Unknown paths return 404. Account IDs are checked against the authenticated user's RLS-scoped account list. The first web release requires exactly one active account unless the request explicitly supplies an accountId owned by the current user.

## VPS gateway deployment

Use the engine repository's `deploy/systemd/institutional-ea-public-gateway.service` for multi-account production routing, `deploy/systemd/institutional-ea-public-gateway@.service` only for legacy single-account mode, `deploy/nginx/mt5-api.institutionalea.com.conf.example`, and `docs/READ_ONLY_VPS_GATEWAY.md`.

For multi-account routing, the protected `/etc/institutional-ea/public-gateway.env` contains a shared `VPS_ENGINE_API_KEY` and an `IEA_ACCOUNT_ROUTES_JSON` map. Each exact `trading_accounts.id` maps to its own loopback Companion host/port and unique `MT5_COMPANION_TOKEN`. The Vercel `VPS_ENGINE_API_KEY` must exactly match the shared VPS value. Each Companion remains independently configured for its own MT5 terminal, Wine prefix and bridge ports. Never commit actual credentials.

The public router binds to `127.0.0.1:8766`; each Companion remains on its own loopback port (8765 for the first account, then unique ports such as 8775). Nginx on the VPS serves only `mt5-api.institutionalea.com` and proxies to the router. Never expose Companion, gateway or bridge ports publicly. Enable HTTPS/TLS for the VPS hostname before setting the Vercel upstream URL.

The web adapter exposes `getTradingAccounts()`, `setActiveTradingAccount(accountId)`, and `getActiveTradingAccountId()`. It validates selection against the authenticated central API account list, stores the selection only for the current browser session, clears it on sign-out/user change, and sends the selected ID only to the central API as `accountId`. The browser never receives the shared VPS key or any per-account Companion token. Multiple active accounts require an explicit selection; no implicit first-account fallback is permitted.

## Verification

From the frontend repository:

    npm test
    npm run build

From the engine repository:

    python3 tests/test_public_readonly_gateway.py

Acceptance checks:

- `https://www.institutionalea.com` serves the frontend.
- `https://api.institutionalea.com/api/status` without a bearer token returns 401 (or the function's documented authentication error), not a Vercel SPA page.
- An OPTIONS preflight from `https://www.institutionalea.com` returns 204 with the exact allowed origin and Authorization header permission.
- An unapproved Origin is rejected and receives no permissive CORS header.
- `https://mt5-api.institutionalea.com/api/status` without the VPS key returns 401.
- A wrong `X-IEA-Account-Id` is rejected.
- Every mutation method returns HTTP 405.
- Companion and gateway listeners remain loopback-only; only 80/443 are exposed publicly.
- An authenticated owner can read only their own account data; another user cannot.
- No EA/order execution is enabled during integration acceptance.

This integration does not create a trading_accounts row, provision a Companion instance, launch MT5, attach an EA, or start the strategy execution engine. Keep trading disabled until the separate EA safety defects are corrected and the demo acceptance suite passes.
