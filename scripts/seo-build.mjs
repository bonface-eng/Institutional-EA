import {mkdir,writeFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
export const origin="https://www.institutionalea.com";
export const guides=[["forex-expert-advisors","What Is a Forex Expert Advisor?","An Expert Advisor (EA) is a program that runs in MetaTrader and can monitor markets or manage trades according to rules. Its behavior depends on its code, settings and broker environment. Automation does not guarantee profit. Test on a demo account and understand execution costs."],["automated-trading-risk","Risk Management in Automated Trading","Automated strategies can lose money. Position sizing, exposure limits and stop-loss rules can help manage risk, but gaps and slippage can exceed intended losses. Monitor drawdown and connectivity, and test emergency controls in a practice environment."],["mt5-trading-monitoring","Monitoring Automated Trading with MT5","Monitoring means checking open positions, pending orders, account equity and execution history. Compare the platform display with your broker account and investigate stale data or connection failures. A dashboard is not a substitute for broker-side controls."]];
const esc=s=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const link=g=>origin+"/learn/"+g[0];
const shell=(title,desc,url,body)=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} | Institutional EA</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${url}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}"><style>body{background:#080b12;color:#e2e8f0;font:1rem/1.65 system-ui;max-width:48rem;margin:auto;padding:2rem}a{color:#93c5fd}h1{line-height:1.2}</style></head><body><header><a href="/">Institutional EA</a> / <a href="/learn">Trading guides</a></header><main><h1>${esc(title)}</h1>${body}</main><footer><p>Trading involves risk. Past performance does not guarantee future results.</p><a href="/">Explore Institutional EA</a></footer></body></html>`;
export function renderGuide(g){return shell(g[1],g[2],link(g),`<p>${esc(g[2])}</p><p><a href="/learn">All guides</a></p>`);}
export function renderHub(){return shell("Trading guides","Educational guides to Expert Advisors, automated trading risk and MT5 monitoring.",origin+"/learn",`<ul>${guides.map(g=>`<li><a href="/learn/${g[0]}">${esc(g[1])}</a></li>`).join("")}</ul>`);}
export async function writeSeo(out){
 await mkdir(new URL("learn/",out),{recursive:true});
 await writeFile(new URL("learn/index.html",out),renderHub());
 for(const g of guides) await writeFile(new URL("learn/"+g[0]+".html",out),renderGuide(g));
 const urls=[origin+"/",origin+"/learn",...guides.map(link)];
 await writeFile(new URL("sitemap.xml",out),'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls.map(u=>"<url><loc>"+esc(u)+"</loc></url>").join("")+"</urlset>");
 await writeFile(new URL("robots.txt",out),"User-agent: *\nDisallow: /dashboard\nDisallow: /account\nDisallow: /billing\nDisallow: /settings\nDisallow: /auth/\nDisallow: /api/\nSitemap: "+origin+"/sitemap.xml\n");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) await writeSeo(new URL("../dist/",import.meta.url));
