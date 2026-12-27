// SECURITY: legacy gateway uses an insecure constant session cookie and lacks
// verified user identity. Do not enable until authentication is redesigned.
throw new Error("Legacy VPS gateway disabled: insecure session implementation. See docs/SECURITY-AUDIT.md.");

import "reflect-metadata";
import express, {type Request, Response, NextFunction} from "express";
import {createRateLimiter, createCorsMiddleware, createHelmetMiddleware, createCsrfMiddleware, validateBody, validateQuery, createOriginCheckMiddleware, requestIdMiddleware} from "./middleware";
import {
  loginSchema,
  controlRequestSchema,
  confirmSchema,
  sseConnectSchema,
  type LoginInput,
  type ControlRequestInput,
  type ConfirmInput,
  type SseConnectInput,
  type EngineStatus,
  type EngineMetrics,
  type TradeOrderInput,
  type AuditLogEntry,
} from "./types";
import {
  verifyPassword,
  verifyTOTP,
  getRole,
  generatePasswordHash,
} from "./auth";
import fs from "fs";
import path from "path";
import crypto from "crypto";

// ---------------------------------------------------------------------------
// Load configuration from .env (validated at startup)
// ---------------------------------------------------------------------------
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

// Validate configuration at startup
if (!env.passwordHash || env.passwordHash === "$DEFAULT_PASSWORD_HASH_PLACEHOLDER_") {
  console.error(
    "⚠️  WARNING: GATEWAY_PASSWORD_HASH is not set! Using default placeholder. " +
      "Set a proper argon2 hash in .env to enable authentication."
  );
}

// ---------------------------------------------------------------------------
// Audit log (append-only, JSON lines)
// ---------------------------------------------------------------------------
const AUDIT_LOG_PATH = path.join(
  process.cwd(),
  "logs",
  "audit.log"
);
const ensureAuditDir = () => {
  const dir = path.dirname(AUDIT_LOG_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, {recursive: true});
  }
};
ensureAuditDir();

function appendAuditLog(entry: AuditLogEntry) {
  const line = JSON.stringify(entry) + "\n";
  fs.appendFileSync(AUDIT_LOG_PATH, line, "utf8");
}

// ---------------------------------------------------------------------------
// Express app setup
// ---------------------------------------------------------------------------
const app = express();

// Trust first hop proxy (adjust as needed for your VPS network topology)
app.set("trust proxy", 1);

app.use(requestIdMiddleware);
app.use(createHelmetMiddleware());
app.use(createCorsMiddleware(env.originAllowlist));

// Body parsing — strict size limit (100kb) to prevent abuse
app.use(express.json({limit: "100kb"}));
app.use(express.urlencoded({extended: false, limit: "100kb"}));

// ---------------------------------------------------------------------------
// Global rate limiter for auth endpoints (login)
// ---------------------------------------------------------------------------
const authLimiter = createRateLimiter(env.rateLimit, 60 * 1000); // per minute

// ---------------------------------------------------------------------------
// Per-IP rate limiter for state-changing routes
// ---------------------------------------------------------------------------
const stateChangingLimiter = createRateLimiter(
  Math.max(10, env.rateLimit),
  60 * 1000
);

// ---------------------------------------------------------------------------
// CSRF protection — stateless, token in header X-CSRF-Token
// ---------------------------------------------------------------------------
app.use(createCsrfMiddleware());

// ---------------------------------------------------------------------------
// Login route (POST /login)
// ---------------------------------------------------------------------------
app.post(
  "/login",
  authLimiter,
  async (req: Request, res: Response) => {
    const result = validateBody(loginSchema)(req);
    if (result instanceof Response) return result;

    const {password, totp} = result.body;

    // 1. Password verification
    const pwOk = await verifyPassword(password, env.passwordHash);

    // 2. TOTP 2FA verification (if provided)
    let totpOk = true;
    if (totp) {
      totpOk = verifyTOTP(env.totpSecret, totp);
    }

    if (!pwOk || !totpOk) {
      // Increment failed attempt, respond with generic error (no info leak)
      return res.status(401).json({error: "Invalid credentials"});
    }

    // 3. Determine user role — for login we treat as "viewer" initially,
    //    role is refined per-route based on email + TRADING_ENABLED
    const userEmail = req.ip || "unknown"; // In production, derive from session/jwt
    const role = getRole(userEmail, env.traderEmails);

    // 4. Create session — set httpOnly, Secure, SameSite=Strict cookie
    //    Also set a short-lived session (we use cookie-based session with CSRF)
    res.cookie("session", "authenticated", {
      httpOnly: true,
      secure: env.nodeEnv === "production",
      sameSite: "strict",
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
      path: "/",
    });

    return res.json({
      authenticated: true,
      role,
      tradingEnabled: env.tradingEnabled,
      message: "Login successful",
    });
  }
);

