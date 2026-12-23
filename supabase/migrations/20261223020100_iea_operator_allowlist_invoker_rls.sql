-- Keep the operator allowlist private and evaluate membership as the caller.
ALTER TABLE private.iea_operator_allowlist ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS iea_operator_allowlist_select_self ON private.iea_operator_allowlist;
CREATE POLICY iea_operator_allowlist_select_self
ON private.iea_operator_allowlist
FOR SELECT TO authenticated
USING (user_id = auth.uid());

GRANT USAGE ON SCHEMA private TO authenticated;
GRANT SELECT ON TABLE private.iea_operator_allowlist TO authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE private.iea_operator_allowlist FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_iea_operator()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public, private
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM private.iea_operator_allowlist
    WHERE user_id = auth.uid()
  );
$$;
REVOKE ALL ON FUNCTION public.is_iea_operator() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_iea_operator() TO authenticated;

DROP POLICY IF EXISTS "Users delete own bot commands" ON public.bot_commands;
DROP POLICY IF EXISTS "Users read own bot commands" ON public.bot_commands;
DROP POLICY IF EXISTS "Users update own bot commands" ON public.bot_commands;
DROP POLICY IF EXISTS iea_operator_select_bot_commands ON public.bot_commands;
DROP POLICY IF EXISTS iea_operator_update_bot_commands ON public.bot_commands;
DROP POLICY IF EXISTS iea_operator_delete_bot_commands ON public.bot_commands;

CREATE POLICY iea_operator_select_bot_commands
ON public.bot_commands FOR SELECT TO authenticated
USING (user_id = (auth.uid())::text AND public.is_iea_operator());

CREATE POLICY iea_operator_update_bot_commands
ON public.bot_commands FOR UPDATE TO authenticated
USING (user_id = (auth.uid())::text AND public.is_iea_operator())
WITH CHECK (user_id = (auth.uid())::text AND public.is_iea_operator());

CREATE POLICY iea_operator_delete_bot_commands
ON public.bot_commands FOR DELETE TO authenticated
USING (user_id = (auth.uid())::text AND public.is_iea_operator());
