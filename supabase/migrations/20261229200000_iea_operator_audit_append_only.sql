-- Server-managed, append-only operator command audit.
-- Browser-authenticated users may read their own operator audit entries but
-- cannot create, alter, or delete audit events. Only trusted server-side
-- service_role code may append entries. VPS service commands remain disabled
-- in the API until the EA safety prerequisites are independently approved.

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.iea_operator_allowlist (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  note text NOT NULL DEFAULT 'Institutional EA operator'
);

ALTER TABLE private.iea_operator_allowlist ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.iea_operator_allowlist FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT SELECT ON TABLE private.iea_operator_allowlist TO authenticated;

DROP POLICY IF EXISTS iea_operator_allowlist_select_self ON private.iea_operator_allowlist;
CREATE POLICY iea_operator_allowlist_select_self
ON private.iea_operator_allowlist
FOR SELECT TO authenticated
USING (user_id = auth.uid());

-- Initial operator entry carried forward from the existing draft PR #9.
INSERT INTO private.iea_operator_allowlist (user_id, note)
VALUES ('3bd74c87-d3b9-44dc-9f98-dcabfcf2e5fe', 'Primary Institutional EA operator')
ON CONFLICT (user_id) DO NOTHING;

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

CREATE TABLE IF NOT EXISTS public.iea_operator_command_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id text NOT NULL CHECK (length(account_id) BETWEEN 3 AND 80),
  action text NOT NULL CHECK (action IN ('start', 'stop', 'pause', 'resume')),
  event_type text NOT NULL CHECK (event_type IN ('REQUESTED', 'RESULT')),
  result_status text NOT NULL CHECK (result_status IN ('REQUESTED', 'SUCCESS', 'FAILED')),
  engine_state text,
  details text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT iea_operator_command_audit_request_event_unique UNIQUE (request_id, event_type)
);

ALTER TABLE public.iea_operator_command_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.iea_operator_command_audit FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS iea_operator_audit_select_own ON public.iea_operator_command_audit;
CREATE POLICY iea_operator_audit_select_own
ON public.iea_operator_command_audit
FOR SELECT TO authenticated
USING (user_id = auth.uid() AND public.is_iea_operator());

-- No INSERT policy exists for anon/authenticated. Audit rows are written only
-- by trusted server-side code using the server-only service_role credential.
REVOKE ALL ON TABLE public.iea_operator_command_audit FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.iea_operator_command_audit TO authenticated;
GRANT INSERT ON TABLE public.iea_operator_command_audit TO service_role;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
ON TABLE public.iea_operator_command_audit
FROM PUBLIC, anon, authenticated, service_role;
