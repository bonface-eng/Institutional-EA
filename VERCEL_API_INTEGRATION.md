# Central API Integration — Institutional EA

This document describes the current production architecture. The current implementation is the authenticated Vercel function in `api/[...path].js`; older examples in this repository that describe cookie-only authentication, service-role account lookups, direct browser-to-VPS access, or a gateway on `api.institutionalea.com` are superseded.

## Production hostnames

| Hostname | Responsibility | Hosting |
|---|---|---|
| `https://www.institutionalea.com` | Public frontend for visitors and signed-in users | Vercel static frontend |
| `https://api.institutionalea.com` | Central API, Supabase identity/entitlement/account checks, secure proxy | Vercel serverless function |
| `https://mt5-api.institutionalea.com` | VPS-only authenticated account-control gateway | Contabo VPS `213.199.46.25` |

Supabase remains the identity and database source of truth.

## Request flow

1. The user signs in through the Supabase browser client on `www.institutionalea.com`.
2. The browser sends its short-lived Supabase access token to `https://api.institutionalea.com/api/*`. It does not send cookies or any VPS secret.
3. The central API verifies the token using Supabase Auth.
4. The central API checks the user's entitlement through `get_iea_access` and reads trading-account rows using that same user's token, preserving RLS.
5. The central API sends a server-only `VPS_ENGINE_API_KEY` and the verified account ID to `https://mt5-api.institutionalea.com`.
6. The VPS gateway validates both values and calls the account's Companion service on loopback using the private Companion token.
7. The browser receives sanitized account data and can invoke allowlisted operational controls through the central API.

The browser must never call the MT5 gateway directly. The browser must never receive `VPS_ENGINE_API_KEY`, `MT5_COMPANION_TOKEN`, Supabase secret keys, or service-role credentials.

## Vercel configuration

Attach both `www.institutionalea.com` and `api.institutionalea.com` to the same Vercel project/deployment containing the static frontend and `api/[...path].js`. The API hostname must route `/api/*` to that function. Do not point `api.institutionalea.com` at the Contabo VPS.

Set the following variables in Vercel:

### Public build variables

- `VITE_PUBLIC_SITE_URL=https://www.institutionalea.com`
- `VITE_API_BASE=https://api.institutionalea.com`
- `VITE_SUPABASE_URL=https://<project-ref>.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY=<publishable key>` (or the supported legacy anon-key variable)

### Server-only variables

- `SUPABASE_URL=https://<project-ref>.supabase.co`
- `SUPABASE_ANON_KEY=<publishable or legacy anon key>`
- `VPS_ENGINE_BASE_URL=https://mt5-api.institutionalea.com`
- `VPS_ENGINE_API_KEY=<random 32+ character secret shared with the VPS gateway>`
- `PUBLIC_APP_ORIGINS=https://institutionalea.com,https://www.institutionalea.com`
- `API_CANONICAL_HOST=api.institutionalea.com`

Never prefix a server secret with `VITE_`. A Supabase publishable/anon key is intended for the browser and is safe only with correct Supabase RLS. Do not configure or use a service-role key for this integration.

## CORS and request security

The central API accepts browser origins listed in `PUBLIC_APP_ORIGINS`; production should contain only `https://www.institutionalea.com`. It permits GET, POST, and OPTIONS preflight, allows the Authorization and Content-Type headers, and rejects unapproved origins. The API host guard requires `API_CANONICAL_HOST` when configured. The browser uses `credentials: "omit"` and sends its bearer token explicitly.

GET routes expose allowlisted account data. Explicit POST routes expose account-scoped engine, MT5, trade-management, configuration, and operational controls. Unknown paths and unsupported methods return 404/405. POST bodies are bounded JSON and pass through both the VPS gateway and Companion validators. Entitlement and account ownership checks occur before any VPS request. The account ID is matched against the signed-in user's active RLS-visible accounts.

## DNS and TLS

- `www.institutionalea.com`: Vercel frontend.
- `api.institutionalea.com`: Vercel project custom domain (not VPS).
- `mt5-api.institutionalea.com`: A record to `213.199.46.25`, served by VPS Nginx and TLS.
- Redirect apex `institutionalea.com` to `https://www.institutionalea.com` using Vercel domain settings.
- Configure Supabase Auth Site URL as `https://www.institutionalea.com` and allow the production callback URLs used by the app under that hostname.

DNS, Vercel domain assignment, TLS issuance, and Supabase dashboard settings are control-panel operations and are not performed by source-code changes.

## Verification

Frontend repository:

    npm test
    npm run build

Production checks:

1. Open `https://www.institutionalea.com`; public pages and sign-in should load.
2. `https://api.institutionalea.com/api/status` without a bearer token should return JSON 401 (not the frontend HTML).
3. An OPTIONS preflight from `https://www.institutionalea.com` should return 204 with that exact CORS origin and Authorization permission.
4. An unapproved Origin should be rejected without an allow-origin header.
5. `https://mt5-api.institutionalea.com/api/status` without the VPS key should return 401.
6. A valid owner can read only their own active account data; a different user cannot.
7. VPS gateway and Companion remain bound to loopback, and ports 8765/8766 are not public.
8. Only explicitly allowlisted POST operations are accepted; PUT, PATCH, DELETE, arbitrary paths, and unconfirmed destructive requests are rejected. Keep live authorization false during integration acceptance.


## Production Content Security Policy (CSP)

The frontend's enforced CSP is owned by the single catch-all response-header rule in `vercel.json`. Keep exactly one `Content-Security-Policy` response header for the frontend document and assets. Its `connect-src` must allow the browser-facing central API `https://api.institutionalea.com` and the required Supabase HTTPS/WebSocket origins. The browser must not connect directly to `mt5-api.institutionalea.com`, the VPS loopback ports, or localhost in production.

Do not add a second CSP in a Vercel Dashboard header override, deployment middleware, CDN/proxy layer, or HTML meta tag. Multiple enforced CSP headers are cumulative: a permissive policy cannot override a restrictive one. Remove any stale Vercel project-level CSP overrides (including placeholder `yourdomain.com` origins) so the response contains only the repository policy. The repository cannot delete settings stored in the Vercel project dashboard; verify the deployed document response headers after redeployment.

The regression test `tests/production-csp.test.mjs` checks the repository policy for a single enforced header, the exact central API origin, required Supabase origins, and the absence of development/VPS origins.
