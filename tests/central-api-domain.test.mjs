import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/[...path].js";

function responseRecorder() {
  return {
    statusCode: 0,
    headers: {},
    body: "",
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(value = "") { this.body = value; this.writableEnded = true; },
  };
}

test("central API accepts preflight only from the canonical public frontend", async () => {
  process.env.PUBLIC_APP_ORIGINS = "https://www.institutionalea.com";
  process.env.API_CANONICAL_HOST = "api.institutionalea.com";
  const res = responseRecorder();
  await handler({
    method: "OPTIONS",
    url: "/api/status",
    headers: {
      host: "api.institutionalea.com",
      origin: "https://www.institutionalea.com",
      "access-control-request-method": "GET",
    },
  }, res);

  assert.equal(res.statusCode, 204);
  assert.equal(res.headers["access-control-allow-origin"], "https://www.institutionalea.com");
  assert.equal(res.headers["access-control-allow-methods"], "GET, POST, OPTIONS");
  assert.match(res.headers["access-control-allow-headers"], /Authorization/);
  assert.equal(res.headers.vary, "Origin");
});

test("central API rejects unapproved browser origins", async () => {
  process.env.PUBLIC_APP_ORIGINS = "https://www.institutionalea.com";
  const res = responseRecorder();
  await handler({
    method: "GET",
    url: "/api/status",
    headers: {
      host: "api.institutionalea.com",
      origin: "https://attacker.example",
    },
  }, res);

  assert.equal(res.statusCode, 403);
  assert.equal(res.headers["access-control-allow-origin"], undefined);
  assert.deepEqual(JSON.parse(res.body), { error: "ORIGIN_NOT_ALLOWED" });
});

test("central API is restricted to its canonical hostname", async () => {
  process.env.PUBLIC_APP_ORIGINS = "https://www.institutionalea.com";
  process.env.API_CANONICAL_HOST = "api.institutionalea.com";
  const res = responseRecorder();
  await handler({
    method: "GET",
    url: "/api/status",
    headers: {
      host: "www.institutionalea.com",
      origin: "https://www.institutionalea.com",
    },
  }, res);

  assert.equal(res.statusCode, 421);
  assert.deepEqual(JSON.parse(res.body), { error: "API_HOST_MISMATCH" });
});
