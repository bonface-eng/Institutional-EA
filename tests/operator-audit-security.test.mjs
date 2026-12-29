
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const adapter = await readFile(
  new URL("../public/electron-api-web.js", import.meta.url),
  "utf8"
);

const migration = await readFile(
  new URL(
    "../supabase/migrations/20261229200000_iea_operator_audit_append_only.sql",
    import.meta.url
  ),
  "utf8"
);

test("operator audit is append-only and browser users cannot fabricate or alter events", () => {
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /FORCE ROW LEVEL SECURITY/);
  assert.match(migration, /FOR SELECT TO authenticated/);
  assert.match(
    migration,
    /user_id = auth\.uid\(\) AND public\.is_iea_operator\(\)/
  );
  assert.match(
    migration,
    /GRANT INSERT ON TABLE public\.iea_operator_command_audit TO service_role/
  );
  assert.match(
    migration,
    /REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER[\s\S]*FROM PUBLIC, anon, authenticated, service_role/
  );
  assert.doesNotMatch(migration, /FOR INSERT TO authenticated/);
  assert.doesNotMatch(
    migration,
    /GRANT INSERT ON TABLE public\.iea_operator_command_audit TO authenticated/
  );
});

test("operator allowlist is private and browser membership is read-only", () => {
  assert.match(migration, /CREATE SCHEMA IF NOT EXISTS private/);
  assert.match(
    migration,
    /CREATE TABLE IF NOT EXISTS private\.iea_operator_allowlist/
  );
  assert.match(migration, /SECURITY INVOKER/);
  assert.match(
    migration,
    /GRANT SELECT ON TABLE private\.iea_operator_allowlist TO authenticated/
  );
  assert.match(
    migration,
    /REVOKE ALL ON TABLE private\.iea_operator_allowlist FROM PUBLIC, anon, authenticated/
  );
});

test("browser adapter blocks all POST requests before requesting a session token", () => {
  assert.match(adapter, /if \(method === "POST"\)/);
  assert.match(adapter, /VPS_SERVICE_CONTROLS_DISABLED/);
  assert.match(
    adapter,
    /pending completion of the EA safety prerequisites/
  );
});
