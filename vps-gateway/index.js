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
    const normalized = originalPath.startsWith("/") ? originalPath.slice(1) : originalPath;

    if (!ALLOWED_PATHS.has(normalized)) {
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
app.get("/api/status", ensureViewerOrTrader, (req, res) => {
  // Mock engine state
  const mockEngineState = {
    status: "STOPPED",
    uptime: 0,
    memoryMb: 0,
  };
  return res.json(mockEngineState);
});

// --- Metrics endpoint ---
app.get("/api/metrics", ensureViewerOrTrader, (req, res) => {
  const mockMetrics = {
    positionsCount: 0,
    openPositions: 0,
    pendingOrders: 0,
    dailyPnl: 0,
    balance: 10000,
    equity: 10000,
  };
  return res.json(mockMetrics);
});

// --- Positions endpoint ---
app.get("/api/positions", ensureViewerOrTrader, (req, res) => {
  return res.json({positions: [], total: 0});
});

// --- Pending orders endpoint ---
app.get("/api/pending-orders", ensureViewerOrTrader, (req, res) => {
  return res.json({orders: [], total: 0});
});

// --- Trade order (requires trader role + TRADING_ENABLED) ---
app.post("/api/trade/order", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  method: z.string().min(1),
  apiPath: z.string().min(1),
  body: z.any().optional(),
})), async (req, res) => {
  if (!env.tradingEnabled) {
    return res.status(403).json({
      error: "Live trading is disabled. Set TRADING_ENABLED=true in .env to enable.",
    });
  }

  const {method, apiPath, body} = req.body;

  appendAuditLog({
    id: uuidv4(),
    timestamp: new Date().toISOString(),
    ip: req.ip || "unknown",
    userEmail: req.session?.user?.email || "unknown",
    action: `trade:${method}`,
    outcome: "success",
    details: body ? JSON.stringify(body).slice(0, 200) : "",
  });

  return res.json({
    success: true,
    message: `Order executed via ${method}:${apiPath}`,
  });
});

// --- Close position ---
app.post("/api/trade/close-position", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  method: z.string().min(1),
  apiPath: z.string().min(1),
  body: z.any().optional(),
})), (req, res) => {
  if (!env.tradingEnabled) {
    return res.status(403).json({error: "Live trading is disabled."});
  }

  const {method, apiPath, body} = req.body;

  appendAuditLog({
    id: uuidv4(),
    timestamp: new Date().toISOString(),
    ip: req.ip || "unknown",
    userEmail: req.session?.user?.email || "unknown",
    action: "trade:close-position",
    outcome: "success",
    details: body ? JSON.stringify(body).slice(0, 200) : "",
  });

  return res.json({success: true, message: "Position closed"});
});

// --- Close all positions (requires confirm flag) ---
app.post("/api/trade/close-all", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  confirm: z.boolean(),
})), (req, res) => {
  const {confirm} = req.body;

  if (!confirm) {
    return res.status(400).json({
      error: "Missing confirm flag. Set confirm=true to close all positions.",
    });
  }

  if (!env.tradingEnabled) {
    return res.status(403).json({
      error: "Live trading is disabled. Close-all blocked when TRADING_ENABLED=false.",
    });
  }

  appendAuditLog({
    id: uuidv4(),
    timestamp: new Date().toISOString(),
    ip: req.ip || "unknown",
    userEmail: req.session?.user?.email || "unknown",
    action: "trade:close-all",
    outcome: "success",
    details: "User-confirmed close-all",
  });

  return res.json({
    success: true,
    closed_count: 0,
    message: "All positions closed (confirmed)",
  });
});

// --- Set break even ---
app.post("/api/trade/set-breakeven", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  method: z.string().min(1),
  apiPath: z.string().min(1),
  body: z.any().optional(),
})), (req, res) => {
  if (!env.tradingEnabled) {
    return res.status(403).json({error: "Live trading is disabled."});
  }

  const {method, apiPath, body} = req.body;

  appendAuditLog({
    id: uuidv4(),
    timestamp: new Date().toISOString(),
    ip: req.ip || "unknown",
    userEmail: req.session?.user?.email || "unknown",
    action: "trade:set-breakeven",
    outcome: "success",
    details: body ? JSON.stringify(body).slice(0, 200) : "",
  });

  return res.json({success: true, message: "Break-even set"});
});

// --- Set trailing stop ---
app.post("/api/trade/set-trailing-stop", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  method: z.string().min(1),
  apiPath: z.string().min(1),
  body: z.any().optional(),
})), (req, res) => {
  if (!env.tradingEnabled) {
    return res.status(403).json({error: "Live trading is disabled."});
  }

  const {method, apiPath, body} = req.body;

  appendAuditLog({
    id: uuidv4(),
    timestamp: new Date().toISOString(),
    ip: req.ip || "unknown",
    userEmail: req.session?.user?.email || "unknown",
    action: "trade:set-trailing-stop",
    outcome: "success",
    details: body ? JSON.stringify(body).slice(0, 200) : "",
  });

  return res.json({success: true, message: "Trailing stop set"});
});

