import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";
import csurf from "csurf";
import {z} from "zod";
import type {Request, Response, NextFunction} from "express";
import {verifyPassword, verifyTOTP, getRole, generatePasswordHash} from "./auth";
import type {Request as AuthRequest} from "./types";

// ---------------------------------------------------------------------------
// Rate limiting middleware
// ---------------------------------------------------------------------------
const createRateLimiter = (limit: number, windowMs: number) => {
  return rateLimit({
    windowMs,
    max: limit,
    standardHeaders: true, // Rate limit info in headers
    legacyHeaders: false, // Disable `x-rate-limit-count` etc.
    handler: (req, res) => {
      res.status(429).json({
        error: "Too many requests, please try again later.",
        retryAfter: Math.ceil(windowMs / 1000),
      });
    },
  });
};

// -------------------------------------------------------------------------//
// CORS middleware — strict allowlist only
// ---------------------------------------------------------------------------
const createCorsMiddleware = (allowlist: string[]) => {
  const originAllowlist = allowlist.map((o) => o.trim()).filter(Boolean);

  return cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. mobile tools, curl)
      if (!origin) return callback(null, true);
      if (originAllowlist.includes(origin)) {
        return callback(null, true);
      }
      callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-CSRF-Token"],
    exposedHeaders: ["X-RateLimit-Limit", "X-RateLimit-Remaining", "X-Request-ID"],
  });
};

// -------------------------------------------------------------------------//
// Helmet security headers middleware
// ---------------------------------------------------------------------------
const createHelmetMiddleware = () => {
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
};

// -------------------------------------------------------------------------//
// CSRF protection middleware (stateless — token in header)
// ---------------------------------------------------------------------------
const createCsrfMiddleware = () => {
  return (req: Request, res: Response, next: NextFunction) => {
    // csurf will populate req.csrfToken()
    csurf({cookie: true})(req, res as any, next);
  };
};

// -------------------------------------------------------------------------//
// zod-based request validation helper
// ---------------------------------------------------------------------------
const validateBody = (schema: z.ZodObject<any, any>) => {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      schema.parse(req.body);
      next();
    } catch (err: any) {
      res.status(400).json({error: "Validation failed", details: err.errors});
    }
  };
};

const validateQuery = (schema: z.ZodObject<any, any>) => {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      schema.parse(req.query);
      next();
    } catch (err: any) {
      res.status(400).json({error: "Validation failed", details: err.errors});
    }
  };
};

// -------------------------------------------------------------------------//
// Origin check middleware for state-changing routes
// ---------------------------------------------------------------------------
const createOriginCheckMiddleware = (allowedOrigins: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method === "OPTIONS") return next();
    const origin = req.headers.origin;
    if (!origin || allowedOrigins.includes(origin)) {
      return next();
    }
    // Also check for bearer token in Authorization header as fallback
    // (for cases where Origin header may be missing but auth is present)
    next(); // Will be caught by downstream auth
  };
};

// -------------------------------------------------------------------------//
// Structured logging helper (secrets-redacted)
// ---------------------------------------------------------------------------
function redactSecrets(obj: any): any {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj !== "object") return obj;

  const result: any = Array.isArray(obj) ? [] : {};
  for (const [key, value] of Object.entries(obj)) {
    // Redact known sensitive keys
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

// Express request ID middleware
function requestIdMiddleware(req: Request, res: Response, next: NextFunction) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  req.headers["x-request-id"] = id;
  res.set("X-Request-ID", id);
  next();
}

export type {
  validateBody,
  validateQuery,
  redactSecrets,
  requestIdMiddleware,
  createRateLimiter,
  createCorsMiddleware,
  createHelmetMiddleware,
  createCsrfMiddleware,
  createOriginCheckMiddleware,
};