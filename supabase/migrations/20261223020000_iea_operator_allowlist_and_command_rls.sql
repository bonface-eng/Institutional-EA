-- Server-side operator allowlist for Institutional EA control-plane access.
-- This is deliberately separate from editable profile/user metadata and subscription entitlements.
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
REVOKE ALL ON SCHEMA private FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS private.iea_operator_allowlist (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  note text NOT NULL DEFAULT 'Institutional EA operator'
);
ALTER TABLE private.iea_operator_allowlist ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.iea_operator_allowlist FROM PUBLIC, anon, authenticated;

INSERT INTO private.iea_operator_allowlist (user_id, note)
VALUES ('3bd74c87-d3b9-44dc-9f98-dcabfcf2e5fe', 'Primary Institutional EA operator')
ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.is_iea_operator()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM private.iea_operator_allowlist
    WHERE user_id = auth.uid()
  );
$$;
REVOKE ALL ON FUNCTION public.is_iea_operator() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_iea_operator() TO authenticated;

DROP POLICY IF EXISTS "Users insert own bot commands" ON public.bot_commands;
DROP POLICY IF EXISTS iea_operator_insert_bot_commands ON public.bot_commands;
CREATE POLICY iea_operator_insert_bot_commands
ON public.bot_commands
FOR INSERT
TO authenticated
WITH CHECK (
  user_id = (auth.uid())::text
  AND public.is_iea_operator()
);
