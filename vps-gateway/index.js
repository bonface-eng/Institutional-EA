// SECURITY: legacy gateway uses an insecure constant session cookie and lacks
// verified user identity. Do not enable until authentication is redesigned.
throw new Error("Legacy VPS gateway disabled: insecure session implementation. See docs/SECURITY-AUDIT.md.");

const express = require("express");
const helmet = require("helmet");
const argon2 = require("argon2");
const speakeasy = require("speakeasy");
const z = require("zod");
const fs = require("fs");
const path = require("path");
const http = require("http");
const {
  createCorsMiddleware,
  createRateLimiter,
  redactSecrets,
  requestIdMiddleware,
  validateBody,
  validateQuery,
  createOriginCheckMiddleware,
  validateCsrfToken,
} = require("./middleware");

// Load configuration from .env (validated at startup)
const env = {
  passwordHash: process.env.GATEWAY_PASSWORD_HASH || "",
  totpSecret: process.env.GATEWAY_TOTP_SECRET || "",
  traderEmails: (process.env.GATEWAY_TRADER_EMAILS || "")
    .split(",")
    .map((e) => e.trim())
    .filter((e) => e.length > 0),
  tradingEnabled: process.env.TRADING_ENABLED === "true",
  bindIp: process.env.GATEWAY_BIND_IP || "127.0.0.1",
  port: parseInt(process.env.GATEWAY_PORT || "8765", 10),
  originAllowlist: (process.env.GATEWAY_ORIGIN_ALLOWLIST || "")
    .split(",")
    .map((o) => o.trim())
    .filter((o) => o.length > 0),
  rateLimit: parseInt(process.env.GATEWAY_RATE_LIMIT || "10", 10),
  lockoutDuration: parseInt(process.env.GATEWAY_LOCKOUT_DURATION || "300", 10),
  nodeEnv: process.env.NODE_ENV || "development",
};

// Validate required environment variables at startup
const REQUIRED_ENV_VARS = [
  "GATEWAY_PASSWORD_HASH",
  "GATEWAY_TOTP_SECRET",
  "GATEWAY_ORIGIN_ALLOWLIST",
];

for (const varName of REQUIRED_ENV_VARS) {
  if (!process.env[varName]) {
    console.error(`FATAL: Environment variable ${varName} is not set!`);
    process.exit(1);
  }
  if (process.env[varName].includes("YOUR_DOMAIN") || process.env[varName].includes("yourdomain.com")) {
    console.error(`FATAL: Environment variable ${varName} contains placeholder value. Replace with actual domain before starting.`);
    process.exit(1);
  }
}

// Validate origin allowlist contains at least one valid origin
const validOrigins = env.originAllowlist.filter(
  (o) => o !== "" && !o.includes("127.0.0.1:8765") && !o.includes("localhost")
);
if (validOrigins.length === 0 && env.nodeEnv === "production") {
  console.error(
    "FATAL: No valid production origins in GATEWAY_ORIGIN_ALLOWLIST. " +
      "Add your production domain (e.g., https://api.institutional-ea.yourdomain.com)"
  );
  process.exit(1);
}

// Validate configuration at startup
if (
  !env.passwordHash ||
  env.passwordHash === "$DEFAULT_PASSWORD_HASH_PLACEHOLDER_"
) {
  console.error(
    "WARNING: GATEWAY_PASSWORD_HASH is not set! Using default placeholder. " +
      "Set a proper argon2 hash in .env to enable authentication."
  );
}

// ---------------------------------------------------------------------------
// Audit log (append-only, JSON lines)
// ---------------------------------------------------------------------------
const AUDIT_LOG_PATH = path.join(process.cwd(), "logs", "audit.log");
const ensureAuditDir = () => {
  const dir = path.dirname(AUDIT_LOG_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, {recursive: true});
  }
};
ensureAuditDir();

function appendAuditLog(entry) {
  const line = JSON.stringify(entry) + "\n";
  fs.appendFileSync(AUDIT_LOG_PATH, line, "utf8");
}

