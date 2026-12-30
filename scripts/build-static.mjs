import { existsSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";

// Load local .env.local / .env files without overriding existing process.env (e.g., Vercel env vars).
function loadLocalEnvFiles() {
  const candidates = [resolve(process.cwd(), ".env.local"), resolve(process.cwd(), ".env")];
  for (const filePath of candidates) {
    if (!existsSync(filePath)) continue;
    const lines = readFileSync(filePath, "utf8").split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
  }
}

loadLocalEnvFiles();

// Only read public, browser-safe configuration keys. Never touch SUPABASE_SECRET_KEY or DATABASE_URL.
const rawSupabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").trim();
const supabaseUrl = rawSupabaseUrl.replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
const supabaseAnonKey = (
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  ""
).trim();
// The browser talks only to the central first-party API hostname. VPS credentials remain server-only.
const rawApiBase = (process.env.VITE_API_BASE || "https://api.institutionalea.com").trim();
let apiBase;
try {
  const parsedApiBase = new URL(rawApiBase);
  if (parsedApiBase.protocol !== "https:" && parsedApiBase.hostname !== "localhost") {
    throw new Error("VITE_API_BASE must use HTTPS outside localhost.");
  }
  apiBase = parsedApiBase.origin;
} catch {
  throw new Error("VITE_API_BASE must be a valid absolute HTTPS API URL.");
}

// Do not publish a production site with a broken sign-in/sign-up experience.
// Local development may still build without credentials so contributors can work on the shell.
if (process.env.VERCEL === "1" && (!supabaseUrl || !supabaseAnonKey)) {
  throw new Error(
    "Production deployment is missing Supabase browser configuration. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) in Vercel for Production, then redeploy."
  );
}

if (process.env.VERCEL === "1" && process.env.VERCEL_ENV === "production") {
  const serverSupabaseUrl = String(process.env.SUPABASE_URL || "").trim().replace(/\\/+$/, "");
  const serverSupabaseKey = String(process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || "").trim();
  const vpsBase = String(process.env.VPS_ENGINE_BASE_URL || "").trim().replace(/\\/+$/, "");
  const vpsKey = String(process.env.VPS_ENGINE_API_KEY || "");
  let vpsOrigin = "";
  try { vpsOrigin = new URL(vpsBase).origin; } catch {}
  if (!serverSupabaseUrl || !/^https:\\/\\/[a-z0-9-]+\\.supabase\\.co$/i.test(serverSupabaseUrl) || !serverSupabaseKey) {
    throw new Error("Production API deployment requires server-only SUPABASE_URL and SUPABASE_ANON_KEY (or SUPABASE_PUBLISHABLE_KEY) in Vercel.");
  }
  if (vpsOrigin !== "https://mt5-api.institutionalea.com" || vpsKey.length < 32) {
    throw new Error("Production API deployment requires VPS_ENGINE_BASE_URL=https://mt5-api.institutionalea.com and a 32+ character server-only VPS_ENGINE_API_KEY in Vercel.");
  }
}

if (
  (supabaseUrl && !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl)) ||
  (supabaseAnonKey && !(supabaseAnonKey.startsWith("eyJ") || supabaseAnonKey.startsWith("sb_publishable_")))
) {
  throw new Error(
    "Supabase deployment configuration is invalid. Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY."
  );
}

// Guard against accidentally exposing a Supabase service_role or secret key in public config.
if (supabaseAnonKey && supabaseAnonKey.startsWith("eyJ")) {
  try {
    const payload = JSON.parse(Buffer.from(supabaseAnonKey.split(".")[1] || "", "base64url").toString("utf8"));
    if (payload && payload.role === "service_role") {
      throw new Error("Refusing to bundle a Supabase service_role key into public runtime-config.js.");
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes("service_role")) throw err;
  }
}
if (supabaseAnonKey && supabaseAnonKey.startsWith("sb_secret_")) {
  throw new Error("Refusing to bundle a Supabase secret key into public runtime-config.js.");
}

const config = {
  apiBase,
  supabase: supabaseUrl && supabaseAnonKey ? { url: supabaseUrl, anonKey: supabaseAnonKey } : null,
};

await writeFile(
  new URL("../public/runtime-config.js", import.meta.url),
  "// Generated during the Vercel build. Do not place secrets in this file.\n" +
    "window.__IEA_CONFIG__ = " + JSON.stringify(config) + ";\n" +
    "window.__IEA_SUPABASE_CONFIG = window.__IEA_CONFIG__.supabase;\n",
  "utf8"
);

if (!config.supabase) {
  console.warn(
    "Supabase environment variables are missing; public sign-in/sign-up will show a configuration error."
  );
}
console.log("Institutional EA static deployment configuration generated.");

// Publish a separate output directory so repeated builds never modify the source shell.
const { cp, rm } = await import("node:fs/promises");
const { fingerprintDashboardAssets } = await import("./fingerprint-dashboard-assets.mjs");
const output = new URL("../dist/", import.meta.url);
await rm(output, { recursive: true, force: true });
await cp(new URL("../public/", import.meta.url), output, { recursive: true });
await fingerprintDashboardAssets(output);

await import("./seo-build.mjs");
