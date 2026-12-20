import { writeFile } from "node:fs/promises";

const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").trim();
const supabaseAnonKey = (process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "").trim();
const apiBase = (process.env.VITE_GATEWAY_API_BASE || process.env.GATEWAY_API_BASE || "").trim();

if ((supabaseUrl && !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl)) ||
    (supabaseAnonKey && !(supabaseAnonKey.startsWith("eyJ") || supabaseAnonKey.startsWith("sb_publishable_")) )) {
  throw new Error("Supabase deployment configuration is invalid. Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.");
}

const config = {
  apiBase: apiBase || undefined,
  supabase: supabaseUrl && supabaseAnonKey ? { url: supabaseUrl, anonKey: supabaseAnonKey } : null
};

await writeFile(
  new URL("../public/runtime-config.js", import.meta.url),
  "// Generated during the Vercel build. Do not place secrets in this file.\n" +
  "window.__IEA_CONFIG__ = " + JSON.stringify(config) + ";\n" +
  "window.__IEA_SUPABASE_CONFIG = window.__IEA_CONFIG__.supabase;\n",
  "utf8"
);

if (!config.supabase) {
  console.warn("Supabase environment variables are missing; public sign-in/sign-up will show a configuration error.");
}
console.log("Institutional EA static deployment configuration generated.");
