-- Additive, idempotent subscription & entitlement schema for Institutional EA
-- Plans: free_trial (24h, unlimited, charts), starter ($499 one-time, 3/UTC day, no charts), unlimited ($999 one-time, unlimited, charts)
-- Never drops or modifies existing tables, columns, policies, or data.

CREATE TABLE IF NOT EXISTS public.iea_access_plans (
  code text PRIMARY KEY,
  name text NOT NULL,
  description text NOT NULL,
  price_usd numeric(10, 2) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'USD',
  one_time boolean NOT NULL DEFAULT false,
  duration_hours integer,
  daily_entry_limit integer,
  chart_access boolean NOT NULL DEFAULT false,
  is_recommended boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.iea_access_plans (
  code, name, description, price_usd, currency, one_time,
  duration_hours, daily_entry_limit, chart_access, is_recommended, sort_order
)
VALUES
  (
    'free_trial',
    'Free Trial',
    '24 hours of full access. No payment required.',
    0, 'USD', false, 24, NULL, true, false, 1
  ),
  (
    'starter',
    'Starter',
    '$499 one-time payment. 3 trade entries per day. Does not include live charts and market analysis.',
    499, 'USD', true, NULL, 3, false, false, 2
  ),
  (
    'unlimited',
    'Unlimited',
    '$999 one-time payment. Unlimited trade entries. Every feature, including live charts and full market analysis.',
    999, 'USD', true, NULL, NULL, true, true, 3
  )
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  price_usd = EXCLUDED.price_usd,
  currency = EXCLUDED.currency,
  one_time = EXCLUDED.one_time,
  duration_hours = EXCLUDED.duration_hours,
  daily_entry_limit = EXCLUDED.daily_entry_limit,
  chart_access = EXCLUDED.chart_access,
  is_recommended = EXCLUDED.is_recommended,
  sort_order = EXCLUDED.sort_order,
  updated_at = now();

-- One entitlement row per user (also guarantees one free trial per account).
CREATE TABLE IF NOT EXISTS public.iea_user_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_code text NOT NULL REFERENCES public.iea_access_plans(code),
  status text NOT NULL CHECK (status IN ('trialing', 'active', 'expired', 'pending_payment', 'cancelled')),
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  activated_at timestamptz,
  payment_reference text,
  amount numeric(10, 2),
  currency text NOT NULL DEFAULT 'USD',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.iea_plan_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_code text NOT NULL CHECK (plan_code IN ('starter', 'unlimited')),
  amount numeric(10, 2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'USDT',
  payment_method text NOT NULL DEFAULT 'usdt_trc20',
  network text NOT NULL DEFAULT 'TRON (TRC20)',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'failed')),
  reference text NOT NULL,
  verified_at timestamptz,
  verified_by text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS iea_plan_payments_reference_uidx
  ON public.iea_plan_payments (lower(trim(reference)));

CREATE INDEX IF NOT EXISTS iea_plan_payments_user_idx
  ON public.iea_plan_payments (user_id, created_at DESC);

-- Daily UTC trade entry counter per user.
CREATE TABLE IF NOT EXISTS public.iea_daily_entry_usage (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'UTC')::date),
  entries_count integer NOT NULL DEFAULT 0 CHECK (entries_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, usage_date)
);

-- Enable Row Level Security on every new table.
ALTER TABLE public.iea_access_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.iea_user_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.iea_plan_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.iea_daily_entry_usage ENABLE ROW LEVEL SECURITY;

-- Plans catalog is publicly readable (read-only).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'iea_access_plans' AND policyname = 'iea_access_plans_read_all'
  ) THEN
    CREATE POLICY iea_access_plans_read_all ON public.iea_access_plans
      FOR SELECT TO anon, authenticated USING (true);
  END IF;
END $$;

-- Users can only read their own entitlement, payment, and usage rows.
-- All writes are restricted strictly to SECURITY DEFINER functions or service_role.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'iea_user_entitlements' AND policyname = 'iea_user_entitlements_select_own'
  ) THEN
    CREATE POLICY iea_user_entitlements_select_own ON public.iea_user_entitlements
      FOR SELECT TO authenticated USING (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'iea_plan_payments' AND policyname = 'iea_plan_payments_select_own'
  ) THEN
    CREATE POLICY iea_plan_payments_select_own ON public.iea_plan_payments
      FOR SELECT TO authenticated USING (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'iea_daily_entry_usage' AND policyname = 'iea_daily_entry_usage_select_own'
  ) THEN
    CREATE POLICY iea_daily_entry_usage_select_own ON public.iea_daily_entry_usage
      FOR SELECT TO authenticated USING (auth.uid() = user_id);
  END IF;
END $$;

-- Revoke direct write privileges from client roles as defense-in-depth.
REVOKE INSERT, UPDATE, DELETE ON public.iea_access_plans FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.iea_user_entitlements FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.iea_plan_payments FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.iea_daily_entry_usage FROM anon, authenticated;
GRANT SELECT ON public.iea_access_plans TO anon, authenticated;
GRANT SELECT ON public.iea_user_entitlements TO authenticated;
GRANT SELECT ON public.iea_plan_payments TO authenticated;
GRANT SELECT ON public.iea_daily_entry_usage TO authenticated;
