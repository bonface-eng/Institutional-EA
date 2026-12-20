import argon2 from "argon2";
import speakeasy from "speakeasy";

export interface AuthResult {
  authenticated: boolean;
  user?: {
    role: "viewer" | "trader";
    email: string;
  };
  rateLimit?: { remaining: number; reset: number };
}

/// Verify argon2 password against hash
export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch (err) {
    console.error("Password verification error:", err);
    return false;
  }
}

/// Generate argon2 hash from plain password (for initial setup)
export async function generatePasswordHash(password: string): Promise<string> {
  return await argon2.hash(password);
}

/// Verify TOTP code (2FA)
export function verifyTOTP(secret: string, code: string): boolean {
  try {
    const result = speakeasy.totp({
      secret,
      encoding: "base32",
      step: 30,
      token: code,
    });
    return result;
  } catch (err) {
    console.error("TOTP verification error:", err);
    return false;
  }
}

/// Determine user role from email and configured trader emails
export function getRole(
  email: string,
  traderEmails: string[]
): "viewer" | "trader" {
  if (traderEmails.some((e) => e.trim().toLowerCase() === email.trim().toLowerCase())) {
    return "trader";
  }
  return "viewer";
}