// ---------------------------------------------------------------------------
// Express app setup
// ---------------------------------------------------------------------------
const app = express();
app.set("trust proxy", 1);

// Middleware
app.use(requestIdMiddleware);
app.use(helmet());
app.use(createCorsMiddleware(env.originAllowlist));
app.use(express.json({limit: "100kb"}));
app.use(express.urlencoded({extended: false, limit: "100kb"}));

// Rate limiter for auth endpoints
const authLimiter = createRateLimiter(env.rateLimit, 60 * 1000);

// ---------------------------------------------------------------------------
// Allowlist of paths proxyed to the engine at 127.0.0.1:8765
// ---------------------------------------------------------------------------
const ALLOWED_PATHS = new Set([
  "/api/events",
  "/api/status",
  "/api/metrics",
  "/api/positions",
  "/api/pending-orders",
  "/api/trades/replay",
  "/api/trade/order",
  "/api/trade/close-position",
  "/api/trade/close-all",
  "/api/trade/set-breakeven",
  "/api/trade/set-trailing-stop",
  "/api/trade/modify-position",
  "/api/trade/place-pending",
  "/api/trade/cancel-pending",
  "/api/trade/cancel-all",
  "/api/trade/emergency-kill-switch",
  "/api/logs",
  "/api/audit",
  "/api/health",
  "/api/control-info",
]);

// Helper: ensure authenticated
function ensureAuthenticated(req, res, next) {
  const user = (req.session && req.session.user) || (req.cookies && req.cookies.session);
  if (!user) {
    return res.status(401).json({error: "Not authenticated"});
  }
  next();
}

/// Helper: ensure trader role
function ensureTrader(req, res, next) {
  ensureAuthenticated(req, res, () => {
    const role = (req.user && req.user.role) || "viewer";
    if (role !== "trader") {
      return res.status(403).json({error: "Trader role required"});
    }
    next();
  });
}

/// Helper: ensure viewer or trader
function ensureViewerOrTrader(req, res, next) {
  ensureAuthenticated(req, res, next);
}

// ---------------------------------------------------------------------------
// Login route (POST /login)
// ---------------------------------------------------------------------------
app.post("/login", authLimiter, async (req, res) => {
  const {password, totp} = req.body;

  // 1. Password verification
  const pwOk = await argon2.verify(env.passwordHash, password);

  // 2. TOTP 2FA verification (if provided)
  let totpOk = true;
  if (totp) {
    totpOk = speakeasy.totp({
      secret: env.totpSecret,
      encoding: "base32",
      step: 30,
      token: totp,
    });
  }

  if (!pwOk || !totpOk) {
    return res.status(401).json({error: "Invalid credentials"});
  }

  // 3. Determine user role
  const userEmail = req.ip || "unknown";
  const role = getRole(userEmail, env.traderEmails);

  // 4. Set session cookie + CSRF token
  if (!req.session) {
    req.session = {};
  }
  req.session.user = {role, email: userEmail};
  // Set CSRF token in session for double-submit protection
  req.session.csrfToken = Math.random().toString(36).substring(2, 32);

  res.cookie("session", "authenticated", {
    httpOnly: true,
    secure: env.nodeEnv === "production",
    sameSite: "strict",
    maxAge: 24 * 60 * 60 * 1000,
    path: "/",
  });

  // Send CSRF token as response header so the client can store it
  res.setHeader("X-XSRF-Token", req.session.csrfToken);

  return res.json({
    authenticated: true,
    role,
    tradingEnabled: env.tradingEnabled,
    message: "Login successful",
  });
});

// ---------------------------------------------------------------------------
// Logout route (POST /logout)
// ---------------------------------------------------------------------------
app.post("/logout", (req, res) => {
  req.session = null;
  res.clearCookie("session", {httpOnly: true, secure: env.nodeEnv === "production", path: "/"});
  return res.json({ok: true, message: "Logged out"});
});

