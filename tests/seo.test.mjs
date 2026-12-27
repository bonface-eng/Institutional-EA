import test from "node:test";
import assert from "node:assert/strict";
import {guides,origin,renderGuide,renderHub,writeSeo} from "../scripts/seo-build.mjs";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
test("guides have unique crawlable canonical URLs",()=>{
 assert.equal(new Set(guides.map(g=>g[0])).size,guides.length);
 for(const g of guides){assert.match(g[0],/^[a-z0-9-]+$/);assert.ok(renderGuide(g).includes(origin+"/learn/"+g[0]));assert.ok(renderHub().includes("/learn/"+g[0]));}
});
test("discovery files exclude private routes",async()=>{
 const d=await mkdtemp(join(tmpdir(),"iea-seo-"));
 try{await writeSeo(pathToFileURL(d+"/"));const xml=await readFile(join(d,"sitemap.xml"),"utf8");assert.ok(xml.includes(origin+"/learn"));assert.ok(!xml.includes("/dashboard"));assert.ok((await readFile(join(d,"robots.txt"),"utf8")).includes("Sitemap: "+origin+"/sitemap.xml"));}finally{await rm(d,{recursive:true,force:true});}
});
