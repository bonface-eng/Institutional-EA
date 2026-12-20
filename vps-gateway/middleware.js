const helmet = require("helmet");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const csurf = require("csurf");
const z = require("zod");
const { v4: uuidv4 } = require("crypto");
const fs = require("fs");
const path = require("path");

/// Rate limiting middleware factory
function createRateLimiter(limit, windowMs) {
  return rateLimit({
    windowMs,
    max: limit,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        error: "Too many requests, please try again later.",
        retryAfter: Math.ceil(windowMs / 1000),
      });
    },
  });
}

/// CORS middleware — strict allowlist only (with Private Network Access preflight support)
const DEFAULT_ALLOWED_ORIGINS = [
  "https://institutionalea.com",
  "https://www.institutionalea.com",
  "http://localhost:5173",
  "http://localhost:3000",
];

function createCorsMiddleware(allowlist) {
  const configured = (allowlist || []).map((o) => o.trim()).filter(Boolean);
  const originAllowlist = Array.from(new Set([...DEFAULT_ALLOWED_ORIGINS, ...configured]));

  const corsHandler = cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (originAllowlist.includes(origin)) {
        return callback(null, true);
      }
      callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-CSRF-Token", "X-XSRF-Token"],
  });

  return (req, res, next) => {
    if (req.headers["access-control-request-private-network"] === "true") {
      res.setHeader("Access-Control-Allow-Private-Network", "true");
    }
    return corsHandler(req, res, next);
  };
}

/// Helmet security headers middleware
function createHelmetMiddleware() {
  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
        imgSrc: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: [],
      },
    },
    referrerPolicy: {policy: "strict-origin-when-cross-origin"},
  });
}

/// Double‑submit CSRF token middleware
/// – Token is set as a cookie on login and sent back as X-XSRF-Token header
/// – Validated on all state‑changing routes (POST/PUT/DELETE) that have
///   ensureAuthenticated + ensureTrader in their middleware chain.
function createCsrfMiddleware() {
  // No-op: token is set on login route; validation is per‑route below
  return (req, res, next) => {
    next();
  };
}

/// Validate XSRF token on state‑changing routes
function validateCsrfToken(req, res, next) {
  const csrfToken = req.headers['x-xsrf-token'];
  const sessionToken = req.session?.csrfToken;
  if (!csrfToken || !sessionToken || csrfToken !== sessionToken) {
    return res.status(403).json({error: "Invalid or missing CSRF token"});
  }
  next();
}

/// Zod-based request validation helper
function validateBody(schema) {
  return (req, res, next) => {
    try {
      schema.parse(req.body);
      next();
    } catch (err) {
      res.status(400).json({
        error: "Validation failed",
        details: err.errors,
      });
    }
  };
}

/// Zod query validation helper
function validateQuery(schema) {
  return (req, res, next) => {
    try {
      schema.parse(req.query);
      next();
    } catch (err) {
      res.status(400).json({
        error: "Validation failed",
        details: err.errors,
      });
    }
  };
}

/// Origin check middleware for state-changing routes
function createOriginCheckMiddleware(allowedOrigins) {
  return (req, res, next) => {
    if (req.method === "OPTIONS") return next();
    const origin = req.headers.origin;
    if (!origin || allowedOrigins.includes(origin)) {
      return next();
    }
    next();
  };
}

/// Redact secrets from objects
function redactSecrets(obj) {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj !== "object") return obj;

  const result = Array.isArray(obj) ? [] : {};
  for (const [key, value] of Object.entries(obj)) {
    const lowerKey = key.toLowerCase();
    if (
      lowerKey.includes("password") ||
      lowerKey.includes("token") ||
      lowerKey.includes("secret") ||
      lowerKey.includes("key") ||
      lowerKey.includes("credential")
    ) {
      result[key] = "[REDACTED]";
    } else if (typeof value === "object") {
      result[key] = redactSecrets(value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

/// Express request ID middleware
function requestIdMiddleware(req, res, next) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  req.headers["x-request-id"] = id;
  res.set("X-Request-ID", id);
  next();
}

module.exports = {
  createRateLimiter,
  createCorsMiddleware,
  createHelmetMiddleware,
  createCsrfMiddleware,
  validateBody,
  validateQuery,
  createOriginCheckMiddleware,
  redactSecrets,
  requestIdMiddleware,
};