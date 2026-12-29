# Institutional EA — Public Frontend and Central API

## Current production architecture (supersedes the historical Windows gateway notes below)

- `https://www.institutionalea.com` is the canonical public frontend.
- `https://api.institutionalea.com` is the central Vercel API. It verifies Supabase identity, entitlement and account ownership before proxying requests.
- `https://mt5-api.institutionalea.com` is the public HTTPS entry for the authenticated, account-scoped VPS control gateway at `213.199.46.25`. Browser code must never call it directly.
- Supabase remains the authentication and database source of truth.

The browser sends its current Supabase access token to the central API only. The central API uses its server-only `VPS_ENGINE_API_KEY` when calling the VPS gateway. No VPS secret or Supabase privileged key belongs in the frontend bundle. The web dashboard can invoke allowlisted, authenticated engine and MT5 operations after account ownership and entitlement checks. Live execution remains disabled by default and requires explicit per-account VPS authorization.

The current deployment and environment-variable instructions are maintained in [`docs/READ_ONLY_VPS_INTEGRATION.md`](docs/READ_ONLY_VPS_INTEGRATION.md) and [`VERCEL_API_INTEGRATION.md`](VERCEL_API_INTEGRATION.md). Older Windows gateway and direct-to-VPS instructions later in this README are historical and must not be used for the current Ubuntu/MT5 deployment.

---

# Historical Windows gateway design (not the current Ubuntu production deployment)

## Overview

This repository provides the integration layer that allows the **Vercel-hosted static UI** of "Institutional EA" to control a trading engine running on a **Windows VPS**. The original Electron desktop application's UI has been adapted for web delivery while maintaining identical look, layout, responsiveness, and functionality.

## Architecture

```
Browser (Vercel, https://YOUR_DOMAIN)
  → CSP: connect-src allows gateway + SSE
  → index.html → runtime-config.js → electron-api-web.js → window.electronAPI
  → UI calls window.electronAPI.method() → forwards to VPS gateway at 127.0.0.1:8765
  → Gateway proxies to real engine at 127.0.0.1:8765 (MT5 bridge + engine)
  → SSE stream /api/events → live positions/trades data
  → 401/403 → login overlay → user enters credentials → session cookie set → UI resumes
```

## PHASES Completed

| Phase | Description | Key Deliverables |
|---|---|---|
| **0 - ANALYSIS** | Investigated Electron API, enginecomm, unsafe handlers; produced design docs | `docs/ANALYSIS.md` |
| **1 - GATEWAY** | VPS gateway (Express): allowlist-only proxy, argon2 auth + TOTP 2FA, viewer/trader roles, TRADING_ENABLED=false gate, SSE proxy, audit log, 5s timeouts, 404 for non-listed routes | `vps-gateway/` |
| **2 - WEB ADAPTER** | Frontend: runtime-config.js, electron-api-web.js (73+ methods forwarding to gateway); fetch/EventSource rewrite; login overlay; CSP | `public/runtime-config.js`, `public/electron-api-web.js`, `public/index.html`, `vercel.json` |
| **3 - TESTS** | Mock engine at 127.0.0.1:9876; unit/mock tests; Playwright tests (login, overflow, console errors, SSE, routing, UI) | `tests/`, `mock-engine/` |
| **4 - VPS RUNBOOK** | Windows Server deployment: user accounts, Node.js, MT5, gateway (NSSM), Cloudflare Tunnel/Caddy, firewall, RDP hardening, backups, rollout checklist | `docs/VPS_RUNBOOK.md` |
| **5 - HANDOFF** | Threat model, security exposes/unexposed, deployment summaries, test procedures, known limitations | `docs/SECURITY.md` |

## Quick Start (Development)

```powershell
# 1. Start mock engine (for testing)
cd C:\iea\app\mock-engine
node .\index.js  # Runs at http://127.0.0.1:9876

# 2. Start gateway
cd C:\iea\app\gateway
node .\index.js  # Runs at http://127.0.0.1:8765

# 3. Login
#    - Navigate to https://your-vercel-domain.vercel.app
#    - Enter password + 6-digit TOTP code
#    - Overlay hides; dashboard loads with mock data

# 4. Demo trade commands are gated by TRADING_ENABLED=false
#    - Attempt start → "Live trading is disabled. Set TRADING_ENABLED=true in .env to enable."
#    - Emergency kill-switch always works
```

## Deployment

### Vercel (Hosted UI)

1. Push repo to GitHub
2. New Project > Import Git Repository in Vercel
3. Framework Preset: **Other**; Build Command: `npm run build`; Output Directory: **public**. The build generates `public/runtime-config.js` from the deployment environment.
4. Environment Variables (Project > Settings > Environment Variables):
   - `GATEWAY_PASSWORD_HASH` — argon2 hash of master password
   - `GATEWAY_TOTP_SECRET` — base32-encoded TOTP secret
   - `GATEWAY_TRADER_EMAILS` — comma-separated emails with trader role
   - `TRADING_ENABLED=false` — safe default; set `true` after sign-off
   - `GATEWAY_ORIGIN_ALLOWLIST` — `https://api.institutional-ea.yourdomain.com`
   - `GATEWAY_RATE_LIMIT=10`
   - `GATEWAY_LOCKOUT_DURATION=300`
   - `NODE_ENV=production`