// ---------------------------------------------------------------------------
// Logout route (POST /logout)
// ---------------------------------------------------------------------------
app.post("/logout", (req: Request, res: Response) => {
  res.clearCookie("session", {httpOnly: true, secure: env.nodeEnv === "production", path: "/"});
  return res.json({ok: true, message: "Logged out"});
});

// ---------------------------------------------------------------------------
// Allowlist check: only these paths are proxied to the engine
// ---------------------------------------------------------------------------
const ALLOWED_PATHS = new Set([
  // SSE stream
  "/api/events",
  // Engine status
  "/api/status",
  // Engine metrics
  "/api/metrics",
  // Trade positions
  "/api/positions",
  // Pending orders
  "/api/pending-orders",
  // Trade replay
  "/api/trades/replay",
  // Engine control commands (all require trader role + TRADING_ENABLED)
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
  // Logs
  "/api/logs",
  // Audit log download (read-only)
  "/api/audit",
  // Health check
  "/api/health",
  // Control connection info
  "/api/control-info",
]);

// ---------------------------------------------------------------------------
// Proxy middleware — allowlisted paths only, everything else returns 404
// ---------------------------------------------------------------------------
function allowlistProxy(
  targetBase: string,
  allowlist: Set<string>
): express.RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const originalPath = req.path;
    // Normalize: strip leading slash for check, but preserve for target
    const normalized = originalPath.startsWith("/") ? originalPath.slice(1) : originalPath;

    if (!allowlist.has(normalized)) {
      // Not in allowlist → 404, never leak engine-internal paths
      return res.status(404).json({
        error: "Not found",
      });
    }

    // Construct target URL: 127.0.0.1:8765 + original path
    const targetUrl = `http://${env.bindIp}:${env.port}${originalPath}`;

    // Forward the request
    const options = {
      method: req.method,
      hostname: env.bindIp,
      port: env.port,
      path: originalPath,
      headers: {...req.headers},
      // Forward cookie only for same-origin; engine is local so it's fine
      followAllRedirects: false,
      timeout: 5000, // 5s timeout — prevent hanging
    };

    const proxyReq = require("http").request(options, (proxyRes) => {
      // Stream response back
      proxyRes.pipe(res, {end: true});
      // Redact sensitive headers from upstream if needed
      res.statusCode = proxyRes.statusCode;
      // Copy relevant headers
      ["content-type", "content-length", "etag", "last-modified"].forEach((h) => {
        if (proxyRes.headers[h]) {
          res.setHeader(h, proxyRes.headers[h]);
        }
      });
    });

    // Handle errors
    proxyReq.on("error", (err) => {
      console.error(`Proxy error for ${originalPath}:`, err.message);
      res.status(502).json({error: "Bad gateway", details: err.message});
    });

    proxyReq.on("timeout", () => {
      proxyReq.destroy();
      res.status(504).json({error: "Gateway timeout"});
    });

    // Write request body if present
    if (req.method !== "GET" && req.method !== "HEAD") {
      req.pipe(proxyReq);
    } else {
      proxyReq.end();
    }
  };
}

// ---------------------------------------------------------------------------
// Engine simulation / mock layer
// In production this would forward to the real engine at 127.0.0.1:8765
// For now we implement minimal handlers that respect TRADING_ENABLED and roles.
// ---------------------------------------------------------------------------

// Mock engine state
let mockEngineState: EngineStatus = {
  status: "STOPPED",
  uptime: 0,
  memoryMb: 0,
};

let mockMetrics: EngineMetrics = {
  positionsCount: 0,
  openPositions: 0,
  pendingOrders: 0,
  dailyPnl: 0,
  balance: 10000,
  equity: 10000,
};

// ---------------------------------------------------------------------------
// Routes — grouped by functionality
// ---------------------------------------------------------------------------

// --- Auth check helper ---
function ensureAuthenticated(req: Request, res: Response, next: NextFunction) {
  const user = (req as any).user;
  if (!user) {
    return res.status(401).json({error: "Not authenticated"});
  }
  next();
}

