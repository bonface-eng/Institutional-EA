# Vercel Server-Side API Integration

## Architecture

The correct architecture for secure server-to-server communication:

```
Browser (institutionalea.com)
  → Vercel API Route (server-side only)
    → Supabase JWT verification
    → Account ownership verification (RLS)
    → VPS API using server-only secret (VPS_ENGINE_API_KEY)
      → Python engine and MT5
    ← sanitized JSON response
  ← frontend JavaScript
```

**Never** does the browser communicate directly with the VPS or see the API secret.

## For Every Protected Request, the Vercel API Route Must:

1. **Verify the current Supabase authenticated user**
   - Use `getServerSession` with Supabase SDK in a Vercel Server Component or API Route
   - `const { data: { session } } = await supabase.getServerSession()`
   - If no session → return 401 Unauthorized

2. **Retrieve the requested account using the authenticated user's identity**
   - Query Supabase `trading_accounts` table (or equivalent) for accounts where `user_id = auth.uid()`
   - If no account found for this user → return 403 or `ACCOUNT_NOT_CONFIGURED`

3. **Verify account ownership through RLS or an equivalent trusted server-side authorization check**
   - Ensure the authenticated user is the owner of the requested account
   - Reject requests for accounts the user does not own (return 403)
   - This is the **critical** security boundary — never skip this check

4. **Forward only authorized account requests to the VPS**
   - Attach the VPS API key server-side in the `Authorization` header
   - Use constant-time comparison to validate the key
   - The browser must NEVER see this key

5. **Validate the VPS response**
   - Check for error states
   - Verify required fields are present
   - Reject malformed responses

6. **Return sanitized structured JSON to the frontend**
   - Include: status, data, timestamps, error info if applicable
   - Never return raw engine data — sanitize/normalize first
   - Include data freshness timestamp

## Vercel API Routes Required

For each of the following, create a Vercel API route (`app/api/engine/[endpoint].ts` or `.js`):

### 1. `GET /api/engine/health`
- Verify Supabase session
- Forward to VPS: `GET https://VPS_HOST/api/health`
- Attach `VPS_ENGINE_API_KEY` in `Authorization` header
- Return sanitized JSON to browser

### 2. `GET /api/engine/status`
- Verify Supabase session
- Forward to VPS: `GET https://VPS_HOST/api/status`
- Return engine status (RUNNING/STOPPED/PAUSED/ERROR) with timestamp

### 3. `GET /api/engine/mt5/status`
- Verify Supabase session
- Forward to VPS: `GET https://VPS_HOST/api/mt5/status`
- Return MT5 terminal status, broker login state, last heartbeat

