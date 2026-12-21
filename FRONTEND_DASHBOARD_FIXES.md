# Frontend Dashboard Fixes

## Audit of Current Dashboard Components

The minified React bundle (`public/assets/index-ZucdWRb2.js`, 797 KB) contains dashboard components that currently display:
- Hard-coded "engine online" status without actual telemetry
- Mock balances (balance: 10000, equity: 10000) from the VPS gateway mock
- Zero positions and zero orders regardless of actual engine state
- Placeholder metrics that never update with real data

**Original source components are not in the repository.** The bundle was built from source that has been lost or is unavailable. Editing the minified bundle directly would be brittle and is not an acceptable repair strategy.

**However**, the `public/index.html` now includes the Supabase auth infrastructure (Phase 1-13), and Vercel API routes can be created to serve real data. The frontend must be updated to use these authenticated routes.

## Required Dashboard States

Every dashboard component must support these states:

| State | Description | UI Treatment |
|-------|-------------|--------------|
| **INITIAL_LOAD** | First render, data being fetched | Spinner/loading skeleton |
| **LIVE** | Engine connected, MT5 authenticated, real data flowing | Green indicator, data displayed, freshness timestamp |
| **DEMO** | Engine running, MT5 on demo account, EXECUTION_MODE=DEMO | Yellow/orange indicator, "DEMO" label |
| **OFFLINE** | Python engine process not running | Gray/red indicator, "Offline" |
| **MT5_DISCONNECTED** | Engine running but MT5 terminal disconnected | Yellow indicator + "MT5 disconnected" |
| **BROKER_AUTH_FAILURE** | MT5 login failed (wrong credentials/server) | Red indicator + error message |
| **NO_ACCOUNT_CONFIGURED** | Engine running, MT5 connected, but no trading account mapped | Blue/info + "Configure account" CTA |
| **NO_HISTORICAL_DATA** | Account has positions but no historical data | Gray + "No historical data" |
| **STALE_TELEMETRY** | Data older than threshold (e.g., >5 minutes) | Yellow warning + "Data stale — last updated: ..." |
| **API_ERROR** | VPS/API error occurred | Red indicator + error message + Retry button |
| **PERMISSION_DENIED** | User does not own the requested account | Red + "Access denied" |

**Never** display fabricated balances, equity, positions, or trade history. If data is unavailable, show the appropriate empty/unavailable state with a clear message.

## API Integration Pattern

All dashboard data must be fetched from Vercel API routes (NOT direct VPS communication, never the private API key, never the gateway directly from the browser).

### Example: Fetch Account Metrics

```javascript
// useAccountMetrics.js — Custom React Hook
import { useEffect, useState } from 'react';

export function useAccountMetrics(accountId) {
  const [metrics, setMetrics] = useState(null);
  const [state, setState] = useState('INITIAL_LOAD');
  const [error, setError] = useState(null);
  const [freshness, setFreshness] = useState(null);

  useEffect(() => {
    if (!accountId) {
      setState('NO_ACCOUNT_CONFIGURED');
      return;
    }

    fetch(`/api/engine/accounts/${accountId}/metrics`, {
      credentials: 'include', // Supabase session cookie
    })
    .then(async (res) => {
      if (!res.ok) {
        if (res.status === 401) {
          setState('PERMISSION_DENIED');
          setError('Authentication required');
        } else if (res.status === 403) {
          setState('PERMISSION_DENIED');
          setError('Access denied — you do not own this account');
        } else if (res.status === 400) {
          setState('API_ERROR');
          setError('Invalid account ID');
        } else if (res.status === 503) {
          setState('API_ERROR');
          setError('Engine unreachable — ' + (await (await fetch('/api/engine/health')).json()).details);
        } else {
          setState('API_ERROR');
          setError(`API error: ${res.status}`);
        }
        return;
      }
      
      const data = await res.json();
      
      // Check data freshness
      const now = new Date();
      const dataTime = new Date(data?.last_sync || data?.timestamp || now);
      const ageMinutes = (now - dataTime) / 60000;
      
      if (ageMinutes > 5) {
        setState('STALE_TELEMETRY');
        setFreshness(`Data last updated: ${ageMinutes.toFixed(1)} minutes ago`);
      } else {
        setState('LIVE');
        setFreshness(`Last updated: ${ageMinutes.toFixed(1)} minutes ago`);
      }
      
      setMetrics(data);
      setError(null);
    })
    .catch((err) => {
      setState('API_ERROR');
      setError('Network error — ' + err.message);
    });
  }, [accountId]);

  return { metrics, state, error, freshness };
}
```