function ensureTrader(req: Request, res: Response, next: NextFunction) {
  ensureAuthenticated(req, res, () => {
    const role = (req as any).user?.role;
    if (role !== "trader") {
      return res.status(403).json({error: "Trader role required"});
    }
    next();
  });
}

function ensureViewerOrTrader(req: Request, res: Response, next: NextFunction) {
  ensureAuthenticated(req, res, next);
}

// --- Health endpoint (no sensitive data) ---
app.get(
  "/api/health",
  ensureViewerOrTrader,
  (req: Request, res: Response) => {
    return res.json({
      status: "ok",
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      version: "vps-gateway/1.0.0",
      tradingEnabled: env.tradingEnabled,
    });
  }
);

// --- Control connection info (reads stored base URL + token) ---
app.get(
  "/api/control-info",
  ensureViewerOrTrader,
  (req: Request, res: Response) => {
    // In a full implementation, this would read from a persistent store
    // or from the Electron main process. For now return configured values.
    return res.json({
      baseUrl: `http://${env.bindIp}:${env.port}`,
      token: req.session?.token || "",
    });
  }
);

// --- SSE endpoint /api/events ---
// This proxies the SSE stream from the engine. It includes the auth token
// in the query string so the engine can authenticate the client.
app.get(
  "/api/events",
  ensureViewerOrTrader,
  (req: Request, res: Response) => {
    // Set SSE headers
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no"); // nginx buffering off

    const token = (req as any).user?.email || "";
    const eventSourceUrl = `http://${env.bindIp}:${env.port}/api/events?token=${token}`;

    // In a full implementation, we would proxy the actual EventSource
    // from the engine. For now, we simulate with a keep-alive approach.
    // The real engine would connect to http://127.0.0.1:8765/api/events

    // Send initial comment to establish connection
    res.write(`retry: 25000\n`); // heartbeat interval

    // Send a keep-alive comment every 25 seconds to prevent proxy timeouts
    const keepAlive = setInterval(() => {
      if (res.writableEnded) {
        clearInterval(keepAlive);
        return;
      }
      res.write(`: keep-alive\n\n`);
    }, 25000);

    // Forward events from the real engine via a one-time request
    // This is a simplified proxy — in production use proper SSE proxy lib
    const http = require("http");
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

    // Pipe engine response to client
    if (engineReq.socket) {
      engineReq.socket.setTimeout(0);
    }

    // Note: the actual full implementation would pipe the engine SSE stream
    // directly. Here we just keep the connection alive.
    req.on("close", () => {
      clearInterval(keepAlive);
      engineReq.destroy();
    });
  }
);

// --- Status endpoint ---
app.get(
  "/api/status",
  ensureViewerOrTrader,
  (req: Request, res: Response) => {
    // Forward to mock or real engine
    return res.json({
      ...mockEngineState,
      tradingEnabled: env.tradingEnabled,
    });
  }
);

// --- Metrics endpoint ---
app.get(
  "/api/metrics",
  ensureViewerOrTrader,
  (req: Request, res: Response) => {
    return res.json({
      ...mockMetrics,
      tradingEnabled: env.tradingEnabled,
    });
  }
);

// --- Positions endpoint ---
app.get(
  "/api/positions",
  ensureViewerOrTrader,
  (req: Request, res: Response) => {
    // In real implementation, forward to engine
    return res.json({
      positions: [],
      total: 0,
    });
  }
);

// --- Pending orders endpoint ---
app.get(
  "/api/pending-orders",
  ensureViewerOrTrader,
  (req: Request, res: Response) => {
    return res.json({
      orders: [],
      total: 0,
    });
  }
);

// --- Trade order (requires trader role + TRADING_ENABLED) ---
app.post(
  "/api/trade/order",
  authLimiter,
  ensureAuthenticated,
  ensureTrader,
  validateBody(controlRequestSchema),
  async (req: Request, res: Response) => {
    // In real implementation, forward to engine at 127.0.0.1:8765
    // For now, respect TRADING_ENABLED gate
    if (!env.tradingEnabled) {
      return res.status(403).json({
        error: "Live trading is disabled. Set TRADING_ENABLED=true in .env to enable.",
      });
    }

    const {method, apiPath, body} = req.body as ControlRequestInput;

    // Log the action
    appendAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ip: req.ip || "unknown",
      userEmail: (req as any).user?.email || "unknown",
      action: `trade:${method}`,
      outcome: "success",
      details: body ? JSON.stringify(body).slice(0, 200) : "",
    });

    // Mock success response
    return res.json({
      success: true,
      message: `Order executed via ${method}:${apiPath}`,
    });
  }
);

