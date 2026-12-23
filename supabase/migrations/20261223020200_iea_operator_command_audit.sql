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

DROP POLICY IF EXISTS iea_operator_audit_insert_own ON public.iea_operator_command_audit;
CREATE POLICY iea_operator_audit_insert_own
ON public.iea_operator_command_audit
FOR INSERT TO authenticated
WITH CHECK (
  user_id = auth.uid()
  AND public.is_iea_operator()
  AND action IN ('start', 'stop', 'pause', 'resume')
  AND event_type IN ('REQUESTED', 'RESULT')
  AND result_status IN ('REQUESTED', 'SUCCESS', 'FAILED')
);

GRANT SELECT, INSERT ON TABLE public.iea_operator_command_audit TO authenticated;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.iea_operator_command_audit FROM PUBLIC, anon, authenticated;
