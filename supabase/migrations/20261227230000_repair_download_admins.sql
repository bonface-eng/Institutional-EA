-- Recovery migration: safe to re-run. Execute as postgres in Supabase SQL Editor.
-- Apply as postgres in Supabase SQL editor. See docs/DOWNLOAD-PINS.md.
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE TABLE IF NOT EXISTS public.iea_download_admins (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS public.iea_download_pins (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 pin_hash text NOT NULL UNIQUE, created_by uuid NOT NULL REFERENCES auth.users(id),
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
 redeemed_by uuid REFERENCES auth.users(id), redeemed_at timestamptz,
 platform text NOT NULL CHECK(platform IN ('windows','android','macos','ios'))
);
CREATE TABLE IF NOT EXISTS public.iea_download_grants (
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 platform text NOT NULL CHECK(platform IN ('windows','android','macos','ios')),
 expires_at timestamptz NOT NULL, PRIMARY KEY(user_id,platform)
);
CREATE TABLE IF NOT EXISTS public.iea_download_attempts (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 attempts integer NOT NULL DEFAULT 0, window_start timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.iea_download_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.iea_download_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.iea_download_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.iea_download_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.iea_download_admins, public.iea_download_pins, public.iea_download_grants, public.iea_download_attempts FROM anon, authenticated;
CREATE OR REPLACE FUNCTION public.iea_download_is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS
 (SELECT 1 FROM public.iea_download_admins WHERE user_id=auth.uid());
$$;
CREATE OR REPLACE FUNCTION public.iea_download_status() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT jsonb_build_object('admin',public.iea_download_is_admin(),'platforms',
 COALESCE((SELECT jsonb_agg(platform) FROM public.iea_download_grants
 WHERE user_id=auth.uid() AND expires_at>now()),'[]'::jsonb));
$$;
CREATE OR REPLACE FUNCTION public.iea_download_create_pin(p_platform text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_pin text; v_exp timestamptz := now()+interval '24 hours';
BEGIN
 IF NOT public.iea_download_is_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
 IF p_platform IS NULL OR p_platform NOT IN ('windows','android','macos','ios') THEN RAISE EXCEPTION 'Invalid platform'; END IF;
 v_pin := upper(encode(extensions.gen_random_bytes(12),'hex'));
 INSERT INTO public.iea_download_pins(pin_hash,created_by,expires_at,platform)
 VALUES(encode(extensions.digest(v_pin,'sha256'),'hex'),auth.uid(),v_exp,p_platform);
 RETURN jsonb_build_object('pin',v_pin,'expires_at',v_exp,'platform',p_platform);
END;
$$;
CREATE OR REPLACE FUNCTION public.iea_download_redeem(p_pin text, p_platform text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_uid uuid := auth.uid(); v_attempt public.iea_download_attempts%ROWTYPE; v_id uuid;
BEGIN
 IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id=v_uid AND email_confirmed_at IS NOT NULL) THEN
 RETURN jsonb_build_object('ok',false,'reason','sign_in_required'); END IF;
 INSERT INTO public.iea_download_attempts(user_id) VALUES(v_uid) ON CONFLICT DO NOTHING;
 SELECT * INTO v_attempt FROM public.iea_download_attempts WHERE user_id=v_uid FOR UPDATE;
 IF v_attempt.window_start < now()-interval '15 minutes' THEN
 UPDATE public.iea_download_attempts SET attempts=0,window_start=now() WHERE user_id=v_uid;
 v_attempt.attempts := 0;
 END IF;
 IF v_attempt.attempts >= 5 THEN RETURN jsonb_build_object('ok',false,'reason','rate_limited'); END IF;
 UPDATE public.iea_download_attempts SET attempts=attempts+1 WHERE user_id=v_uid;
 IF p_pin IS NULL OR p_pin !~ '^[A-F0-9]{24}$' OR p_platform IS NULL OR p_platform NOT IN ('windows','android','macos','ios') THEN
 RETURN jsonb_build_object('ok',false,'reason','invalid_pin'); END IF;
 UPDATE public.iea_download_pins SET redeemed_by=v_uid,redeemed_at=now()
 WHERE pin_hash=encode(extensions.digest(p_pin,'sha256'),'hex') AND platform=p_platform
 AND redeemed_by IS NULL AND expires_at>now() RETURNING id INTO v_id;
 IF v_id IS NULL THEN RETURN jsonb_build_object('ok',false,'reason','invalid_pin'); END IF;
 INSERT INTO public.iea_download_grants(user_id,platform,expires_at)
 VALUES(v_uid,p_platform,now()+interval '24 hours')
 ON CONFLICT(user_id,platform) DO UPDATE SET expires_at=excluded.expires_at;
 RETURN jsonb_build_object('ok',true);
END;
$$;
REVOKE ALL ON FUNCTION public.iea_download_is_admin(), public.iea_download_status(), public.iea_download_create_pin(text), public.iea_download_redeem(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.iea_download_is_admin(), public.iea_download_status(), public.iea_download_create_pin(text), public.iea_download_redeem(text,text) TO authenticated;
INSERT INTO storage.buckets(id,name,public) VALUES('iea-installers','iea-installers',false)
ON CONFLICT(id) DO UPDATE SET public=false;
CREATE OR REPLACE FUNCTION public.iea_download_can_read(p_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS (
 SELECT 1 FROM public.iea_download_grants WHERE user_id=auth.uid() AND expires_at>now()
 AND p_name = CASE platform WHEN 'windows' THEN 'windows/InstitutionalEA-Setup.exe'
 WHEN 'android' THEN 'android/InstitutionalEA.apk' WHEN 'macos' THEN 'macos/InstitutionalEA.dmg'
 WHEN 'ios' THEN 'ios/InstitutionalEA.ipa' END);
$$;
REVOKE ALL ON FUNCTION public.iea_download_can_read(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.iea_download_can_read(text) TO authenticated, anon;
DROP POLICY IF EXISTS iea_installer_read ON storage.objects;
CREATE POLICY iea_installer_read ON storage.objects FOR SELECT TO authenticated
 USING(bucket_id='iea-installers' AND public.iea_download_can_read(name));
DROP POLICY IF EXISTS iea_installer_restrict ON storage.objects;
CREATE POLICY iea_installer_restrict ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated, anon
 USING(bucket_id <> 'iea-installers' OR public.iea_download_can_read(name));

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

-- Explicit verified download administrators only.
INSERT INTO public.iea_download_admins(user_id)
SELECT id FROM auth.users WHERE lower(email) IN ('gackstoneb@gmail.com','bonfacewana3072@gmail.com') AND email_confirmed_at IS NOT NULL
ON CONFLICT (user_id) DO NOTHING;
