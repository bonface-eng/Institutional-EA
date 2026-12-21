# Supabase Data Model and Account Ownership

## Existing Schema (from audit)

The Supabase project `itnxilvehaeokxvauujk` already contains the following relevant tables:

### Core Tables
- `profiles` — user profile data (extends auth.users)
- `entitlements` — account type entitlements (PROP, CENT, LIVE, DEMO)
- `trading_accounts` — per-user trading account mappings
- `bot_instances` — running engine instances per account
- `bot_events` — engine event stream
- `bridge_devices` — paired bridge processes
- `bridge_pairing_sessions` — one-time pairing codes

### Market Data Tables
- `market_candles` — OHLCV data
- `raw_open_positions` — current open positions from MT5
- `raw_deals` — trade history/deals from MT5
- `raw_orders` — order history from MT5

### Risk and Limits
- `risk_rules` — per-account risk configuration
- `risk_limits_local_snapshot` — current risk limit snapshots

### Existing Columns (per audit)

### `trading_accounts` table
| Column | Type | Description |
|--------|------|-------------|
| `id` | uuid | Primary key |
| `user_id` | uuid | Foreign key to auth.users |
| `broker` | text | Broker name (e.g., "FXCM", "ICMarkets", "Deriv") |
| `broker_server` | text | MT5 server/host |
| `account_type` | text | "demo", "cent", "live", "prop-firm" |
| `account_currency` | text | "USD", "EUR", "GBP", etc. |
| `account_number` | text | Masked account identity |
| `engine_instance_id` | uuid | Linked Python engine service |
| `vps_service_identity` | text | VPS hostname/identity |
| `account_status` | text | "configured", "connecting", "synced", "error" |
| `last_sync` | timestamp | Last data synchronization |
| `created_at` | timestamp | Account creation |
| `updated_at` | timestamp | Last update |

### `bot_instances` table
| Column | Type | Description |
|--------|------|-------------|
| `id` | uuid | Primary key |
| `account_id` | uuid | FK to trading_accounts |
| `engine_process_id` | integer | OS process ID |
| `wine_prefix` | text | Path to Wine prefix |
| `mt5_terminal_path` | text | Path to MT5 .exe under Wine |
| `bridge_port` | integer | Unique loopback port |
| `status` | text | "started", "stopped", "error", "reconnecting" |
| `last_heartbeat` | timestamp | Last heartbeat from bridge |
| `started_at` | timestamp | When instance started |
| `config` | jsonb | Engine configuration |

### `raw_open_positions` table
| Column | Type | Description |
|--------|------|-------------|
| `id` | uuid | Primary key |
| `account_id` | uuid | FK to trading_accounts |
| `symbol` | text | e.g., "XAUUSD", "EURUSD" |
| `volume` | numeric | Position volume/lots |
| `direction` | text | "BUY" or "SELL" |
| `entry_price` | numeric | Entry price |
| `current_price` | numeric | Current market price |
| `stop_loss` | numeric | Stop loss price |
| `take_profit` | numeric | Take profit price |
| `floating_pnl` | numeric | Floating P/L |
| `open_time` | timestamp | When position opened |
| `swap` | numeric | Swap/rollover cost |

### `raw_deals` table (trade history)
| Column | Type | Description |
|--------|------|-------------|
| `id` | uuid | Primary key |
| `account_id` | uuid | FK to trading_accounts |
| `symbol` | text | Trade symbol |
| `volume` | numeric | Trade volume |
| `direction` | text | "BUY" or "SELL" |
| `entry_price` | numeric | Trade entry price |
| `exit_price` | numeric | Trade exit price |
| `pnl` | numeric | Profit and loss |
| `swap` | numeric | Swap cost |
| `commission` | numeric | Trade commission |
| `exit_time` | timestamp | When trade exited |
| `trade_type` | text | "open", "close", "modify" |

### `risk_rules` table
| Column | Type | Description |
|--------|------|-------------|
| `id` | uuid | Primary key |
| `account_id` | uuid | FK to trading_accounts |
| `max_daily_loss` | numeric | Daily loss limit |
| `max_drawdown` | numeric | Max drawdown percentage |
| `max_position_size` | numeric | Max position volume |
| `max_simultaneous_positions` | integer | Max open positions |
| `maintenance_margin_pct` | numeric | Maintenance margin % |

## Required RLS (Row Level Security) Policies

### Critical: Account Ownership

All tables must enforce that users can only access their own data. Use `auth.uid()` for ownership checks.

```sql
-- trading_accounts: Users can view their own accounts
CREATE POLICY "Users view own accounts" ON trading_accounts
FOR SELECT USING (auth.uid() = user_id);

-- bot_instances: Users can view their own bot instances
CREATE POLICY "Users view own bot instances" ON bot_instances
FOR SELECT USING (auth.uid() = (SELECT user_id FROM trading_accounts WHERE id = account_id));

-- raw_open_positions: Users can view their own positions
CREATE POLICY "Users view own positions" ON raw_open_positions
FOR SELECT USING (auth.uid() = (SELECT user_id FROM trading_accounts WHERE id = account_id));

-- raw_deals: Users can view their own trade history
CREATE POLICY "Users view own deals" ON raw_deals
FOR SELECT USING (auth.uid() = (SELECT user_id FROM trading_accounts WHERE id = account_id));

-- risk_rules: Users can view their own risk rules
CREATE POLICY "Users view own risk rules" ON risk_rules
FOR SELECT USING (auth.uid() = (SELECT user_id FROM trading_accounts WHERE id = account_id));
```

