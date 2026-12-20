// Runtime configuration for Institutional EA Web Adapter
// This file is loaded BEFORE the minified bundle (index-ZucdWRb2.js)
// It sets window.__IEA_CONFIG__ which electron-api-web.js reads to determine
// the gateway base URL for all API calls.

// ============================================================
// CONFIGURATION
// ============================================================
// The apiBase should be set to the VPS gateway URL.
// It MUST be set via your deployment environment (Vercel env vars,
//  Cloudflare tunnel config, or .env). Do not change this file for
// production — set GATEWAY_ORIGIN_ALLOWLIST and the gateway will
// validate it at startup.
// See also: docs/REVIEW.md — CSP/vercel.json hardening pass.

if (typeof window.__IEA_CONFIG__ === "undefined") {
  // No default — must be set by deployment process.
  // Leaving apiBase undefined causes electron-api-web.js to fall
  // back to mock mode (safe: UI shows login overlay, no gateway calls).
  window.__IEA_CONFIG__ = {
    apiBase: undefined // MUST be set: "https://api.institutional-ea.yourdomain.com"
  };
}

// Detect if running inside Electron
window.__IEA_IS_ELECTRON__ = (
  typeof window.electronAPI !== "undefined" &&
  window.electronAPI !== null
);

// If NOT running inside Electron AND apiBase is configured,
// then wire up the gateway forwarding layer.
if (
  !window.__IEA_IS_ELECTRON__ &&
  window.__IEA_CONFIG__ &&
  window.__IEA_CONFIG__.apiBase
) {
  // -- electron-api-web.js will be evaluated separately --
  // This block ensures the config is available for the wrapper scripts.
}

// Export config for any module that might import it
if (typeof module !== "undefined" && module.exports) {
  module.exports = {apiBase: window.__IEA_CONFIG__.apiBase};
}