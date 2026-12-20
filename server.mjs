// Zero-dependency static server for local dev. Serves ./public with SPA fallback.
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("./public", import.meta.url)));
const PORT = Number(process.env.PORT) || 5173;
const HOST = process.env.HOST || "localhost";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

async function resolveFile(urlPath) {
  let pathname = "/";
  try {
    pathname = decodeURIComponent(urlPath.split("?")[0]);
  } catch {
    return null;
  }
  // Never rewrite API or missing assets to the SPA shell.
  if (pathname.startsWith("/api/")) return null;

  const clean = normalize(pathname).replace(/^([/\\])+/, "");
  const file = resolve(join(ROOT, clean));
  if (file !== ROOT && !file.startsWith(ROOT + sep)) return null;

  try {
    const s = await stat(file);
    if (s.isFile()) return file;
    if (s.isDirectory()) return resolveFile(join(clean, "index.html"));
  } catch {}

  if (pathname.startsWith("/assets/")) return null;
  // SPA fallback for extensionless routes (not for missing files with an extension).
  return extname(clean) ? null : join(ROOT, "index.html");
}

http.createServer(async (req, res) => {
  const file = await resolveFile(req.url || "/");
  if (!file) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Not found");
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, {
      "Content-Type": TYPES[extname(file).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    res.end(body);
  } catch {
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Server error");
  }
}).listen(PORT, HOST, () => console.log(`\n  Institutional EA running at http://${HOST}:${PORT}\n  (Ctrl+C to stop)\n`));