// ---------------------------------------------------------------------------
// Proxy middleware — allowlisted paths only
// ---------------------------------------------------------------------------
function allowlistProxy(originalPath) {
  return async (req, res, next) => {

    if (!ALLOWED_PATHS.has(originalPath)) {
      return res.status(404).json({error: "Not found"});
    }

    const targetUrl = `http://${env.bindIp}:${env.port}${originalPath}`;

    const options = {
      method: req.method,
      hostname: env.bindIp,
      port: env.port,
      path: originalPath,
      headers: {...req.headers},
      followAllRedirects: false,
      timeout: 5000,
    };

    const proxyReq = http.request(options, (proxyRes) => {
      proxyRes.pipe(res, {end: true});
      res.statusCode = proxyRes.statusCode;
      ["content-type", "content-length", "etag", "last-modified"].forEach((h) => {
        if (proxyRes.headers[h]) {
          res.setHeader(h, proxyRes.headers[h]);
        }
      });
    });

    proxyReq.on("error", (err) => {
      console.error(`Proxy error for ${originalPath}:`, err.message);
      res.status(502).json({error: "Bad gateway", details: err.message});
    });

    proxyReq.on("timeout", () => {
      proxyReq.destroy();
      res.status(504).json({error: "Gateway timeout"});
    });

    if (req.method !== "GET" && req.method !== "HEAD") {
      req.pipe(proxyReq);
    } else {
      proxyReq.end();
    }
  };
}

// ---------------------------------------------------------------------------
// Routes

// --- Health endpoint (no sensitive data) ---
app.get("/api/health", ensureViewerOrTrader, (req, res) => {
  return res.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    version: "vps-gateway/1.0.0",
    tradingEnabled: env.tradingEnabled,
  });
});

// --- Control connection info ---
app.get("/api/control-info", ensureViewerOrTrader, (req, res) => {
  return res.json({
    baseUrl: `http://${env.bindIp}:${env.port}`,
    token: req.session?.token || "",
  });
});

// --- SSE endpoint /api/events ---
app.get("/api/events", ensureViewerOrTrader, (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");

  const token = req.session?.user?.email || "";
  res.write(`retry: 25000\n`);

  const keepAlive = setInterval(() => {
    if (res.writableEnded) {
      clearInterval(keepAlive);
      return;
    }
    res.write(`: keep-alive\n\n`);
  }, 25000);

  // Forward SSE from engine
  const engineReq = http.get(
    {
      hostname: env.bindIp,
      port: env.port,
      path: "/api/events",
      headers: {"Authorization": `Bearer ${token}`},
    },
    (engineRes) => {
      engineRes.pipe(res, {end: false});
      engineRes.on("close", () => {
        clearInterval(keepAlive);
        res.end();
      });
      engineRes.on("error", () => {
        clearInterval(keepAlive);
        res.end();
      });
    }
  );

  engineReq.on("error", (e) => {
    console.error("Engine SSE error:", e.message);
    clearInterval(keepAlive);
    res.status(503).json({
      error: "Engine unreachable",
      details: "Could not connect to trading engine",
    });
  });

  req.on("close", () => {
    clearInterval(keepAlive);
    engineReq.destroy();
  });
});

// --- Status endpoint ---
app.get("/api/status", ensureViewerOrTrader, async (req, res) => {
  try {
    const engineRes = await fetch(`http://${env.bindIp}:${env.port}/api/status`, {
      method: "GET",
      headers: {"Authorization": `Bearer ${req.session?.user?.email || ""}`},
      timeout: 5000,
    });
    const status = await engineRes.json();
    return res.json(status);
  } catch (err) {
    console.error("Gateway: Engine status unreachable:", err.message);
    return res.status(503).json({
      error: "Engine unreachable",
      details: "Could not connect to trading engine",
    });
  }
});

// --- Metrics endpoint ---
app.get("/api/metrics", ensureViewerOrTrader, async (req, res) => {
  try {
    const engineRes = await fetch(`http://${env.bindIp}:${env.port}/api/metrics`, {
      method: "GET",
      headers: {"Authorization": `Bearer ${req.session?.user?.email || ""}`},
      timeout: 5000,
    });
    const metrics = await engineRes.json();
    return res.json(metrics);
  } catch (err) {
    console.error("Gateway: Engine metrics unreachable:", err.message);
    return res.status(503).json({
      error: "Engine unreachable",
      details: "Could not connect to trading engine",
    });
  }
});