## Component-Specific Fixes

### 1. Engine Status Indicator

**Current:** Always shows "online" (mock state)
**Required:** Based on actual health/connection responses

```javascript
// EngineStatusIndicator.js
import { useAccountMetrics } from './useAccountMetrics';

function EngineStatusIndicator({ accountId }) {
  const { metrics, state, error, freshness } = useAccountMetrics(accountId);
  
  // State distinctions
  if (state === 'NO_ACCOUNT_CONFIGURED') {
    return (
      <div className="bg-[#161b22] border rounded p-4 text-center">
        <p className="text-[#9ca3af] text-sm">No account configured</p>
        <button className="mt-2 px-4 py-2 bg-[#3b82f6] text-white rounded">
          Configure Account
        </button>
      </div>
    );
  }
  
  if (state === 'API_ERROR' || state === 'INITIAL_LOAD') {
    return (
      <div className="bg-[#161b22] border rounded p-4 text-center">
        <p className="text-[#9ca3af] text-sm">Loading…</p>
      </div>
    );
  }
  
  if (state === 'API_ERROR') {
    return (
      <div className="bg-[#161b22] border rounded p-4 text-center">
        <p className="text-[#f87171] text-sm">Error: {error}</p>
        <button className="mt-2 px-4 py-2 bg-[#3b82f6] text-white rounded">Retry</button>
      </div>
    );
  }
  
  // LIVE state — engine connected with real data
  return (
    <div className="bg-[#161b22] border rounded p-4 flex items-center">
      <span className="text-[#34d399] font-medium">LIVE</span>
      <span className="text-[#9ca3af] text-xs ml-2">— {freshness}</span>
    </div>
  );
}
```

### 2. Positions Panel

**Current:** Always shows `{positions: [], total: 0}` (mock)
**Required:** Real positions from engine, or empty state

```javascript
// OpenPositionsPanel.js
import { useAccountPositions } from './useAccountPositions';

function OpenPositionsPanel({ accountId }) {
  const { positions, state, error } = useAccountPositions(accountId);
  
  if (state === 'NO_ACCOUNT_CONFIGURED') {
    return <EmptyState title="No account configured" cta="Configure Account" />;
  }
  
  if (state === 'API_ERROR') {
    return <ErrorState error={error} retry={fetchPositions} />;
  }
  
  if (state === 'INITIAL_LOAD') {
    return <LoadingSkeleton rows={4} />;
  }
  
  if (positions.length === 0) {
    return <EmptyState title="No open positions" />;
  }
  
  return (
    <table className="w-full text-sm text-left text-white rounded bg-[#111216]">
      <thead>
        <tr className="text-xs text-[#9ca3af] uppercase border-b">
          <th className="p-2">Symbol</th>
          <th className="p-2">Direction</th>
          <th className="p-2">Volume</th>
          <th className="p-2">P/L</th>
        </tr>
      </thead>
      <tbody>
        {positions.map((pos) => (
          <tr key={pos.id} className="border-b">
            <td className="p-2">{pos.symbol}</td>
            <td className="p-2">{pos.direction}</td>
            <td className="p-2">{pos.volume}</td>
            <td className="p-2">
              <span className={pos.floating_pnl > 0 ? 'text-[#34d399]' : 'text-[#f87171]'>
                {pos.floating_pnl > 0 ? '+' : ''}{pos.floating_pnl}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
```