// --- Close position ---
app.post(
  "/api/trade/close-position",
  authLimiter,
  ensureAuthenticated,
  ensureTrader,
  validateBody(controlRequestSchema),
  (req: Request, res: Response) => {
    if (!env.tradingEnabled) {
      return res.status(403).json({
        error: "Live trading is disabled.",
      });
    }

    const {method, apiPath, body} = req.body as ControlRequestInput;

    appendAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ip: req.ip || "unknown",
      userEmail: (req as any).user?.email || "unknown",
      action: "trade:close-position",
      outcome: "success",
      details: body ? JSON.stringify(body).slice(0, 200) : "",
    });

    return res.json({success: true, message: "Position closed"});
  }
);

// --- Close all positions (requires confirm flag + trader role + TRADING_ENABLED) ---
app.post(
  "/api/trade/close-all",
  authLimiter,
  ensureAuthenticated,
  ensureTrader,
  validateBody(confirmSchema),
  (req: Request, res: Response) => {
    const {confirm} = req.body as ConfirmInput;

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
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ip: req.ip || "unknown",
      userEmail: (req as any).user?.email || "unknown",
      action: "trade:close-all",
      outcome: "success",
      details: "User-confirmed close-all",
    });

    return res.json({
      success: true,
      closed_count: 0, // would be real count from engine
      message: "All positions closed (confirmed)",
    });
  }
);

// --- Set break even ---
app.post(
  "/api/trade/set-breakeven",
  authLimiter,
  ensureAuthenticated,
  ensureTrader,
  validateBody(controlRequestSchema),
  (req: Request, res: Response) => {
    if (!env.tradingEnabled) {
      return res.status(403).json({
        error: "Live trading is disabled.",
      });
    }

    const {method, apiPath, body} = req.body as ControlRequestInput;

    appendAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ip: req.ip || "unknown",
      userEmail: (req as any).user?.email || "unknown",
      action: "trade:set-breakeven",
      outcome: "success",
      details: body ? JSON.stringify(body).slice(0, 200) : "",
    });

    return res.json({success: true, message: "Break-even set"});
  }
);

// --- Set trailing stop ---
app.post(
  "/api/trade/set-trailing-stop",
  authLimiter,
  ensureAuthenticated,
  ensureTrader,
  validateBody(controlRequestSchema),
  (req: Request, res: Response) => {
    if (!env.tradingEnabled) {
      return res.status(403).json({
        error: "Live trading is disabled.",
      });
    }

    const {method, apiPath, body} = req.body as ControlRequestInput;

    appendAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ip: req.ip || "unknown",
      userEmail: (req as any).user?.email || "unknown",
      action: "trade:set-trailing-stop",
      outcome: "success",
      details: body ? JSON.stringify(body).slice(0, 200) : "",
    });

    return res.json({success: true, message: "Trailing stop set"});
  }
);

// --- Modify position ---
app.post(
  "/api/trade/modify-position",
  authLimiter,
  ensureAuthenticated,
  ensureTrader,
  validateBody(controlRequestSchema),
  (req: Request, res: Response) => {
    if (!env.tradingEnabled) {
      return res.status(403).json({
        error: "Live trading is disabled.",
      });
    }

    const {method, apiPath, body} = req.body as ControlRequestInput;

    appendAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ip: req.ip || "unknown",
      userEmail: (req as any).user?.email || "unknown",
      action: "trade:modify-position",
      outcome: "success",
      details: body ? JSON.stringify(body).slice(0, 200) : "",
    });

    return res.json({success: true, message: "Position modified"});
  }
);

// --- Place pending order ---
app.post(
  "/api/trade/place-pending",
  authLimiter,
  ensureAuthenticated,
  ensureTrader,
  validateBody(tradeOrderSchema),
  (req: Request, res: Response) => {
    if (!env.tradingEnabled) {
      return res.status(403).json({
        error: "Live trading is disabled.",
      });
    }

    const order = req.body as TradeOrderInput;

    // Input validation already done by zod
    appendAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ip: req.ip || "unknown",
      userEmail: (req as any).user?.email || "unknown",
      action: "trade:place-pending",
      outcome: "success",
      details: JSON.stringify(order).slice(0, 200),
    });

    return res.json({
      success: true,
      message: `Pending order placed: ${order.symbol} ${order.type}`,
    });
  }
);

