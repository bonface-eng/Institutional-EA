import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const read=p=>readFile(new URL("../"+p,import.meta.url),"utf8");
const sql=await read("supabase/migrations/20261227200000_download_pins.sql");
const ui=await read("public/download-access.js");
test("PINs require server authorization, hashes, expiry and atomic redemption",()=>{
 assert.ok(sql.includes("IF NOT public.iea_download_is_admin()"));
 assert.ok(sql.includes("gen_random_bytes(12)"));
 assert.ok(sql.includes("extensions.digest(v_pin,'sha256')"));
 assert.ok(sql.includes("redeemed_by IS NULL AND expires_at>now()"));
 assert.ok(sql.includes("FOR UPDATE"));
 assert.ok(sql.includes("v_attempt.attempts >= 5"));
 assert.ok(sql.includes("email_confirmed_at IS NOT NULL"));
 assert.ok(sql.includes("REVOKE ALL ON public.iea_download_admins"));
});
test("legacy private storage remains protected; UI uses configured public releases after grant",()=>{
 assert.ok(sql.includes("AS RESTRICTIVE FOR SELECT"));
 assert.ok(sql.includes("public=false"));
 assert.ok(sql.includes("expires_at>now()"));
 assert.ok(ui.includes("grants.indexOf(k)<0"));
 assert.ok(ui.includes("/releases/download/Setup.exe/InstitutionalEA-Setup.exe"));
 assert.ok(ui.includes("/releases/download/apk/InstitutionalEA.apk"));
 assert.ok(!ui.includes("createSignedUrl"));
 assert.ok(ui.includes("status.admin===true"));
 assert.ok(ui.includes("__IEA_SUPABASE_CLIENT"));
 assert.ok(ui.includes("github.com/bonface-eng/Institutional-EA/releases/download/"));
});
