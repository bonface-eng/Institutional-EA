import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const scene = await readFile(new URL("../public/landing-3d-scene.js", import.meta.url), "utf8");
const css = await readFile(new URL("../public/landing-3d-scene.css", import.meta.url), "utf8");

test("landing hero loads the progressive WebGL scene without removing its video fallback", () => {
  assert.match(html, /landing-3d-scene\.css\?v=/);
  assert.match(html, /landing-3d-scene\.js\?v=/);
  assert.match(html, /data-iea-hero-video/);
  assert.match(scene, /getContext\("webgl2"/);
  assert.match(scene, /webglcontextlost/);
  assert.match(scene, /requestAnimationFrame/);
  assert.match(scene, /prefers-reduced-motion/);
  assert.match(scene, /drawArraysInstanced/);
  assert.match(scene, /uShadow/);
  assert.match(scene, /uDepth/);
  assert.match(scene, /smoothstep\(0\.18,0\.55,linearDepth\)/);
  assert.match(scene, /iGlow/);
  assert.match(scene, /distribution = alpha2/);
  assert.match(scene, /metallic = 0\.38/);
  assert.match(scene, /geometryV/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /\.iea-hero-3d-canvas/);
});

test("the 3D scene script parses as browser JavaScript", () => {
  assert.doesNotThrow(() => new vm.Script(scene));
});