### Account Creation

When a user signs in via Supabase and completes account provisioning:

```sql
-- Insert trading account linked to the authenticated user
INSERT INTO trading_accounts (user_id, broker, broker_server, account_type, account_currency, account_status)
VALUES (auth.uid(), 'ICMarkets', 'ICMarkets-Demo', 'demo', 'USD', 'configured')
RETURNING *;
```

### Account Not Configured Handling

If a user signs in but has no trading account mapped:

```sql
-- Check if account exists
SELECT * FROM trading_accounts WHERE user_id = auth.uid();

-- If no rows returned → return ACCOUNT_NOT_CONFIGURED state to frontend
```

## Migration Plan

### Step 1: Verify existing migrations
The Supabase project has migrations through `20261202000008`. Review each migration to ensure the required tables and columns exist.

### Step 2: Create migration for account ownership
If not already present, create a migration that:
1. Adds missing columns to existing tables
2. Adds RLS policies for account ownership
3. Adds indexes for performance

### Step 3: Test RLS policies
Sign in as different users and verify:
- User A can read/write their own accounts
- User A cannot read User B's accounts
- Unauthenticated requests are rejected

### Step 4: Populate accounts via provisioning workflow
After VPS provisioning is complete, populate `trading_accounts` from the engine discovery:
- User's assigned broker/server
- Account type (demo/cent/live)
- Account currency
- Engine instance ID
- VPS service identity
- Initial status: "configured"

### Step 5: Verify data flows
- Engine → MT5 → Bridge → Python engine → Supabase tables
- Frontend Vercel API → Supabase (via RLS) → displays actual data
- No data leakage between users

## Data Normalization Requirements

### Account Currency
- Respect account currency precisely
- Do NOT combine USD and cent-account values without proper normalization
- If a cent account uses cents as the base unit, convert to display format before showing
- Example: Cent account with balance 100000 cents = $1000.00 display

### Symbol Aliases/Suffixes
- Normalize symbol aliases and suffixes from MT5 metadata
- Example: "XAUUSD" vs "GOLD", "EURUSD" vs "EUR/USD"
- Broker execution constraints must be respected (some brokers require specific suffixes)

### Volume/Margin/Tick Size
- Respect broker-specific volume min/max/step
- Respect leverage constraints
- Respect margin mode (cross/margin)
- Do not infer account type from balance alone — a high balance does not imply "live" account

## Indexes for Performance

Create indexes on frequently queried columns:

```sql
-- trading_accounts
CREATE INDEX idx_trading_accounts_user_id ON trading_accounts(user_id);
CREATE INDEX idx_trading_accounts_status ON trading_accounts(status);

-- bot_instances
CREATE INDEX idx_bot_instances_account_id ON bot_instances(account_id);
CREATE INDEX idx_bot_instances_status ON bot_instances(status);

-- raw_open_positions
CREATE INDEX idx_positions_account_id ON raw_open_positions(account_id);
CREATE INDEX idx_positions_symbol ON raw_open_positions(symbol);

-- raw_deals
CREATE INDEX idx_deals_account_id ON raw_deals(account_id);
CREATE INDEX idx_deals_exit_time ON raw_deals(exit_time);
```

## Safety Controls

### Never store in trading_accounts metadata:
- Broker passwords
- VPS API secrets
- MT5 terminal passwords
- Any long-lived secrets

### Risk rules must include:
- `max_daily_loss` — daily P/L limit (hard stop when exceeded)
- `max_drawdown` — max drawdown percentage (hard stop)
- `max_position_size` — max volume per position
- `max_simultaneous_positions` — max concurrent open positions
- `maintenance_margin_pct` — minimum margin to keep positions open

These risk rules come from the actual engine configuration and broker constraints, not from UI banners or client-side checks alone.

## Sync Pipeline

1. **Bridge → Python engine:** MT5 data collected (positions, deals, candles)
2. **Python engine → Supabase:** Engine writes to `raw_open_positions`, `raw_deals`, `market_candles`
3. **Supabase → Vercel API:** Frontend reads from Supabase via RLS-verified queries
4. **Vercel API → Browser:** Sanitized JSON with proper state distinctions
5. **Stale detection:** If `last_sync` older than threshold (e.g., 5 min) → show STALE_TELEMETRY state

## Empty States (Important)

### No open positions
- `raw_open_positions` table has 0 rows for this account
- Frontend displays: "No open positions" with appropriate UI
- NOT: `{"positions": [], "total": 0}` as fabricated data — those ARE the same, but the UI state should be "no positions" with correct empty representation

### No trade history
- `raw_deals` table has 0 rows
- Frontend displays: "No trade history" with appropriate UI

### No market data
- `market_candles` table empty or older than stale threshold
- Frontend: "No recent market data" or STALE_TELEMETRY state

These MUST NOT be populated with fake data merely to make the dashboard look populated.