// --- Positions endpoint ---
app.get("/api/positions", ensureViewerOrTrader, async (req, res) => {
  try {
    const engineRes = await fetch(`http://${env.bindIp}:${env.port}/api/positions`, {
      method: "GET",
      headers: {"Authorization": `Bearer ${req.session?.user?.email || ""}`},
      timeout: 5000,
    });
    const data = await engineRes.json();
    return res.json(data);
  } catch (err) {
    console.error("Gateway: Engine positions unreachable:", err.message);
    return res.status(503).json({
      error: "Engine unreachable",
      details: "Could not connect to trading engine",
    });
  }
});

// --- Pending orders endpoint ---
app.get("/api/pending-orders", ensureViewerOrTrader, async (req, res) => {
  try {
    const engineRes = await fetch(`http://${env.bindIp}:${env.port}/api/pending-orders`, {
      method: "GET",
      headers: {"Authorization": `Bearer ${req.session?.user?.email || ""}`},
      timeout: 5000,
    });
    const data = await engineRes.json();
    return res.json(data);
  } catch (err) {
    console.error("Engine pending-orders unreachable:", err.message);
    return res.status(503).json({
      error: "Engine unreachable",
      details: "Could not connect to trading engine",
    });
  }
});

// --- Trade order (forwards to engine API) ---
app.post("/api/trade/order", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  method: z.string().min(1),
  apiPath: z.string().min(1),
  body: z.any().optional(),
})), async (req, res) => {
  try {
    const targetUrl = `http://${env.bindIp}:${env.port}/api/trade/order`;
    const engineRes = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${req.session?.user?.email || ""}`,
      },
      body: JSON.stringify(req.body),
      timeout: 10000,
    });
    const result = await engineRes.json();
    return res.json(result);
  } catch (err) {
    console.error("Gateway: Trade order forwarding error:", err.message);
    return res.status(503).json({
      error: "Engine unreachable",
      details: "Could not connect to trading engine",
    });
  }
});

// --- Close position ---
app.post("/api/trade/close-position", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  method: z.string().min(1),
  apiPath: z.string().min(1),
  body: z.any().optional(),
})), async (req, res) => {
  try {
    const targetUrl = `http://${env.bindIp}:${env.port}/api/trade/close-position`;
    const engineRes = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${req.session?.user?.email || ""}`,
      },
      body: JSON.stringify(req.body),
      timeout: 10000,
    });
    const result = await engineRes.json();
    return res.json(result);
  } catch (err) {
    console.error("Gateway: Close position forwarding error:", err.message);
    return res.status(503).json({
      error: "Engine unreachable",
      details: "Could not connect to trading engine",
    });
  }
});

// --- Close all positions ---
app.post("/api/trade/close-all", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  confirm: z.boolean(),
})), async (req, res) => {
  try {
    const targetUrl = `http://${env.bindIp}:${env.port}/api/trade/close-all`;
    const engineRes = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${req.session?.user?.email || ""}`,
      },
      body: JSON.stringify(req.body),
      timeout: 10000,
    });
    const result = await engineRes.json();
    return res.json(result);
  } catch (err) {
    console.error("Gateway: Close-all forwarding error:", err.message);
    return res.status(503).json({
      error: "Engine unreachable",
      details: "Could not connect to trading engine",
    });
  }
});

// --- Set break even ---
app.post("/api/trade/set-breakeven", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  method: z.string().min(1),
  apiPath: z.string().min(1),
  body: z.any().optional(),
})), async (req, res) => {
  try {
    const targetUrl = `http://${env.bindIp}:${env.port}/api/trade/set-breakeven`;
    const engineRes = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${req.session?.user?.email || ""}`,
      },
      body: JSON.stringify(req.body),
      timeout: 10000,
    });
    const result = await engineRes.json();
    return res.json(result);
  } catch (err) {
    console.error("Gateway: Set break-even forwarding error:", err.message);
    return res.status(503).json({
      error: "Engine unreachable",
      details: "Could not connect to trading engine",
    });
  }
});

// --- Set trailing stop ---
app.post("/api/trade/set-trailing-stop", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  method: z.string().min(1),
  apiPath: z.string().min(1),
  body: z.any().optional(),
})), async (req, res) => {
  try {
    const targetUrl = `http://${env.bindIp}:${env.port}/api/trade/set-trailing-stop`;
    const engineRes = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${req.session?.user?.email || ""}`,
      },
      body: JSON.stringify(req.body),
      timeout: 10000,
    });
    const result = await engineRes.json();
    return res.json(result);
  } catch (err) {
    console.error("Gateway: Set trailing stop forwarding error:", err.message);
    return res.status(503).json({
      error: "Engine unreachable",
      details: "Could not connect to trading engine",
    });
  }
});

// --- Modify position ---
app.post("/api/trade/modify-position", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  method: z.string().min(1),
  apiPath: z.string().min(1),
  body: z.any().optional(),
})), async (req, res) => {
  try {
    const targetUrl = `http://${env.bindIp}:${env.port}/api/trade/modify-position`;
    const engineRes = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${req.session?.user?.email || ""}`,
      },
      body: JSON.stringify(req.body),
      timeout: 10000,
    });
    const result = await engineRes.json();
    return res.json(result);
  } catch (err) {
    console.error("Gateway: Modify position forwarding error:", err.message);
    return res.status(503).json({
      error: "Engine unreachable",
      details: "Could not connect to trading engine",
    });
  }
});

// --- Place pending order ---
app.post("/api/trade/place-pending", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  symbol: z.string().min(1),
  type: z.enum(["BUY", "SELL", "BUY_LIMIT", "SELL_LIMIT", "BUY_STOP", "SELL_STOP"]),
  volume: z.number().positive(),
  price: z.number().optional(),
  sl: z.number().optional(),
  tp: z.number().optional(),
})), async (req, res) => {
  try {
    const targetUrl = `http://${env.bindIp}:${env.port}/api/trade/place-pending`;
    const engineRes = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${req.session?.user?.email || ""}`,
      },
      body: JSON.stringify(req.body),
      timeout: 10000,
    });
    const result = await engineRes.json();
    return res.json(result);
  } catch (err) {
    console.error("Gateway: Place pending order forwarding error:", err.message);
    return res.status(503).json({
      error: "Engine unreachable",
      details: "Could not connect to trading engine",
    });
  }
});

// --- Cancel pending order ---
app.post("/api/trade/cancel-pending", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  method: z.string().min(1),
  apiPath: z.string().min(1),
  body: z.any().optional(),
})), async (req, res) => {
  try {
    const targetUrl = `http://${env.bindIp}:${env.port}/api/trade/cancel-pending`;
    const engineRes = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${req.session?.user?.email || ""}`,
      },
      body: JSON.stringify(req.body),
      timeout: 10000,
    });
    const result = await engineRes.json();
    return res.json(result);
  } catch (err) {
    console.error("Gateway: Cancel pending order forwarding error:", err.message);
    return res.status(503).json({
      error: "Engine unreachable",
      details: "Could not connect to trading engine",
    });
  }
});

// --- Cancel all pending orders ---
app.post("/api/trade/cancel-all", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  confirm: z.boolean(),
})), async (req, res) => {
  try {
    const targetUrl = `http://${env.bindIp}:${env.port}/api/trade/cancel-all`;
    const engineRes = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${req.session?.user?.email || ""}`,
      },
      body: JSON.stringify(req.body),
      timeout: 10000,
    });
    const result = await engineRes.json();
    return res.json(result);
  } catch (err) {
    console.error("Gateway: Cancel-all forwarding error:", err.message);
    return res.status(503).json({
      error: "Engine unreachable",
      details: "Could not connect to trading engine",
    });
  }
});

// --- Emergency kill switch (forwards to engine) ---
app.post("/api/trade/emergency-kill-switch", authLimiter, ensureAuthenticated, validateCsrfToken, async (req, res) => {
  try {
    const targetUrl = `http://${env.bindIp}:${env.port}/api/trade/emergency-kill-switch`;
    const engineRes = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${req.session?.user?.email || ""}`,
      },
      timeout: 10000,
    });
    const result = await engineRes.json();
    return res.json(result);
  } catch (err) {
    console.error("Gateway: Emergency kill switch forwarding error:", err.message);
    return res.status(503).json({
      error: "Engine unreachable",
      details: "Could not connect to trading engine",
    });
  }
});

// --- Logs endpoint ---
app.get("/api/logs", ensureViewerOrTrader, async (req, res) => {
  try {
    const engineRes = await fetch(`http://${env.bindIp}:${env.port}/api/logs`, {
      method: "GET",
      headers: {"Authorization": `Bearer ${req.session?.user?.email || ""}`},
      timeout: 5000,
    });
    const data = await engineRes.json();
    return res.json(data);
  } catch (err) {
    console.error("Engine logs unreachable:", err.message);
    return res.status(503).json({
      error: "Engine unreachable",
      details: "Could not connect to trading engine",
    });
  }
});