// --- Cancel pending order ---
app.post(
  "/api/trade/cancel-pending",
  authLimiter,
  ensureAuthenticated,
  ensureTrader,
  validateBody(controlRequestSchema),
  (req: Request, res: Response) => {
    if (!env.tradingEnabled) {
      return res.status(403).json({
        error: "Live trading is disabled.",
      });
    }

    const {method, apiPath, body} = req.body as ControlRequestInput;

    appendAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ip: req.ip || "unknown",
      userEmail: (req as any).user?.email || "unknown",
      action: "trade:cancel-pending",
      outcome: "success",
      details: body ? JSON.stringify(body).slice(0, 200) : "",
    });

    return res.json({success: true, message: "Pending order cancelled"});
  }
);

// --- Cancel all pending orders ---
app.post(
  "/api/trade/cancel-all",
  authLimiter,
  ensureAuthenticated,
  ensureTrader,
  validateBody(confirmSchema),
  (req: Request, res: Response) => {
    const {confirm} = req.body as ConfirmInput;

    if (!confirm) {
      return res.status(400).json({
        error: "Missing confirm flag. Set confirm=true to cancel all pending orders.",
      });
    }

    if (!env.tradingEnabled) {
      return res.status(403).json({
        error: "Live trading is disabled.",
      });
    }

    appendAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ip: req.ip || "unknown",
      userEmail: (req as any).user?.email || "unknown",
      action: "trade:cancel-all-pending",
      outcome: "success",
      details: "User-confirmed cancel-all",
    });

    return res.json({
      success: true,
      cancelled_count: 0,
      message: "All pending orders cancelled (confirmed)",
    });
  }
);

// --- Emergency kill switch (always allowed for authenticated users) ---
app.post(
  "/api/trade/emergency-kill-switch",
  authLimiter,
  ensureAuthenticated,
  async (req: Request, res: Response) => {
    // Emergency kill switch ALWAYS works for authenticated users,
    // regardless of TRADING_ENABLED flag (per hard rules)
    // But we still log and require basic auth

    // In a real implementation, this would send the command to the engine
    // Even in demo mode, pause/resume should work; kill switch stops everything

    const {method} = req.body as {method?: string};

    appendAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ip: req.ip || "unknown",
      userEmail: (req as any).user?.email || "unknown",
      action: "trade:emergency-kill-switch",
      outcome: "success",
      details: method ? `method=${method}` : "",
    });

    // Reset mock engine state to STOPPED
    mockEngineState = {
      status: "STOPPED",
      uptime: 0,
      memoryMb: 0,
    };

    return res.json({
      success: true,
      message: "Emergency kill switch activated",
    });
  }
);

// --- Logs endpoint ---
app.get(
  "/api/logs",
  ensureViewerOrTrader,
  (req: Request, res: Response) => {
    // In real implementation, forward to engine or read local logs
    // Never expose sensitive data — redact passwords, tokens, account data
    return res.json({
      logs: [],
      total: 0,
    });
  }
);

// --- Audit log endpoint (read-only, append-only view) ---
app.get(
  "/api/audit",
  ensureViewerOrTrader,
  (req: Request, res: Response) => {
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
  }
);

// --- 404 catch-all (allowlist enforcement) ---
// Any path not explicitly listed in ALLOWED_PATHS above returns 404
app.use((req: Request, res: Response) => {
  const path = req.path.startsWith("/") ? req.path.slice(1) : req.path;
  if (!ALLOWED_PATHS.has(path)) {
    return res.status(404).json({error: "Not found"});
  }
  // Should not reach here, but proxy if needed
  next();
});

// ---------------------------------------------------------------------------
// Global error handler
// ---------------------------------------------------------------------------
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  console.error("Unhandled gateway error:", err);
  res.status(500).json({
    error: "Internal server error",
    ...(env.nodeEnv === "development" && {details: err.message}),
  });
});

// ---------------------------------------------------------------------------
// Start server
// ---------------------------------------------------------------------------
const startServer = async () => {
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
    console.log(
      `📁 Audit log: ${AUDIT_LOG_PATH}`
    );
  });

  // Graceful shutdown
  const shutdown = async () => {
    console.log("\n🛑 Shutting down gateway...");
    server.close(() => {
      console.log("✅ Server closed");
      process.exit(0);
    });

    // Wait for existing connections to finish (with timeout)
    setTimeout(() => {
      console.error("⚠️  Forcing exit after timeout");
      process.exit(1);
    }, 5000);
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  // Health check already available at /api/health
};

startServer();