### 3. Orders and Pending Orders

**Current:** Always `{orders: [], total: 0}`
**Required:** Real orders/pending orders or empty state

Same pattern as positions — fetch from Vercel API, show empty state if no data, error state if API fails.

### 4. Equity Curve / Balance History

**Current:** Static 10000 / 10000
**Required:** Real equity/balance history from engine

Fetch from `/api/accounts/:accountId/equity` or `/api/accounts/:accountId/history`.

### 5. Engine Status Distinction

The engine status indicator must distinguish:
- **LIVE** — Engine connected, real telemetry flowing (green)
- **DEMO** — Engine running, EXECUTION_MODE=DEMO (yellow/orange with "DEMO" label)
- **OFFLINE** — Python process not running (gray/red)
- **MT5_DISCONNECTED** — Engine running but MT5 disconnected (yellow + message)
- **BROKER_AUTH_FAILURE** — MT5 login failed (red + error)

These must be based on actual API responses, not hard-coded.

## Frontend Integration Checklist

- [ ] Create Vercel API routes (13 routes as documented in VERCEL_API_INTEGRATION.md)
- [ ] Update frontend to fetch data from Vercel API routes, NOT direct VPS/gateway calls
- [ ] Implement useAccountMetrics, useAccountPositions, useAccountEquity hooks
- [ ] Implement state distinctions (LIVE, DEMO, OFFLINE, MT5_DISCONNECTED, etc.)
- [ ] Replace all mock/placeholder values with actual API fetch calls
- [ ] Add proper empty states (no positions, no history, not configured)
- [ ] Add error states and retry mechanisms
- [ ] Add data freshness timestamps and stale telemetry warnings
- [ ] Preserve Institutional EA visual design and responsive layout
- [ ] Do NOT redesign unrelated website pages
- [ ] Test each state: no session → 401, wrong account → 403, valid → 200, engine down → 503
- [ ] Verify browser never sees API key or VPS internal data

## Visual Design Preservation

- Use existing Institutional EA color variables: `--iea-bg-canvas`, `--iea-text-primary`, `--iea-text-muted`, `--iea-accent`
- Use existing border radius, shadow, and typography conventions
- Maintain responsive layout (desktop/tablet/mobile)
- Keep existing navigation and header structure
- Only modify dashboard/trading data display components
- Do NOT change authentication pages, landing page, or global navigation

## Testing Each State

For each dashboard component, test:

1. **No authenticated session** → Redirect to /sign-in (401)
2. **Authenticated but no account** → `NO_ACCOUNT_CONFIGURED` state
3. **Authenticated with account, engine down** → `API_ERROR` with 503 message
4. **Authenticated with account, MT5 disconnected** → `MT5_DISCONNECTED` state
5. **Authenticated with account, demo mode** → `DEMO` state with "DEMO" label
6. **Authenticated with account, live mode** → `LIVE` state with real data
7. **Stale data** (>5 min old) → `STALE_TELEMETRY` with timestamp
8. **Network error** → `API_ERROR` with retry option
9. **Invalid accountId** → 400/403 with appropriate message
10. **Browser Back after data fetch** → Does not restore stale/invalid state

## Implementation Priority

1. **High:** Vercel API routes (all 13 endpoints)
2. **High:** State hooks (useAccountMetrics, useAccountPositions, useAccountEquity)
3. **High:** Replace all mock values in dashboard with API calls
4. **Medium:** Empty/no-data states
5. **Medium:** Error states and retry mechanisms
6. **Low:** Visual polish within existing design system

## What NOT to Do

- ❌ Do not fabricate balances, equity, positions, or trade history
- ❌ Do not enable live trading (keep EXECUTION_MODE=DEMO throughout)
- ❌ Do not redesign unrelated website pages
- ❌ Do not bypass security checks or account ownership verification
- ❌ Do not expose the VPS API key or Supabase secrets to the browser
- ❌ Do not use hard-coded placeholder values for any trading data