// --- Audit log endpoint ---
app.get("/api/audit", ensureViewerOrTrader, async (req, res) => {
  try {
    const engineRes = await fetch(`http://${env.bindIp}:${env.port}/api/audit`, {
      method: "GET",
      headers: {"Authorization": `Bearer ${req.session?.user?.email || ""}`},
      timeout: 5000,
    });
    const data = await engineRes.json();
    return res.json(data);
  } catch (err) {
    console.error("Engine audit unreachable:", err.message);
    return res.status(503).json({
      error: "Engine unreachable",
      details: "Could not connect to trading engine",
    });
  }
});

// ---------------------------------------------------------------------------
// 404 catch-all (allowlist enforcement)
// ---------------------------------------------------------------------------
app.use((req, res) => {
  const path = req.path.startsWith("/") ? req.path.slice(1) : req.path;
  if (!ALLOWED_PATHS.has(path)) {
    return res.status(404).json({error: "Not found"});
  }
  next();
});

// ---------------------------------------------------------------------------
// Global error handler
// ---------------------------------------------------------------------------
app.use((err, req, res, next) => {
  console.error("Unhandled gateway error:", err);
  res.status(500).json({
    error: "Internal server error",
    ...(env.nodeEnv === "development" && {details: err.message}),
  });
});