### 4. `GET /api/accounts`
- Verify Supabase session
- Query Supabase: `SELECT * FROM trading_accounts WHERE user_id = auth.uid()`
- Return list of accounts user owns (never other users' accounts)
- Each account entry: account_id, broker, server, account_type, currency, status, last_sync

### 5. `GET /api/accounts/:accountId/snapshot`
- Verify Supabase session
- Verify accountId belongs to authenticated user
- Forward to VPS: `GET https://VPS_HOST/api/accounts/:accountId/snapshot`
- Return account snapshot: balance, equity, free_margin, used_margin, margin_level, currency

### 6. `GET /api/accounts/:accountId/metrics`
- Verify Supabase session
- Verify accountId belongs to authenticated user
- Forward to VPS: `GET https://VPS_HOST/api/accounts/:accountId/metrics`
- Return metrics: positionsCount, openPositions, pendingOrders, dailyPnl, balance, equity

### 7. `GET /api/accounts/:accountId/positions`
- Verify Supabase session
- Verify accountId belongs to authenticated user
- Forward to VPS: `GET https://VPS_HOST/api/accounts/:accountId/positions`
- Return open positions array. If empty → return `[]` with proper empty state (NOT mock data with `positions: []` and `total: 0` — those are the SAME thing, but the UI must distinguish "no positions" from "fabricated positions")

### 8. `GET /api/accounts/:accountId/pending-orders`
- Verify Supabase session
- Verify accountId belongs to authenticated user
- Forward to VPS: `GET https://VPS_HOST/api/accounts/:accountId/pending-orders`
- Return pending orders array

### 9. `GET /api/accounts/:accountId/trades`
- Verify Supabase session
- Verify accountId belongs to authenticated user
- Forward to VPS: `GET https://VPS_HOST/api/accounts/:accountId/trades`
- Return trade history array

### 10. `GET /api/accounts/:accountId/history`
- Verify Supabase session
- Verify accountId belongs to authenticated user
- Forward to VPS: `GET https://VPS_HOST/api/accounts/:accountId/history`
- Return historical performance data

### 11. `GET /api/accounts/:accountId/equity`
- Verify Supabase session
- Verify accountId belongs to authenticated user
- Forward to VPS: `GET https://VPS_HOST/api/accounts/:accountId/equity`
- Return equity history/curve data

### 12. `GET /api/accounts/:accountId/signals`
- Verify Supabase session
- Verify accountId belongs to authenticated user
- Forward to VPS: `GET https://VPS_HOST/api/accounts/:accountId/signals`
- Return trading signals/current recommendations

### 13. `GET /api/accounts/:accountId/events`
- Verify Supabase session
- Verify accountId belongs to authenticated user
- Forward to VPS: `GET https://VPS_HOST/api/accounts/:accountId/events` (SSE or polling)
- Return real-time engine events, bot state changes, etc.

## Key Security Requirements

### 1. API Key Management
- **VPS_ENGINE_API_KEY:** Generated as cryptographically random secret on VPS
  - `/etc/institutional-ea/api.env` (root-owned, chmod 640)
  - Never written to source code, GitHub, frontend JS, HTML, runtime config, or browser storage
  - Never printed in logs or terminal output
  - Used only server-side in Vercel API routes
- **VPS_ENGINE_BASE_URL:** `https://api.institutionalea.com` (or actual VPS hostname)
  - Must use HTTPS
  - If no suitable hostname: configure dedicated API hostname with valid TLS certificate
  - Configure via Vercel dashboard (UI does not display secret value)

**Verification using constant-time comparison:**
```javascript
// Node.js example
const crypto = require('crypto');
function safeCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const headerKey = a; // from request header
  const storedKey = b; // from environment
  return crypto.timingSafeEqual(Buffer.from(headerKey), Buffer.from(storedKey));
}
```

### 2. Supabase Authentication
- Use Supabase JavaScript SDK in Vercel server-side code
- `supabase.auth.getUser()` or `getServerSession`
- **Never** expose the Supabase service-role key or anon key to the browser
- The browser uses the frontend auth flow (Phase 1-13), the server uses the Supabase Admin/SDK with service_role key ONLY in server-side code (never committed, never in environment variables accessible to browser)

### 3. Account Ownership via RLS
- Supabase RLS policies on `trading_accounts` table:
  ```sql
  CREATE POLICY "Users can view own accounts" ON trading_accounts
  FOR SELECT USING (auth.uid() = user_id);
  
  CREATE POLICY "Users can insert own accounts" ON trading_accounts
  FOR INSERT WITH CHECK (auth.uid() = user_id);
  
  CREATE POLICY "Users can update own accounts" ON trading_accounts
  FOR UPDATE USING (auth.uid() = user_id);
  ```
- Vercel API routes query with Supabase SDK using the service role key **only** for the initial account lookup, then switch to user context for subsequent checks
- **Critical:** The Vercel API route MUST verify account ownership in code, not RLS alone, because RLS may not be sufficient for all access patterns

### 4. Request Validation
- Validate `accountId` parameter is a valid UUID or numeric ID
- Reject invalid account IDs with 400 Bad Request
- Ensure `accountId` in the URL path matches an account owned by the authenticated user
- Never trust URL parameters — always verify against Supabase

### 5. Rate Limiting
- Implement per-route rate limiting to prevent abuse
- Use Vercel's built-in rate limiting or middleware
- Limit: e.g., 30 requests per minute per authenticated user

### 6. Error Handling
- **401:** No valid Supabase session
- **403:** Account not owned by user, or insufficient role
- **400:** Invalid accountId format
- **503:** VPS engine unreachable
- **500:** Internal server error
- All error responses should be structured JSON with `error` and `message` fields
- Never expose stack traces or internal details to the browser

## Frontend Integration

The frontend must use these Vercel API routes, NOT direct VPS communication:

```javascript
// Example: Fetch account metrics
async function fetchAccountMetrics(accountId) {
  const res = await fetch(`/api/engine/accounts/${accountId}/metrics`, {
    headers: {
      // Supabase session cookie is automatically sent with same-origin requests
    }
  });
  
  if (!res.ok) {
    if (res.status === 401) {
      // Redirect to sign-in
    } else if (res.status === 403) {
      // Account not configured or not owned by user
    } else if (res.status === 503) {
      // Engine unavailable
    }
    throw new Error('Failed to fetch metrics');
  }
  
  return res.json();
}
```

## State Distinctions the Frontend Must Display

The dashboard must distinguish these states clearly:

| State | Description | UI Treatment |
|-------|-------------|--------------|
| **LIVE** | Engine connected, MT5 authenticated, real data flowing | Green indicator, fresh timestamp |
| **DEMO** | Engine running, MT5 connected to demo account, EXECUTION_MODE=DEMO | Yellow/orange indicator |
| **OFFLINE** | Python engine process not running | Gray/red indicator |
| **MT5_DISCONNECTED** | Engine running but MT5 terminal disconnected | Yellow indicator + "MT5 disconnected" |
| **BROKER_AUTH_FAILURE** | MT5 login failed (wrong credentials/server) | Red indicator + error message |
| **NO_ACCOUNT_CONFIGURED** | Engine running, MT5 connected, but no trading account mapped | Blue/info indicator + "Configure account" CTA |
| **NO_HISTORICAL_DATA** | Account has positions/trades but no historical data | Gray indicator + "No history available" |
| **STALE_TELEMETRY** | Data older than threshold (e.g., >5 minutes) | Yellow warning + "Data stale" |
| **API_ERROR** | VPS/API error occurred | Red indicator + error message |
| **INITIAL_LOAD** | First render, data being fetched | Spinner/loading state |

**Never** display fabricated balances, equity, positions, or trade history. If data is unavailable, show the appropriate empty/unavailable state with a clear message.

## Example Error States

### Engine Unreachable (503)
```json
{
  "error": "Engine unreachable",
  "message": "Could not connect to trading engine",
  "status": "UNKNOWN",
  "freshness": "never",
  "timestamp": "2026-01-01T00:00:00Z"
}
```

### Account Not Configured
```json
{
  "error": "ACCOUNT_NOT_CONFIGURED",
  "message": "No trading account configured for this user. Please complete account provisioning.",
  "suggestedAction": "Configure account through the dashboard"
}
```

### Insufficient Permissions
```json
{
  "error": "FORBIDDEN",
  "message": "You do not have access to this account"
}
```

## Deployment checklist

1. [ ] Set `VPS_ENGINE_API_KEY` in Vercel dashboard (Server Secrets, never displayed)
2. [ ] Set `VPS_ENGINE_BASE_URL` in Vercel dashboard (e.g., `https://api.institutionalea.com`)
3. [ ] Create all 13 API routes in `vercel.com/@your-user/Institutional-EA/functions/`
4. [ ] Add Supabase SDK import and session verification to each route
5. [ ] Add constant-time API key comparison middleware
6. [ ] Add account ownership verification (query Supabase for user's accounts)
7. [ ] Add rate limiting middleware
8. [ ] Test each route with: no session → 401, wrong account → 403, valid → 200, engine down → 503
9. [ ] Verify browser never sees the API key in source, network tabs, or console
10. [ ] Deploy and verify end-to-end flow