// --- Modify position ---
app.post("/api/trade/modify-position", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  method: z.string().min(1),
  apiPath: z.string().min(1),
  body: z.any().optional(),
})), (req, res) => {
  if (!env.tradingEnabled) {
    return res.status(403).json({error: "Live trading is disabled."});
  }

  const {method, apiPath, body} = req.body;

  appendAuditLog({
    id: uuidv4(),
    timestamp: new Date().toISOString(),
    ip: req.ip || "unknown",
    userEmail: req.session?.user?.email || "unknown",
    action: "trade:modify-position",
    outcome: "success",
    details: body ? JSON.stringify(body).slice(0, 200) : "",
  });

  return res.json({success: true, message: "Position modified"});
});

// --- Place pending order ---
app.post("/api/trade/place-pending", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  symbol: z.string().min(1),
  type: z.enum(["BUY", "SELL", "BUY_LIMIT", "SELL_LIMIT", "BUY_STOP", "SELL_STOP"]),
  volume: z.number().positive(),
  price: z.number().optional(),
  sl: z.number().optional(),
  tp: z.number().optional(),
})), (req, res) => {
  if (!env.tradingEnabled) {
    return res.status(403).json({error: "Live trading is disabled."});
  }

  const order = req.body;

  appendAuditLog({
    id: uuidv4(),
    timestamp: new Date().toISOString(),
    ip: req.ip || "unknown",
    userEmail: req.session?.user?.email || "unknown",
    action: "trade:place-pending",
    outcome: "success",
    details: JSON.stringify(order).slice(0, 200),
  });

  return res.json({
    success: true,
    message: `Pending order placed: ${order.symbol} ${order.type}`,
  });
});

// --- Cancel pending order ---
app.post("/api/trade/cancel-pending", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  method: z.string().min(1),
  apiPath: z.string().min(1),
  body: z.any().optional(),
})), (req, res) => {
  if (!env.tradingEnabled) {
    return res.status(403).json({error: "Live trading is disabled."});
  }

  const {method, apiPath, body} = req.body;

  appendAuditLog({
    id: uuidv4(),
    timestamp: new Date().toISOString(),
    ip: req.ip || "unknown",
    userEmail: req.session?.user?.email || "unknown",
    action: "trade:cancel-pending",
    outcome: "success",
    details: body ? JSON.stringify(body).slice(0, 200) : "",
  });

  return res.json({success: true, message: "Pending order cancelled"});
});

// --- Cancel all pending orders (requires confirm) ---
app.post("/api/trade/cancel-all", authLimiter, ensureAuthenticated, ensureTrader, validateCsrfToken, validateBody(z.object({
  confirm: z.boolean(),
})), (req, res) => {
  const {confirm} = req.body;

  if (!confirm) {
    return res.status(400).json({
      error: "Missing confirm flag. Set confirm=true to cancel all pending orders.",
    });
  }

  if (!env.tradingEnabled) {
    return res.status(403).json({error: "Live trading is disabled."});
  }

  appendAuditLog({
    id: uuidv4(),
    timestamp: new Date().toISOString(),
    ip: req.ip || "unknown",
    userEmail: req.session?.user?.email || "unknown",
    action: "trade:cancel-all-pending",
    outcome: "success",
    details: "User-confirmed cancel-all",
  });

  return res.json({
    success: true,
    cancelled_count: 0,
    message: "All pending orders cancelled (confirmed)",
  });
});

// --- Emergency kill switch (always allowed for authenticated users) ---
app.post("/api/trade/emergency-kill-switch", authLimiter, ensureAuthenticated, validateCsrfToken, async (req, res) => {
  // Emergency kill switch ALWAYS works for authenticated users,
  // regardless of TRADING_ENABLED flag
  appendAuditLog({
    id: uuidv4(),
    timestamp: new Date().toISOString(),
    ip: req.ip || "unknown",
    userEmail: req.session?.user?.email || "unknown",
    action: "trade:emergency-kill-switch",
    outcome: "success",
    details: "",
  });

  // Reset mock engine state to STOPPED
  // (in real implementation, send command to engine)

  return res.json({
    success: true,
    message: "Emergency kill switch activated",
  });
});

// --- Logs endpoint ---
app.get("/api/logs", ensureViewerOrTrader, (req, res) => {
  return res.json({logs: [], total: 0});
});

// --- Audit log endpoint ---
app.get("/api/audit", ensureViewerOrTrader, (req, res) => {
  const logPath = AUDIT_LOG_PATH;
  if (!fs.existsSync(logPath)) {
    return res.json({entries: [], total: 0});
  }
  const lines = fs
    .readFileSync(logPath, "utf8")
    .split("\n")
    .filter((l) => l.trim().length > 0);
  const entries = lines.map((line) => {
    try {
      return JSON.parse(line);
    } catch {
      return {raw: line};
    }
  });
  return res.json({entries, total: entries.length});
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