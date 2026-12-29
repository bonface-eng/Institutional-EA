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

test("central API permits authenticated GET and POST operations through exact frontend origins", async () => {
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
    assert.equal(res.headers["access-control-allow-methods"], "GET, POST, OPTIONS");
    assert.match(res.headers["access-control-allow-headers"], /Authorization, Content-Type/);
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

test("account ownership supports documented legacy schema without accepting inactive or foreign rows", () => {
  const rows = [
    {id:"a",user_id:"u",account_status:"synced",broker:"Broker",broker_server:"Server",account_currency:"EUR",last_sync:"now"},
    {id:"b",user_id:"other",account_status:"synced"},
    {id:"c",user_id:"u",account_status:"error"},
    {id:"d",user_id:"u",is_active:false,account_status:"synced"},
    {id:"e",user_id:"u",is_active:true}
  ];
  const accounts = __testables.filterOwnedActiveAccounts(rows,"u");
  assert.deepEqual(accounts.map(a=>a.id),["a","e"]);
  assert.equal(accounts[0].broker_name,"Broker");
  assert.equal(accounts[0].server_name,"Server");
  assert.equal(accounts[0].currency,"EUR");
  assert.equal(accounts[0].last_synced_at,"now");
});

test("preflight allows browser cache directives without allowing arbitrary origins", async () => {
  const res=makeResponse();
  await handler({method:"OPTIONS",url:"/api/market/candles",headers:{
    origin:"https://www.institutionalea.com",
    "access-control-request-method":"GET",
    "access-control-request-headers":"authorization,cache-control,pragma"
  }},res);
  assert.equal(res.statusCode,204);
  assert.equal(res.headers["access-control-allow-origin"],"https://www.institutionalea.com");
  assert.match(res.headers["access-control-allow-headers"],/Cache-Control/i);
  assert.match(res.headers["access-control-allow-headers"],/Pragma/i);
});
