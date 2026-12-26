import test from "node:test";
import assert from "node:assert/strict";
import handler, { __testables } from "../api/[...path].js";

function makeResponse() {
  return {
    headers: {},
    statusCode: 200,
    body: undefined,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(value = "") { this.body = value; this.writableEnded = true; },
  };
}

test("central API permits both exact production frontend origins", () => {
  const previous = process.env.PUBLIC_APP_ORIGINS;
  process.env.PUBLIC_APP_ORIGINS = "https://www.institutionalea.com";
  try {
    assert.equal(__testables.originAllowed({ headers: { origin: "https://institutionalea.com" } }), true);
    assert.equal(__testables.originAllowed({ headers: { origin: "https://www.institutionalea.com" } }), true);
    assert.equal(__testables.originAllowed({ headers: { origin: "https://evil.institutionalea.com" } }), false);
    assert.equal(__testables.originAllowed({ headers: { origin: "http://institutionalea.com" } }), false);
  } finally {
    if (previous === undefined) delete process.env.PUBLIC_APP_ORIGINS;
    else process.env.PUBLIC_APP_ORIGINS = previous;
  }
});

test("central API answers permitted OPTIONS preflight without weakening read-only methods", async () => {
  const previous = process.env.PUBLIC_APP_ORIGINS;
  process.env.PUBLIC_APP_ORIGINS = "https://www.institutionalea.com";
  try {
    const req = {
      method: "OPTIONS",
      url: "/api/status",
      headers: {
        origin: "https://institutionalea.com",
        "access-control-request-method": "GET",
        "access-control-request-headers": "authorization,content-type",
      },
    };
    const res = makeResponse();
    await handler(req, res);
    assert.equal(res.statusCode, 204);
    assert.equal(res.headers["access-control-allow-origin"], "https://institutionalea.com");
    assert.equal(res.headers["access-control-allow-methods"], "GET, OPTIONS");
    assert.equal(res.headers["access-control-allow-headers"], "Authorization, Content-Type");
    assert.equal(res.headers["access-control-max-age"], "600");
    assert.equal(res.body, "");
  } finally {
    if (previous === undefined) delete process.env.PUBLIC_APP_ORIGINS;
    else process.env.PUBLIC_APP_ORIGINS = previous;
  }
});

test("central API rejects unapproved origins without an allow-origin header", async () => {
  const req = { method: "OPTIONS", url: "/api/status", headers: { origin: "https://attacker.example" } };
  const res = makeResponse();
  await handler(req, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.headers["access-control-allow-origin"], undefined);
});
