# Security audit and remediation

Scope: repository review of the Vercel read-only API and legacy VPS gateway. Not a penetration test or certification. Live VPS, Supabase policies, secrets, firewall and deployed configuration require separate verification.

## Findings and changes

- Critical: legacy gateway used a constant session cookie, optional TOTP and IP-derived roles without a working verified session. Both legacy entry points are disabled at startup. Do not deploy or restart them as a production gateway until redesigned and independently reviewed.
- High: legacy trade routes did not enforce TRADING_ENABLED or confirmation values reliably. The legacy entry point is disabled. Central API remains GET-only with an explicit route allowlist.
- High: upstream redirects could forward credentials. Central API rejects redirects for upstream fetches.
- Medium: unbounded upstream JSON could exhaust memory. Central API limits JSON responses to 4 MiB and rejects malformed or oversized responses. Validate this limit against real dashboard payloads.
- Medium: upstream errors and configuration details could disclose internal information. Client-facing errors are now generic.
- Existing controls: Supabase user verification, entitlement checks, account ownership checks, read-only routing, CORS allowlist and sensitive-field filtering. These need integration testing against actual infrastructure.

## Deployment checklist

1. Confirm which process serves VPS_ENGINE_BASE_URL. If it is the legacy gateway, migrate to a reviewed authenticated read-only gateway before restarting it; disabling the legacy entry point will interrupt that service. Do not bypass the guard.
2. Rotate potentially exposed credentials and review Git history, logs and access records. Keep service keys server-side.
3. Verify Supabase RLS on trading_accounts and entitlement functions using two distinct users; verify no service-role key is exposed to browsers.
4. Restrict VPS ingress to the intended TLS proxy, bind engine to loopback, restrict RDP and verify account isolation at the upstream gateway.
5. Add a shared distributed rate limiter at the edge, MFA for Supabase users, session revocation and monitoring. These are not implemented by this patch.
6. Run npm test and staging smoke tests for login, account selection, entitlements, dashboard, SSE and mobile. Confirm writes are denied and check response size limits.
7. Before future live trading, implement independently verified per-user authorization, mandatory MFA, secure sessions, CSRF protection, risk limits, idempotency and audited approval.

## Limitations

No live infrastructure changes, secret rotation, database migrations or penetration testing were performed. Browser CSP still permits inline scripts and eval for compatibility; removing these requires a separate tested frontend migration. SSE is sanitized per data line; upstream event format and payloads need staging validation. Repository tests do not prove deployed security.