5. Deploy > Deploy Now
6. Add custom domain: `institutional-ea.yourdomain.com`
7. Visit `https://institutional-ea.yourdomain.com`; login overlay appears

### Windows VPS (Gateway + Engine)

Follow `docs/VPS_RUNBOOK.md` step-by-step. Key steps:

1. Provision Windows Server 2022
2. Create limited-privilege user `iea_user`
3. Install Node.js 18+ (nvm for Windows)
4. Deploy `vps-gateway/`; `npm install`
5. Generate argon2 hash; edit `.env` (password hash, TOTP secret, trader emails, `TRADING_ENABLED=false`)
6. Install gateway as NSSM service; start
7. Configure Cloudflare Tunnel OR Caddy: TLS → `127.0.0.1:8765`
8. Windows Firewall: allow 443; block 8765/5555/5556 from internet
9. RDP hardening (IP allowlist or disable after verification)
10. Go-live checklist (demo → production enable after sign-off)

## Security

- ✅ Default `TRADING_ENABLED=false` — live trading rejected unless explicitly enabled
- ✅ Argon2 password + TOTP 2FA on gateway
- ✅ Role-based access: `viewer` (read-only) vs `trader` (trade commands, needs `TRADING_ENABLED=true`)
- ✅ Allowlist-only proxy (any unlisted path → 404; no generic proxy)
- ✅ CORS strict allowlist; CSP `connect-src` restricts origins
- ✅ CSRF protection on state-changing requests
- ✅ Input validation (zod) on every route
- ✅ Emergency kill-switch always works for authenticated users
- ✅ No secrets, tokens, account data committed to git
- ✅ `.env*` gitignored; `.env.example` included
- ✅ No editing minified bundle in `public/assets`
- ✅ Visual design, CSS, layout, responsiveness unchanged

## Known Limitations

- SSE reconnection on network switch requires manual refresh
- Single VPS SPOF — if VPS offline, UI loses functionality
- `TRADING_ENABLED=true` enables live trading — requires sign-off
- Cloudflare Tunnel inner hostname is random (not customizable on free plan)
- RDP required for initial VPS setup (then restrict/disable)
- No database — gateway state is in-memory + audit log
- Dependencies on npm packages (regular `npm audit` recommended)

## Files Touched (since project root)

| File | Phase | Description |
|---|---|---|
| `docs/ANALYSIS.md` | 0 | Analysis: 73+ API methods, 127.0.0.1:8765 analysis, handler assessment, gateway design trade-offs |
| `docs/VPS_RUNBOOK.md` | 4 | Windows Server deployment guide (user accounts, Node.js, MT5, gateway, firewall, RDP, backups, rollout checklist) |
| `docs/SECURITY.md` | 5 | Threat model, exposed/unexposed endpoints, security headers, session management, incident reporting |
| `vps-gateway/index.js` | 1 | Gateway server (Express, allowlist proxy, auth, roles, SSE, audit log) |
| `vps-gateway/auth.js` | 1 | Argon2 password + TOTP 2FA |
| `vps-gateway/middleware.js` | 1 | Helmet, CORS, rate limit, CSRF, Zod validation, origin check |
| `public/runtime-config.js` | 2 | `window.__IEA_CONFIG__ = { apiBase }` — loaded before bundle |
| `public/electron-api-web.js` | 2 | 73+ `window.electronAPI` methods forwarding to gateway; fetch/EventSource rewrite |
| `public/index.html` | 2 | Added runtime-config.js + electron-api-web.js before bundle; login overlay/flow; 401/403 → login |
| `vercel.json` | 2 | Added CSP `connect-src`; existing headers preserved |
| `tests/mock-engine-test.js` | 3 | Node.js integration tests (status, metrics, positions, emergency kill) |
| `tests/playwright-tests/` | 3 | 6 Playwright tests (login, overflow, console errors, SSE, routing, UI integrity) |

## Available Scripts

```powershell
npm ci
npm test
npm run build
# Start gateway (development)
cd C:\iea\app\gateway
node .\index.js

# Start mock engine (testing)
cd C:\iea\app\mock-engine
node .\index.js

# Run unit/mock tests
cd C:\Users\Gackstone_Baraka\Downloads\BM Institutional EA
node tests\mock-engine-test.js

# Run Playwright tests (after browser download)
cd C:\Users\Gackstone_Baraka\Downloads\BM Institutional EA
npx playwright test tests\playwright-tests

# npm audit
cd C:\Users\Gackstone_Baraka\Downloads\BM Institutional EA
npm audit --audit-level=high
```

## Need Help?

- Review `docs/ANALYSIS.md` for full API method catalog
- Review `docs/VPS_RUNBOOK.md` for Windows deployment steps
- Review `docs/SECURITY.md` for threat model and security posture
- Open an issue in the repository for feature requests or bug reports

---
*Institutional EA — VPS Gateway Integration. Demo trading only. TRADING_ENABLED=false by default. No real trades without explicit enable.*