// ---------------------------------------------------------------------------
// Start server
// ---------------------------------------------------------------------------
const server = app.listen(env.port, env.bindIp, () => {
  console.log(`🚀 VPS Gateway running at http://${env.bindIp}:${env.port}`);
  console.log(`📝 Environment: ${env.nodeEnv}`);
  console.log(
    `🔐 Authentication: ${
      env.passwordHash && env.passwordHash !== "$DEFAULT_PASSWORD_HASH_PLACEHOLDER_"
        ? "enabled (argon2 + TOTP)"
        : "DISABLED — using placeholder hash"
    }`
  );
  console.log(
    `👥 Roles: trader emails = ${env.traderEmails.length > 0 ? env.traderEmails.join(", ") : "none (viewer-only)"}`
  );
  console.log(
    `🛡️  CORS allowlist: ${env.originAllowlist.length > 0 ? env.originAllowlist.join(", ") : "none"}`
  );
  console.log(
    `⚡ Trading enabled: ${env.tradingEnabled} (default: false — safe default)`
  );
  console.log(
    `🛠️  Allowlisted routes: ${Array.from(ALLOWED_PATHS).join(", ")}`
  );
  console.log(`📁 Audit log: ${AUDIT_LOG_PATH}`);
});

// Graceful shutdown
const shutdown = () => {
  console.log("\n🛑 Shutting down gateway...");
  server.close(() => {
    console.log("✅ Server closed");
    process.exit(0);
  });
  setTimeout(() => {
    console.error("⚠️  Forcing exit after timeout");
    process.exit(1);
  }, 5000);
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

console.log(`VPS Gateway starting at http://${env.bindIp}:${env.port}`);
console.log(`Trading enabled: ${env.tradingEnabled} (safe default: false)`);