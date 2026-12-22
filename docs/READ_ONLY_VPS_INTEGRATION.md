# Institutional EA read-only VPS integration

## Architecture

The web dashboard uses same-origin Vercel Functions. The browser sends its current Supabase access token to the Vercel API; it never receives or sends the VPS gateway key.

1. Browser dashboard calls /api/* on the same origin.
2. Vercel verifies the access token by calling Supabase Auth /auth/v1/user.
3. Vercel calls the existing get_iea_access RPC with the user's token and requires active or trialing access.
4. Vercel reads active trading_accounts rows using the same user token, so the existing RLS policy applies. No service-role key is used.
5. Vercel sends the verified account ID and a server-only VPS_ENGINE_API_KEY to https://api.institutionalea.com.
6. The VPS read-only gateway checks that account ID, replaces the Vercel key with the private Companion token, and calls Companion on 127.0.0.1 only.
7. The browser receives sanitized read-only JSON. Web mode denies all mutation methods.

The web adapter polls the consolidated /api/dashboard-snapshot endpoint every five seconds and fans the response out to the dashboard's status, metrics, positions, pending-order, and log subscribers. The dashboard therefore does not depend on a long-lived serverless SSE request.

## Required Vercel environment variables

Configure these as server environment variables in Vercel (Production; Preview only if the Preview VPS is intentionally configured):

- SUPABASE_URL=https://<project-ref>.supabase.co
- SUPABASE_ANON_KEY=<publishable or legacy anon key>
- VPS_ENGINE_BASE_URL=https://api.institutionalea.com
- VPS_ENGINE_API_KEY=<random 32+ character server-only secret>

The function also accepts the existing VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY build variables as fallbacks. Do not add VPS_ENGINE_API_KEY or any VPS secret to a VITE_ variable.

Do not configure SUPABASE_SERVICE_ROLE_KEY for this integration. It is not required. Supabase authentication and account ownership are checked using the signed-in user's access token and existing RLS policies.

Remove any old VITE_GATEWAY_API_BASE or GATEWAY_API_BASE setting that points the browser directly at the VPS. The web adapter intentionally ignores external API base URLs and uses same-origin /api routes.

## Read-only API surface

- GET /api/accounts
- GET /api/dashboard-snapshot
- GET /api/status
- GET /api/metrics
- GET /api/positions
- GET /api/pending-orders
- GET /api/logs?limit=50
- GET /api/events (optional server-sent event proxy)
- GET /api/engine/health
- GET /api/engine/status
- GET /api/engine/mt5/status
- GET /api/mt5/snapshot
- GET /api/health
- GET /api/sync/health
- GET /api/market/candles (chart entitlement required)
- GET /api/chart/drawings (chart entitlement required)
- GET /api/analytics/equity (chart entitlement required)
- GET /api/signals (chart entitlement required)
- GET /api/trades/history
- GET /api/trades/replay (chart entitlement required)
- GET /api/trades/screenshots (chart entitlement required)
- GET /api/mobile-sync/status
- GET /api/mobile-sync/cloud-bundle (chart entitlement required)
- GET /api/alerts
- GET /api/audit
- GET /api/accounts/:accountId/snapshot
- GET /api/accounts/:accountId/metrics
- GET /api/accounts/:accountId/positions
- GET /api/accounts/:accountId/pending-orders
- GET /api/accounts/:accountId/trades
- GET /api/accounts/:accountId/history
- GET /api/accounts/:accountId/equity
- GET /api/accounts/:accountId/signals
- GET /api/accounts/:accountId/events

All non-GET methods return HTTP 405. Unknown paths return 404. Account IDs are always checked against the authenticated user's RLS-scoped account list. The first web release requires exactly one active account unless the request explicitly supplies an accountId owned by the current user. Multiple-account selection UI is not part of this first integration.

The get_iea_access RPC is the entitlement source of truth. Trialing and active plans can use the read-only account endpoints. Chart data, equity analytics, and signals additionally require chart_access=true, so Starter access cannot bypass its existing chart restriction.

## VPS gateway deployment

Use the engine repository's deploy/systemd/institutional-ea-public-gateway@.service, deploy/nginx/api.institutionalea.com.conf.example, and docs/READ_ONLY_VPS_GATEWAY.md.

The account environment file must contain IEA_ACCOUNT_ID, MT5_CONTROL_HOST=127.0.0.1, MT5_CONTROL_PORT, MT5_COMPANION_TOKEN, and VPS_ENGINE_API_KEY. The Companion and gateway use the same MT5_COMPANION_TOKEN. The Vercel VPS_ENGINE_API_KEY must exactly match the VPS value.

The gateway binds to 127.0.0.1:8766. Companion remains on 127.0.0.1:8765. Nginx proxies HTTPS traffic to the gateway; never expose ports 8765 or 8766 publicly. Complete DNS, Nginx validation, and TLS before setting VPS_ENGINE_BASE_URL to the HTTPS endpoint.

## Verification

From the frontend repository:

    npm test
    npm run build

From the engine repository:

    python3 tests/test_public_readonly_gateway.py

Before connecting a real account, verify that unauthenticated requests fail, a wrong account ID is rejected, all mutation methods return 405, and the gateway/Companion listeners are loopback-only.

This integration does not create trading accounts, provision a Companion instance, launch MT5, attach an EA, or start the trading engine. Keep trading disabled until the separate EA safety defects are corrected and the demo acceptance suite passes.
