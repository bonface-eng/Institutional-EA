const argon2 = require("argon2");
const speakeasy = require("speakeasy");

/// Verify argon2 password against hash
function verifyPassword(password, hash) {
  return argon2.verify(hash, password);
}

/// Generate argon2 hash from plain password (for initial setup)
async function generatePasswordHash(password) {
  return await argon2.hash(password);
}

/// Verify TOTP code (2FA)
function verifyTOTP(secret, code) {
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
function getRole(email, traderEmails) {
  if (
    traderEmails.some(
      (e) => e.trim().toLowerCase() === email.trim().toLowerCase()
    )
  ) {
    return "trader";
  }
  return "viewer";
}

module.exports = {
  verifyPassword,
  generatePasswordHash,
  verifyTOTP,
  getRole,
};