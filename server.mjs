// Zero-dependency static server for local dev. Serves ./public with SPA fallback.
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("./public", import.meta.url)));
const PORT = Number(process.env.PORT) || 5173;
const HOST = process.env.HOST || "localhost";

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
  ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff",
};

async function resolveFile(urlPath) {
  const clean = normalize(decodeURIComponent(urlPath.split("?")[0])).replace(/^([/\\])+/, "");
  const file = resolve(join(ROOT, clean));
  if (!file.startsWith(ROOT)) return null;
  try {
    const s = await stat(file);
    if (s.isFile()) return file;
    if (s.isDirectory()) return resolveFile(join(clean, "index.html"));
  } catch {}
  // SPA fallback for routes (not for missing files with an extension)
  return extname(clean) ? null : join(ROOT, "index.html");
}

http.createServer(async (req, res) => {
  const file = await resolveFile(req.url || "/");
  if (!file) { res.writeHead(404); return res.end("Not found"); }
  try {
    const body = await readFile(file);
    res.writeHead(200, {
      "Content-Type": TYPES[extname(file)] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    res.end(body);
  } catch { res.writeHead(500); res.end("Server error"); }
}).listen(PORT, HOST, () => console.log(`\n  Institutional EA running at http://${HOST}:${PORT}\n  (Ctrl+C to stop)\n`));
