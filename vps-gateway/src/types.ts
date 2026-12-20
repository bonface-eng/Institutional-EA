// Type extensions and shared types for the gateway

import type {z} from "zod";

export interface AuthResult {
  authenticated: boolean;
  user?: {
    role: "viewer" | "trader";
    email: string;
  };
  rateLimit?: { remaining: number; reset: number };
}

// Request extension — add user + rate limit info
declare global {
  namespace Express {
    interface Request {
      user?: {
        role: "viewer" | "trader";
        email: string;
      };
      ip: string;
      requestId: string;
    }
  }
}

// ---------------------------------------------------------------------------
// zod schemas for gateway routes
// ---------------------------------------------------------------------------

// Login payload
export const loginSchema = z.object({
  password: z.string().min(1),
  totp: z.string().min(6).max(6).optional(),
});

export type LoginInput = z.infer<typeof loginSchema>;

/// Control request body (method + apiPath + optional body)
export const controlRequestSchema = z.object({
  method: z.string().min(1),
  apiPath: z.string().min(1),
  body: z.any().optional(),
});

export type ControlRequestInput = z.infer<typeof controlRequestSchema>;

/// Confirm flag for destructive actions
export const confirmSchema = z.object({
  confirm: z.boolean().default(false),
});

export type ConfirmInput = z.infer<typeof confirmSchema>;

// SSE connect query
export const sseConnectSchema = z.object({
  token: z.string().min(1),
});

export type SseConnectInput = z.infer<typeof sseConnectSchema>;

// Engine status response (mock/shape)
export interface EngineStatus {
  status: "STOPPED" | "STARTING" | "RUNNING" | "PAUSED" | "ERROR";
  uptime?: number;
  memoryMb?: number;
}

// Engine metrics response
export interface EngineMetrics {
  positionsCount: number;
  openPositions: number;
  pendingOrders: number;
  dailyPnl: number;
  balance: number;
  equity: number;
}

// Trade order shape (for validation)
export const tradeOrderSchema = z.object({
  symbol: z.string().min(1),
  type: z.enum(["BUY", "SELL", "BUY_LIMIT", "SELL_LIMIT", "BUY_STOP", "SELL_STOP"]),
  volume: z.number().positive(),
  price: z.number().optional(),
  sl: z.number().optional(),
  tp: z.number().optional(),
});

export type TradeOrderInput = z.infer<typeof tradeOrderSchema>;

// Audit log entry (append-only)
export interface AuditLogEntry {
  id: string;
  timestamp: string;
  ip: string;
  userEmail: string;
  action: string;
  outcome: "success" | "failure" | "rate_limited";
  details?: string;
}