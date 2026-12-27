-- Run after 20261227200000_download_pins.sql in Supabase SQL Editor.
-- Account-bound, single-use four-digit codes. Admin allowlist is unchanged.
BEGIN;
CREATE TABLE IF NOT EXISTS public.iea_account_download_codes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 created_by uuid NOT NULL REFERENCES auth.users(id),
 platform text NOT NULL CHECK(platform IN ('windows','android','macos','ios')),
 code_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours',
 redeemed_at timestamptz,
 revoked_at timestamptz
);
ALTER TABLE public.iea_account_download_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.iea_account_download_codes FROM PUBLIC, anon, authenticated;
CREATE INDEX IF NOT EXISTS iea_account_codes_user_idx ON public.iea_account_download_codes(user_id,platform);
CREATE OR REPLACE FUNCTION public.iea_account_code_create(p_email text,p_platform text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid; c text; h text; v_id uuid;
BEGIN
 IF NOT public.iea_download_is_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
 IF p_platform IS NULL OR p_platform NOT IN ('windows','android','macos','ios') THEN RAISE EXCEPTION 'Invalid platform'; END IF;
 SELECT id INTO u FROM auth.users WHERE lower(email)=lower(trim(p_email)) AND email_confirmed_at IS NOT NULL;
 IF u IS NULL THEN RAISE EXCEPTION 'Confirmed account not found'; END IF;
 -- Serialize issuance for this account; invalidate previous unused codes.
 PERFORM pg_advisory_xact_lock(hashtextextended(u::text,0));
 UPDATE public.iea_account_download_codes SET revoked_at=now() WHERE user_id=u AND platform=p_platform AND redeemed_at IS NULL AND revoked_at IS NULL;
 c := lpad((('x'||encode(extensions.gen_random_bytes(4),'hex'))::bit(32)::bigint % 10000)::text,4,'0');
 h := extensions.crypt(c,extensions.gen_salt('bf',10));
 INSERT INTO public.iea_account_download_codes(user_id,created_by,platform,code_hash)
 VALUES(u,auth.uid(),p_platform,h) RETURNING id INTO v_id;
 RETURN jsonb_build_object('id',v_id,'pin',c,'platform',p_platform,'expires_at',now()+interval '24 hours');
END; $$;
CREATE OR REPLACE FUNCTION public.iea_account_code_redeem(p_pin text,p_platform text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid(); a public.iea_download_attempts%ROWTYPE; c public.iea_account_download_codes%ROWTYPE;
BEGIN
 IF u IS NULL OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=u AND email_confirmed_at IS NOT NULL) THEN
 RETURN jsonb_build_object('ok',false,'reason','sign_in_required'); END IF;
 INSERT INTO public.iea_download_attempts(user_id) VALUES(u) ON CONFLICT DO NOTHING;
 SELECT * INTO a FROM public.iea_download_attempts WHERE user_id=u FOR UPDATE;
 IF a.window_start < now()-interval '15 minutes' THEN
 UPDATE public.iea_download_attempts SET attempts=0,window_start=now() WHERE user_id=u; a.attempts:=0; END IF;
 IF a.attempts>=5 THEN RETURN jsonb_build_object('ok',false,'reason','rate_limited'); END IF;
 UPDATE public.iea_download_attempts SET attempts=attempts+1 WHERE user_id=u;
 IF p_pin IS NULL OR p_pin !~ '^[0-9]{4}$' OR p_platform IS NULL OR p_platform NOT IN ('windows','android','macos','ios') THEN
 RETURN jsonb_build_object('ok',false,'reason','invalid_pin'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(u::text,0));
 SELECT * INTO c FROM public.iea_account_download_codes WHERE user_id=u AND platform=p_platform
 AND redeemed_at IS NULL AND revoked_at IS NULL AND expires_at>now() ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
 IF c.id IS NULL THEN RETURN jsonb_build_object('ok',false,'reason','invalid_pin'); END IF;
 IF extensions.crypt(p_pin,c.code_hash)<>c.code_hash THEN RETURN jsonb_build_object('ok',false,'reason','invalid_pin'); END IF;
 UPDATE public.iea_account_download_codes SET redeemed_at=now() WHERE id=c.id;
 INSERT INTO public.iea_download_grants(user_id,platform,expires_at) VALUES(u,p_platform,now()+interval '24 hours')
 ON CONFLICT(user_id,platform) DO UPDATE SET expires_at=excluded.expires_at;
 RETURN jsonb_build_object('ok',true);
END; $$;
REVOKE ALL ON FUNCTION public.iea_account_code_create(text,text),public.iea_account_code_redeem(text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.iea_account_code_create(text,text),public.iea_account_code_redeem(text,text) TO authenticated;
COMMIT;
