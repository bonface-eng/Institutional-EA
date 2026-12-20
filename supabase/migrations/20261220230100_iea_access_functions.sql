-- Additive, idempotent SECURITY DEFINER RPC functions and restrictive chart RLS policies.
-- Server clock (now()) is always the single source of truth for trial expiry and UTC daily resets.

CREATE OR REPLACE FUNCTION public.has_iea_chart_access(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.iea_user_entitlements e
    JOIN public.iea_access_plans p ON p.code = e.plan_code
    WHERE e.user_id = p_user_id
      AND p.chart_access = true
      AND (
        (e.status = 'active' AND e.plan_code = 'unlimited')
        OR (e.status = 'trialing' AND e.trial_ends_at IS NOT NULL AND e.trial_ends_at > now())
      )
  );
$$;

REVOKE ALL ON FUNCTION public.has_iea_chart_access(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_iea_chart_access(uuid) TO authenticated, service_role;

-- Start the single 24-hour free trial per authenticated user using DB clock.
CREATE OR REPLACE FUNCTION public.start_iea_trial()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_confirmed timestamptz;
  v_existing public.iea_user_entitlements%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT email_confirmed_at INTO v_confirmed
  FROM auth.users
  WHERE id = v_uid;

  IF v_confirmed IS NULL THEN
    RETURN jsonb_build_object(
      'started', false,
      'reason', 'email_not_confirmed',
      'message', 'Please confirm your email address before starting your free trial.'
    );
  END IF;

  SELECT * INTO v_existing
  FROM public.iea_user_entitlements
  WHERE user_id = v_uid;

  IF FOUND THEN
    -- Never restart or extend an existing trial or overwrite a paid plan.
    RETURN public.get_iea_access() || jsonb_build_object('started', false, 'already_exists', true);
  END IF;

  INSERT INTO public.iea_user_entitlements (
    user_id, plan_code, status, trial_started_at, trial_ends_at, amount, currency
  )
  VALUES (
    v_uid, 'free_trial', 'trialing', now(), now() + interval '24 hours', 0, 'USD'
  )
  ON CONFLICT (user_id) DO NOTHING;

  RETURN public.get_iea_access() || jsonb_build_object('started', true);
END;
$$;

REVOKE ALL ON FUNCTION public.start_iea_trial() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_iea_trial() TO authenticated, service_role;

-- Return caller's effective access computed live against DB clock & UTC date.
CREATE OR REPLACE FUNCTION public.get_iea_access()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ent public.iea_user_entitlements%ROWTYPE;
  v_plan public.iea_access_plans%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'UTC')::date;
  v_reset_at timestamptz := (((now() AT TIME ZONE 'UTC')::date + 1)::timestamp AT TIME ZONE 'UTC');
  v_used integer := 0;
  v_effective_status text;
  v_seconds_remaining integer := 0;
  v_chart_access boolean := false;
  v_entries_remaining integer := NULL;
  v_can_enter boolean := false;
  v_pending public.iea_plan_payments%ROWTYPE;
  v_has_pending boolean := false;
  v_upgrade_amount numeric(10, 2) := 999;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'authenticated', false,
      'plan', NULL,
      'status', 'none',
      'chart_access', false,
      'daily_entry_limit', 0,
      'entries_used_today', 0,
      'entries_remaining_today', 0,
      'can_enter_trade', false,
      'seconds_remaining', 0,
      'resets_at_utc', v_reset_at
    );
  END IF;

  SELECT * INTO v_ent FROM public.iea_user_entitlements WHERE user_id = v_uid;

  SELECT * INTO v_pending
  FROM public.iea_plan_payments
  WHERE user_id = v_uid AND status = 'pending'
  ORDER BY created_at DESC
  LIMIT 1;
  v_has_pending := FOUND;

  IF NOT FOUND OR v_ent.id IS NULL THEN
    SELECT * INTO v_ent FROM public.iea_user_entitlements WHERE user_id = v_uid;
  END IF;

  IF v_ent.id IS NULL THEN
    RETURN jsonb_build_object(
      'authenticated', true,
      'plan', NULL,
      'status', CASE WHEN v_has_pending THEN 'pending_payment' ELSE 'none' END,
      'trial_started_at', NULL,
      'trial_ends_at', NULL,
      'activated_at', NULL,
      'seconds_remaining', 0,
      'chart_access', false,
      'daily_entry_limit', 0,
      'entries_used_today', 0,
      'entries_remaining_today', 0,
      'can_enter_trade', false,
      'resets_at_utc', v_reset_at,
      'has_pending_payment', v_has_pending,
      'pending_plan', CASE WHEN v_has_pending THEN v_pending.plan_code ELSE NULL END,
      'pending_reference', CASE WHEN v_has_pending THEN v_pending.reference ELSE NULL END,
      'pending_amount', CASE WHEN v_has_pending THEN v_pending.amount ELSE NULL END,
      'unlimited_upgrade_price', 999
    );
  END IF;

  SELECT * INTO v_plan FROM public.iea_access_plans WHERE code = v_ent.plan_code;

  SELECT COALESCE(entries_count, 0) INTO v_used
  FROM public.iea_daily_entry_usage
  WHERE user_id = v_uid AND usage_date = v_today;
  v_used := COALESCE(v_used, 0);

  IF v_ent.plan_code = 'free_trial' THEN
    IF v_ent.status = 'trialing' AND v_ent.trial_ends_at IS NOT NULL AND v_ent.trial_ends_at > now() THEN
      v_effective_status := 'trialing';
      v_seconds_remaining := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_ent.trial_ends_at - now())))::integer);
      v_chart_access := true;
      v_entries_remaining := NULL;
      v_can_enter := true;
    ELSE
      v_effective_status := 'expired';
      v_seconds_remaining := 0;
      v_chart_access := false;
      v_entries_remaining := 0;
      v_can_enter := false;
    END IF;
    v_upgrade_amount := 999;
  ELSIF v_ent.plan_code = 'starter' AND v_ent.status = 'active' THEN
    v_effective_status := 'active';
    v_chart_access := false;
    v_entries_remaining := GREATEST(0, COALESCE(v_plan.daily_entry_limit, 3) - v_used);
    v_can_enter := v_entries_remaining > 0;
    -- Starter users upgrade to Unlimited by paying the $500 difference.
    v_upgrade_amount := 500;
  ELSIF v_ent.plan_code = 'unlimited' AND v_ent.status = 'active' THEN
    v_effective_status := 'active';
    v_chart_access := true;
    v_entries_remaining := NULL;
    v_can_enter := true;
    v_upgrade_amount := 0;
  ELSE
    v_effective_status := v_ent.status;
    v_chart_access := false;
    v_entries_remaining := 0;
    v_can_enter := false;
    v_upgrade_amount := 999;
  END IF;

  RETURN jsonb_build_object(
    'authenticated', true,
    'plan', v_ent.plan_code,
    'plan_name', v_plan.name,
    'status', v_effective_status,
    'trial_started_at', v_ent.trial_started_at,
    'trial_ends_at', v_ent.trial_ends_at,
    'activated_at', v_ent.activated_at,
    'payment_reference', v_ent.payment_reference,
    'amount', v_ent.amount,
    'currency', v_ent.currency,
    'seconds_remaining', v_seconds_remaining,
    'chart_access', v_chart_access,
    'daily_entry_limit', CASE WHEN v_ent.plan_code = 'starter' THEN 3 ELSE NULL END,
    'entries_used_today', v_used,
    'entries_remaining_today', v_entries_remaining,
    'can_enter_trade', v_can_enter,
    'resets_at_utc', v_reset_at,
    'has_pending_payment', v_has_pending,
    'pending_plan', CASE WHEN v_has_pending THEN v_pending.plan_code ELSE NULL END,
    'pending_reference', CASE WHEN v_has_pending THEN v_pending.reference ELSE NULL END,
    'pending_amount', CASE WHEN v_has_pending THEN v_pending.amount ELSE NULL END,
    'unlimited_upgrade_price', v_upgrade_amount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_iea_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_iea_access() TO authenticated, service_role;

-- Atomic trade entry check & UTC daily counter increment.
CREATE OR REPLACE FUNCTION public.consume_iea_entry()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'UTC')::date;
  v_reset_at timestamptz := (((now() AT TIME ZONE 'UTC')::date + 1)::timestamp AT TIME ZONE 'UTC');
  v_ent public.iea_user_entitlements%ROWTYPE;
  v_used integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'unauthenticated',
      'message', 'Please sign in to open a trade.'
    );
  END IF;

  SELECT * INTO v_ent
  FROM public.iea_user_entitlements
  WHERE user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'no_active_plan',
      'message', 'Choose a plan to start opening trades.'
    );
  END IF;

  -- Check effective access first.
  IF v_ent.plan_code = 'free_trial' THEN
    IF v_ent.status <> 'trialing' OR v_ent.trial_ends_at IS NULL OR v_ent.trial_ends_at <= now() THEN
      RETURN jsonb_build_object(
        'allowed', false,
        'reason', 'trial_expired',
        'message', 'Your free trial has ended. Choose Starter or Unlimited to continue.',
        'resets_at_utc', v_reset_at
      );
    END IF;
  ELSIF v_ent.plan_code = 'starter' THEN
    IF v_ent.status <> 'active' THEN
      RETURN jsonb_build_object(
        'allowed', false,
        'reason', 'plan_inactive',
        'message', 'Your Starter plan is not active yet. Please wait for payment verification.'
      );
    END IF;
  ELSIF v_ent.plan_code = 'unlimited' THEN
    IF v_ent.status <> 'active' THEN
      RETURN jsonb_build_object(
        'allowed', false,
        'reason', 'plan_inactive',
        'message', 'Your Unlimited plan is not active yet. Please wait for payment verification.'
      );
    END IF;
  ELSE
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'plan_inactive',
      'message', 'Choose a plan to start opening trades.'
    );
  END IF;

  INSERT INTO public.iea_daily_entry_usage (user_id, usage_date, entries_count, updated_at)
  VALUES (v_uid, v_today, 0, now())
  ON CONFLICT (user_id, usage_date) DO NOTHING;

  SELECT entries_count INTO v_used
  FROM public.iea_daily_entry_usage
  WHERE user_id = v_uid AND usage_date = v_today
  FOR UPDATE;

  IF v_ent.plan_code = 'starter' AND v_used >= 3 THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'daily_limit_reached',
      'plan', v_ent.plan_code,
      'daily_entry_limit', 3,
      'entries_used_today', v_used,
      'entries_remaining_today', 0,
      'resets_at_utc', v_reset_at,
      'message', 'You have reached today''s entry limit. Your allowance resets at 00:00 UTC, or upgrade to Unlimited for no daily limits.'
    );
  END IF;

  UPDATE public.iea_daily_entry_usage
  SET entries_count = entries_count + 1, updated_at = now()
  WHERE user_id = v_uid AND usage_date = v_today
  RETURNING entries_count INTO v_used;

  RETURN jsonb_build_object(
    'allowed', true,
    'plan', v_ent.plan_code,
    'daily_entry_limit', CASE WHEN v_ent.plan_code = 'starter' THEN 3 ELSE NULL END,
    'entries_used_today', v_used,
    'entries_remaining_today', CASE WHEN v_ent.plan_code = 'starter' THEN GREATEST(0, 3 - v_used) ELSE NULL END,
    'resets_at_utc', v_reset_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.consume_iea_entry() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_iea_entry() TO authenticated, service_role;

-- Submit a pending manual/crypto payment reference. Never activates a plan from the client.
CREATE OR REPLACE FUNCTION public.submit_iea_payment(
  p_plan_code text,
  p_reference text,
  p_payment_method text DEFAULT 'usdt_trc20'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ref text := trim(COALESCE(p_reference, ''));
  v_ent public.iea_user_entitlements%ROWTYPE;
  v_amount numeric(10, 2);
  v_payment public.iea_plan_payments%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_plan_code NOT IN ('starter', 'unlimited') THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Please select either Starter or Unlimited.');
  END IF;

  IF length(v_ref) < 8 OR v_ref ~ '\s' THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Please enter a valid transaction reference with no spaces.');
  END IF;

  SELECT * INTO v_ent FROM public.iea_user_entitlements WHERE user_id = v_uid;

  IF p_plan_code = 'starter' THEN
    IF v_ent.plan_code = 'unlimited' AND v_ent.status = 'active' THEN
      RETURN jsonb_build_object('ok', false, 'message', 'You already have the Unlimited plan.');
    END IF;
    v_amount := 499;
  ELSE
    IF v_ent.plan_code = 'unlimited' AND v_ent.status = 'active' THEN
      RETURN jsonb_build_object('ok', false, 'message', 'You already have the Unlimited plan.');
    ELSIF v_ent.plan_code = 'starter' AND v_ent.status = 'active' THEN
      -- Starter → Unlimited upgrade pays the $500 difference.
      v_amount := 500;
    ELSE
      v_amount := 999;
    END IF;
  END IF;

  BEGIN
    INSERT INTO public.iea_plan_payments (
      user_id, plan_code, amount, currency, payment_method, network, status, reference
    )
    VALUES (
      v_uid, p_plan_code, v_amount, 'USDT', COALESCE(p_payment_method, 'usdt_trc20'), 'TRON (TRC20)', 'pending', v_ref
    )
    RETURNING * INTO v_payment;
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'message', 'This transaction reference has already been submitted.');
  END;

  RETURN jsonb_build_object(
    'ok', true,
    'payment_id', v_payment.id,
    'plan', v_payment.plan_code,
    'amount', v_payment.amount,
    'currency', v_payment.currency,
    'status', v_payment.status,
    'reference', v_payment.reference,
    'message', 'Thank you. We are confirming your payment and will activate your plan shortly.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_iea_payment(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_iea_payment(text, text, text) TO authenticated, service_role;

-- Server-only verification RPC (service_role exclusively).
CREATE OR REPLACE FUNCTION public.verify_iea_payment(
  p_payment_id uuid,
  p_approve boolean,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pay public.iea_plan_payments%ROWTYPE;
BEGIN
  SELECT * INTO v_pay
  FROM public.iea_plan_payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Payment record not found.');
  END IF;

  IF v_pay.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Payment has already been processed.', 'status', v_pay.status);
  END IF;

  IF NOT p_approve THEN
    UPDATE public.iea_plan_payments
    SET status = 'failed', verified_at = now(), verified_by = 'service_role', notes = p_notes, updated_at = now()
    WHERE id = p_payment_id;
    RETURN jsonb_build_object('ok', true, 'status', 'failed', 'payment_id', p_payment_id);
  END IF;

  UPDATE public.iea_plan_payments
  SET status = 'verified', verified_at = now(), verified_by = 'service_role', notes = p_notes, updated_at = now()
  WHERE id = p_payment_id;

  INSERT INTO public.iea_user_entitlements (
    user_id, plan_code, status, activated_at, payment_reference, amount, currency, updated_at
  )
  VALUES (
    v_pay.user_id, v_pay.plan_code, 'active', now(), v_pay.reference, v_pay.amount, v_pay.currency, now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    plan_code = EXCLUDED.plan_code,
    status = 'active',
    activated_at = now(),
    payment_reference = EXCLUDED.payment_reference,
    amount = EXCLUDED.amount,
    currency = EXCLUDED.currency,
    updated_at = now();

  RETURN jsonb_build_object(
    'ok', true,
    'status', 'verified',
    'user_id', v_pay.user_id,
    'plan', v_pay.plan_code,
    'amount', v_pay.amount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_iea_payment(uuid, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_iea_payment(uuid, boolean, text) TO service_role;

-- Entitlement-gated chart & analysis RPC (blocks Starter and expired users at the DB layer).
CREATE OR REPLACE FUNCTION public.get_iea_chart_data(
  p_symbol text DEFAULT 'XAUUSD',
  p_timeframe text DEFAULT 'M5'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_candles jsonb := '[]'::jsonb;
  v_signals jsonb := '[]'::jsonb;
  v_drawings jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.has_iea_chart_access(v_uid) THEN
    RAISE EXCEPTION 'Chart access requires an active Free Trial or Unlimited plan.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(c), '[]'::jsonb) INTO v_candles
  FROM (
    SELECT symbol, timeframe, candle_time, open, high, low, close, volume
    FROM public.market_candles
    WHERE symbol = p_symbol AND timeframe = p_timeframe
    ORDER BY candle_time DESC
    LIMIT 200
  ) c;

  SELECT COALESCE(jsonb_agg(s), '[]'::jsonb) INTO v_signals
  FROM (
    SELECT id, symbol_code, timeframe, signal_type, score, rating, details_json, created_at
    FROM public.signals
    WHERE symbol_code = p_symbol AND timeframe = p_timeframe
    ORDER BY created_at DESC
    LIMIT 50
  ) s;

  SELECT COALESCE(jsonb_agg(d), '[]'::jsonb) INTO v_drawings
  FROM (
    SELECT id, symbol, timeframe, drawing_type, points, style, updated_at
    FROM public.chart_drawings
    WHERE user_id = v_uid AND symbol = p_symbol AND timeframe = p_timeframe
    ORDER BY updated_at DESC
    LIMIT 100
  ) d;

  RETURN jsonb_build_object(
    'symbol', p_symbol,
    'timeframe', p_timeframe,
    'candles', v_candles,
    'signals', v_signals,
    'drawings', v_drawings
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_iea_chart_data(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_iea_chart_data(text, text) TO authenticated, service_role;

-- Additive RESTRICTIVE RLS policies on existing chart/signal tables with permissive SELECT policies.
-- Does NOT drop or modify any existing policy.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'chart_drawings' AND policyname = 'iea_require_chart_access_select'
  ) THEN
    CREATE POLICY iea_require_chart_access_select ON public.chart_drawings
      AS RESTRICTIVE FOR SELECT TO authenticated
      USING (public.has_iea_chart_access(auth.uid()));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'signal_logs' AND policyname = 'iea_require_chart_access_select'
  ) THEN
    CREATE POLICY iea_require_chart_access_select ON public.signal_logs
      AS RESTRICTIVE FOR SELECT TO authenticated
      USING (public.has_iea_chart_access(auth.uid()));
  END IF;
END $$;
