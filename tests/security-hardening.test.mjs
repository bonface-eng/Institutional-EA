import test from "node:test";
import assert from "node:assert/strict";
import handler, { __testables as t } from "../api/[...path].js";
import {spawnSync} from "node:child_process";

test("bounded JSON rejects oversized and malformed upstream responses", async () => {
  assert.deepEqual(await t.readBoundedJson(new Response('{"ok":true}'), 32), {ok:true});
  await assert.rejects(t.readBoundedJson(new Response("123456"), 3), /TOO_LARGE/);
  await assert.rejects(t.readBoundedJson(new Response("{}", {headers:{"content-length":"999"}}), 3), /TOO_LARGE/);
  await assert.rejects(t.readBoundedJson(new Response("not json")));
});
test("central API rejects unsupported methods and keeps every VPS control disabled before authentication", async () => {
  for (const [method,url,status] of [["PUT","/api/engine/start",405],["DELETE","/api/status",405],["GET","/api/status",401],["POST","/api/engine/start",503],["GET","/api/trade/order",404]]) {
    const res = {setHeader(){},end(body){this.body=body;}};
    await handler({method,url,headers:{host:"institutionalea.com"}},res);
    assert.equal(res.statusCode,status);
    if (method === "POST" && url === "/api/engine/start") {
      assert.equal(JSON.parse(res.body).error,"VPS_SERVICE_CONTROLS_DISABLED");
    }
  }
});
test("untrusted browser origins are denied", async () => {
  const res = {setHeader(){},end(){}};
  await handler({method:"GET",url:"/api/status",headers:{origin:"https://attacker.invalid"}},res);
  assert.equal(res.statusCode,403);
});
test("legacy gateway fails closed before loading dependencies", () => {
  const p = spawnSync(process.execPath,["vps-gateway/index.js"],{encoding:"utf8"});
  assert.notEqual(p.status,0);
  assert.match(p.stderr,/Legacy VPS gateway disabled/);
});
