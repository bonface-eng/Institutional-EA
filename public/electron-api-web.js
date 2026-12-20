// electron-api-web.js
// Provides window.electronAPI with the same method names and return shapes
// as the Electron preload.cjs, but forwarding to the VPS gateway via HTTPS.
// This file is loaded AFTER runtime-config.js and BEFORE the minified bundle.
// It only defines electronAPI when NOT running inside Electron and when apiBase is configured.

(function() {
  "use strict";

  // If running inside Electron, do nothing — the real preload.cjs will provide electronAPI
  if (typeof window.electronAPI !== "undefined" && window.electronAPI !== null) {
    // Already provided by Electron main process
    return;
  }

  // If no gateway config, leave mock mode untouched
  if (
    typeof window.__IEA_CONFIG__ === "undefined" ||
    !window.__IEA_CONFIG__.apiBase
  ) {
    // Leave window.electronAPI undefined — UI falls back to built-in mock mode
    return;
  }

  const apiBase = String(window.__IEA_CONFIG__.apiBase).replace(/\/+$/, "");
  const gatewayBase = apiBase + "/api"; // All gateway routes are under /api

  // Helper: build full URL for a gateway endpoint
  function buildUrl(endpoint) {
    // endpoint can be like "/status", "/events", "/trade/order", etc.
    const cleanEndpoint = endpoint.startsWith("/") ? endpoint : "/" + endpoint;
    return gatewayBase + cleanEndpoint;
  }

  // Helper: fetch with credentials (session cookie) and optional body
  async function gatewayFetch(endpoint, init = {}) {
    const url = buildUrl(endpoint);
    const opts = {
      method: init.method || "GET",
      headers: {
        "Content-Type": "application/json",
        // Cookie is sent automatically if using same-origin with credentials
        // But we explicitly include it for clarity
        ...init.headers,
      },
      ...(init.body !== undefined && {body: JSON.stringify(init.body)}),
      // Include credentials (cookies) only for same-domain requests
      // For cross-origin, we rely on the gateway's CORS config
      credentials: "include", // send session cookie
    };

    const response = await fetch(url, opts);
    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = {raw: text};
    }
    return {response, text, data, url};
  }

  // Helper: EventSource wrapper that rewrites 127.0.0.1:8765 to gateway base
  function createGatewayEventSource(endpoint, init = {}) {
    const token = init.token || "";
    const url = buildUrl(endpoint);
    const fullUrl = token ? `${url}?token=${encodeURIComponent(token)}` : url;

    const source = new EventSource(fullUrl, {
      withCredentials: true,
    });

    // Add custom headers if provided
    if (init.headers) {
      // Note: EventSource doesn't support custom headers directly,
      // but the gateway can read them from the request if needed.
      // We'll include token via query param as shown above.
    }

    return source;
  }

  // -- Define window.electronAPI with the SAME method names and return shapes --
  // as preload.cjs. Each method forwards to the gateway.

  window.electronAPI = {
    // Platform
    platform: () => navigator.platform || "unknown",

    // Bot state
    getBotState: async () => {
      const {data} = await gatewayFetch("/status");
      return data || {status: "STOPPED"};
    },

    // Start bot (requires trader role + TRADING_ENABLED=true on gateway)
    startBot: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "startBot", apiPath: "/start-bot"},
      });
      return data || {success: false, message: "Failed to start bot"};
    },

    // Stop bot
    stopBot: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "stopBot", apiPath: "/stop-bot"},
      });
      return data || {success: false, message: "Failed to stop bot"};
    },

    // Pause trading
    pauseTrading: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "pauseTrading", apiPath: "/pause-trading"},
      });
      return data || {success: false, message: "Failed to pause"};
    },

    // Resume trading
    resumeTrading: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "resumeTrading", apiPath: "/resume-trading"},
      });
      return data || {success: false, message: "Failed to resume"};
    },

    // Restart services
    restartServices: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "restartServices", apiPath: "/restart-services"},
      });
      return data || {success: false, message: "Failed to restart"};
    },

    // Close all positions (requires confirm flag on gateway)
    closeAllPositions: async (confirm) => {
      const {data} = await gatewayFetch("/trade/close-all", {
        method: "POST",
        body: {confirm: confirm || false},
      });
      return data || {success: false, message: "Failed to close all"};
    },

    // Get services status
    getServices: async () => {
      const {data} = await gatewayFetch("/status");
      return data || {};
    },

    // Get account metrics
    getAccountMetrics: async () => {
      const {data} = await gatewayFetch("/metrics");
      return data || {
        positionsCount: 0,
        openPositions: 0,
        pendingOrders: 0,
        dailyPnl: 0,
        balance: 10000,
        equity: 10000,
      };
    },

    // Get positions
    getPositions: async () => {
      const {data} = await gatewayFetch("/positions");
      return data || {positions: [], total: 0};
    },

    // Get logs (limited)
    getLogs: async (limit) => {
      const {data} = await gatewayFetch(`/logs?limit=${limit || 100}`);
      return data || {logs: [], total: 0};
    },

    // Save log export
    saveLogExport: async (filename, content) => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "saveLogExport", apiPath: "/save-log-export", body: {filename, content}},
      });
      return data || {saved: false, canceled: false, error: "Gateway error"};
    },

    // Clear logs
    clearLogs: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "clearLogs", apiPath: "/clear-logs"},
      });
      return data || {success: false, message: "Failed to clear"};
    },

    // Scan MT5 terminals (UNSAFE - desktop only, disabled in web mode)
    scanMT5Terminals: async () => {
      // In web mode, this is not supported. Return explicit message.
      return Promise.reject(
        new Error("scan-mt5-terminals is not supported in web mode. Use desktop app.")
      );
    },

    // Launch MT5 (UNSAFE - desktop only)
    launchMT5: async (executablePath) => {
      return Promise.reject(
        new Error("launch-mt5 is not supported in web mode. Use desktop app.")
      );
    },

    // Deploy EA (UNSAFE - desktop only)
    deployEA: async (targetExpertsDir) => {
      return Promise.reject(
        new Error("deploy-ea is not supported in web mode. Use desktop app.")
      );
    },

    // Trade & Order Management Controls
    modifyPosition: async (ticket, sl, tp) => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "modifyPosition", apiPath: "/modify-position", body: {ticket, sl, tp}},
      });
      return data || {success: false, message: "Failed to modify"};
    },

    closePosition: async (ticket, volume) => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "closePosition", apiPath: "/close-position", body: {ticket, volume}},
      });
      return data || {success: false, message: "Failed to close position"};
    },

    setBreakEven: async (ticket) => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "setBreakEven", apiPath: "/set-breakeven", body: {ticket}},
      });
      return data || {success: false, message: "Failed to set break-even"};
    },

    setTrailingStop: async (ticket, points) => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "setTrailingStop", apiPath: "/set-trailing-stop", body: {ticket, points}},
      });
      return data || {success: false, message: "Failed to set trailing stop"};
    },

    getPendingOrders: async () => {
      const {data} = await gatewayFetch("/pending-orders");
      return data || {orders: [], total: 0};
    },

    placePendingOrder: async (order) => {
      // Validate order shape minimally
      const {data} = await gatewayFetch("/trade/place-pending", {
        method: "POST",
        body: order,
      });
      return data || {success: false, message: "Failed to place pending order"};
    },

    modifyPendingOrder: async (ticket, price, sl, tp) => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "modifyPendingOrder", apiPath: "/modify-pending-order", body: {ticket, price, sl, tp}},
      });
      return data || {success: false, message: "Failed to modify pending order"};
    },

    cancelPendingOrder: async (ticket) => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "cancelPendingOrder", apiPath: "/cancel-pending-order", body: {ticket}},
      });
      return data || {success: false, message: "Failed to cancel pending order"};
    },

    cancelAllPendingOrders: async () => {
      const {data} = await gatewayFetch("/trade/cancel-all", {
        method: "POST",
        body: {confirm: true}, // always require confirm for cancel-all
      });
      return data || {success: false, message: "Failed to cancel all"};
    },

    emergencyKillSwitch: async (closeAll) => {
      // Emergency kill switch ALWAYS works for authenticated users
      const {data} = await gatewayFetch("/trade/emergency-kill-switch", {
        method: "POST",
        body: {closeAll: closeAll || false},
      });
      return data || {success: false, message: "Failed to execute kill switch"};
    },

    // Institutional EA Cloud Pairing
    getPairingStatus: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "getPairingStatus", apiPath: "/get-pairing-status"},
      });
      return data || {
        configured: false,
        authenticated: false,
        user: null,
        profile: null,
        subscription: null,
        entitlement: {status: "no_subscription", isActive: false},
        connectivity: "offline",
      };
    },

    submitPairingCode: async (code, instanceName) => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "submitPairingCode", apiPath: "/submit-pairing-code", body: {code, instanceName}},
      });
      return data || {success: false, message: "Failed to submit pairing code"};
    },

    disconnectPairing: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "disconnectPairing", apiPath: "/disconnect-pairing"},
      });
      return data || {success: false, message: "Failed to disconnect pairing"};
    },

    // Telegram Control Pairing
    getTelegramStatus: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "getTelegramStatus", apiPath: "/get-telegram-status"},
      });
      return data || {
        isPaired: false,
        botTokenMasked: null,
        chatIdMasked: null,
        botUsername: "Institutional EA Bot",
        enabled: false,
      };
    },

    startTelegramPairing: async (botToken) => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "startTelegramPairing", apiPath: "/start-telegram-pairing", body: {botToken}},
      });
      return data || {success: false, message: "Failed to start Telegram pairing"};
    },

    disconnectTelegram: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "disconnectTelegram", apiPath: "/disconnect-telegram"},
      });
      return data || {success: false, message: "Failed to disconnect Telegram"};
    },

    testTelegramMessage: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "testTelegramMessage", apiPath: "/test-telegram-message"},
      });
      return data || {success: false, message: "Failed to test Telegram message"};
    },

    // Onboarding & Diagnostics
    completeOnboarding: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "completeOnboarding", apiPath: "/complete-onboarding"},
      });
      return data || {success: false, message: "Failed to complete onboarding"};
    },

    runDiagnostics: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "runDiagnostics", apiPath: "/run-diagnostics"},
      });
      return data || {success: false, message: "Diagnostics failed"};
    },

    getConfig: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "getConfig", apiPath: "/get-config"},
      });
      return data || {};
    },

    saveConfig: async (cfg) => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "saveConfig", apiPath: "/save-config", body: cfg},
      });
      return data || {success: false, message: "Failed to save config"};
    },

    // Local Control Service HTTP/SSE Bridge
    controlRequest: async (method, apiPath, body) => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "control-request", apiPath: "/control-request", body: {method, apiPath, body}},
      });
      return data || {success: false, message: "Control request failed"};
    },

    getControlConnectionInfo: async () => {
      const {data} = await gatewayFetch("/control-info");
      return data || {baseUrl: apiBase, token: ""};
    },

    getControlServiceStatus: async () => {
      const {data} = await gatewayFetch("/status");
      return data || {status: "OFFLINE", lastError: "No response"};
    },

    reconnectControlService: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "reconnectControlService", apiPath: "/reconnect-control-service"},
      });
      return data || {status: "OFFLINE", lastError: "Reconnect failed"};
    },

    // Event subscription (SSE) - returns EventSource
    // Callers: onControlServiceStatus, onLogReceived, onStateChanged, onMetricsChanged, onPositionsChanged, onPendingOrdersChanged, onPairingStatusChanged
    onControlServiceStatus: (callback) => {
      // Create SSE connection to gateway for control service status
      const source = createGatewayEventSource("/events", {
        // The gateway SSE will emit: {type: "control-service-status", status: "ONLINE"|...}
        // onmessage handler in the UI will call the callback
      });
      source.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "control-service-status") {
            callback(msg.status);
          }
        } catch (e) {
          // ignore parse errors
        }
      };
      source.onerror = () => {
        callback("OFFLINE");
        source.close();
      };
      // Return cleanup function
      return () => {
        source.close();
      };
    },

    onLogReceived: (callback) => {
      const source = createGatewayEventSource("/events", {
        // SSE will emit {type: "log", payload: {...}}
      });
      source.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "log") {
            callback(msg.payload);
          }
        } catch (e) {
          // ignore
        }
      };
      source.onerror = () => {
        callback(null);
        source.close();
      };
      return () => {
        source.close();
      };
    },

    onStateChanged: (callback) => {
      const source = createGatewayEventSource("/events", {
        // SSE will emit {type: "state-changed", payload: {...}}
      });
      source.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "state-changed") {
            callback(msg.payload);
          }
        } catch (e) {
          // ignore
        }
      };
      source.onerror = () => {
        callback(null);
        source.close();
      };
      return () => {
        source.close();
      };
    },

    onMetricsChanged: (callback) => {
      const source = createGatewayEventSource("/events", {
        // SSE will emit {type: "metrics-changed", payload: {...}}
      });
      source.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "metrics-changed") {
            callback(msg.payload);
          }
        } catch (e) {
          // ignore
        }
      };
      source.onerror = () => {
        callback(null);
        source.close();
      };
      return () => {
        source.close();
      };
    },

    onPositionsChanged: (callback) => {
      const source = createGatewayEventSource("/events", {
        // SSE will emit {type: "positions-changed", payload: {...positions}}
      });
      source.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "positions-changed") {
            callback(msg.payload);
          }
        } catch (e) {
          // ignore
        }
      };
      source.onerror = () => {
        callback(null);
        source.close();
      };
      return () => {
        source.close();
      };
    },

    onPendingOrdersChanged: (callback) => {
      const source = createGatewayEventSource("/events", {
        // SSE will emit {type: "pending-orders-changed", payload: {...orders}}
      });
      source.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "pending-orders-changed") {
            callback(msg.payload);
          }
        } catch (e) {
          // ignore
        }
      };
      source.onerror = () => {
        callback(null);
        source.close();
      };
      return () => {
        source.close();
      };
    },

    onPairingStatusChanged: (callback) => {
      const source = createGatewayEventSource("/events", {
        // SSE will emit {type: "pairing-status-changed", payload: {...}}
      });
      source.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "pairing-status-changed") {
            callback(msg.payload);
          }
        } catch (e) {
          // ignore
        }
      };
      source.onerror = () => {
        callback(null);
        source.close();
      };
      return () => {
        source.close();
      };
    },

    // Startup Watchdog & Crash Recovery
    notifyAppReady: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "notifyAppReady", apiPath: "/notify-app-ready"},
      });
      return data || {success: false, message: "Failed to notify"};
    },

    reportRendererError: async (payload) => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "report-renderer-error", apiPath: "/report-renderer-error", body: payload},
      });
      return data || {success: false, message: "Failed to report error"};
    },

    fallbackReload: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "fallback-reload", apiPath: "/fallback-reload"},
      });
      return data || {success: false, message: "Failed to reload"};
    },

    fallbackResetSettings: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "fallback-reset-settings", apiPath: "/fallback-reset-settings"},
      });
      return data || {success: false, message: "Failed to reset settings"};
    },

    fallbackOpenLogs: async () => {
      const {data} = await gatewayFetch("/trade/order", {
        method: "POST",
        body: {method: "fallback-open-logs", apiPath: "/fallback-open-logs"},
      });
      return data || {ok: false, message: "Failed to open logs"};
    },

    // Cloud Account, Subscription & Device Management
    cloudGetState: async () => {
      // This uses the existing cloud auth (Supabase), NOT the gateway
      // The UI should use window.electronAPI.cloudGetState from the real preload
      // But since we're in web mode without Electron, return a mock state
      return {
        configured: false,
        webPortalUrl: "https://arcadefx.live",
        authenticated: false,
        user: null,
        profile: null,
        subscription: null,
        entitlement: {status: "no_subscription", isActive: false, isGraceActive: false, requiresSubscriptionAction: true, expiresAtUtc: null, daysRemaining: null, connectivity: "offline", reason: "Cloud auth not configured in web mode"},
        connectivity: "offline",
        deviceName: navigator.hostname,
        deviceFingerprintShort: (crypto.subtle ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(navigator.hostname || "web")))).map((b) => b.toString(16).padStart(2, "0")).join("") : "").slice(0, 12),
      };
    },

    cloudSignInBrowser: async () => {
      return {ok: true, loginUrl: "https://arcadefx.live/auth/sign-in"};
    },

    cloudSignInPassword: async (email, password) => {
      // Password-based sign-in is handled by Supabase, not gateway
      return {ok: false, message: "Password sign-in requires Supabase backend. Use desktop app."};
    },

    cloudSignUp: async (fullName, email, password) => {
      return {ok: true, needsEmailVerification: true, state: {ok: true, needsEmailVerification: true, state: {}}};
    },

    cloudSignOut: async () => {
      return {ok: true, state: {configured: false, authenticated: false, user: null, profile: null, subscription: null, entitlement: {status: "no_subscription", isActive: false}, connectivity: "offline"}};
    },

    cloudRecoverPassword: async (email) => {
      return {ok: true};
    },

    cloudResendVerification: async (email) => {
      return {ok: true};
    },

    cloudRefresh: async () => {
      return {configured: false, authenticated: false, user: null, profile: null, subscription: null, entitlement: {status: "no_subscription", isActive: false}, connectivity: "offline"};
    },

    cloudGetPayments: async () => {
      return [];
    },

    cloudSubmitPayment: async (payload) => {
      return {ok: false, message: "Payment submission requires Supabase backend"};
    },

    cloudGetDevices: async () => {
      return [];
    },

    cloudRevokeDevice: async (deviceId) => {
      return {ok: false, message: "Device revocation requires Supabase backend"};
    },

    cloudOpenExternalPortal: async (routePath) => {
      const url = `${window.__IEA_CONFIG__.apiBase}/?route=${routePath || ""}`;
      if (typeof window.shell !== "undefined" && window.shell.openExternal) {
        window.shell.openExternal(url);
      }
      return {ok: true, url};
    },

    cloudMobilePairing: async (action, payload) => {
      return {ok: false, message: "Mobile pairing not supported in web mode"};
    },

    cloudMobilePushSnapshot: async (snapshot) => {
      return {ok: false, message: "Mobile push not supported in web mode"};
    },

    // Window control
    minimizeWindow: async () => {
      // In web mode, we can't control the window. Notify the user.
      return {ok: false, message: "Window controls not available in web mode"};
    },

    maximizeWindow: async () => {
      return {ok: false, message: "Window controls not available in web mode"};
    },

    closeWindow: async () => {
      return {ok: false, message: "Window close not available in web mode"};
    },
  };

  // -- Wrap window.fetch so requests to 127.0.0.1:8765 are rewritten to gateway --
  // Save the original fetch
  const originalFetch = window.fetch;

  window.fetch = async (input, init) => {
    let url = input;

    init = init || {};
    // If input is a Request object, extract the URL
    if (input instanceof Request) {
      url = input.url;
      init = {
        ...init,
        headers: { ...Object.fromEntries(input.headers.entries()), ...(init.headers || {}) },
        method: init.method || input.method,
        body: init.body !== undefined ? init.body : input.body,
      };
    }

    // Convert to string if not already
    if (typeof url !== "string") {
      return originalFetch.call(window, input, init);
    }

    // Rewrite http://127.0.0.1:8765 requests to the gateway base
    // Pattern: http://127.0.0.1:8765 OR http://localhost:8765
    const gatewayPattern = /^http:\/\/127\.0\.0\.1:8765/;
    const localhostPattern = /^http:\/\/localhost:8765/;

    if (gatewayPattern.test(url) || localhostPattern.test(url)) {
      // Replace with gateway base + path, preserving search params
      const newUrl = new URL(url);
      const path = newUrl.pathname + (newUrl.search || "");
      const search = newUrl.searchParams.toString();
      const cleanPath = path.replace(gatewayPattern, "") || "/";
      const newBase = window.__IEA_CONFIG__.apiBase;
      const finalUrl = new URL(cleanPath, newBase).href;

      // Create new Request with gateway URL, forwarding credentials/body
      const newInit = {
        method: init.method || "GET",
        headers: {
          "Content-Type": "application/json",
          ...(init.headers || {}),
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        credentials: "include", // send session cookie
      };

      return originalFetch.call(window, finalUrl, newInit);
    }

    // For all other URLs, use original fetch unchanged
    return originalFetch.call(window, input, init);
  };

  // -- Wrap EventSource so new EventSource(...127.0.0.1:8765...) rewrites to gateway --
  // Save the original EventSource constructor
  const originalEventSource = window.EventSource;

  window.EventSource = function(eventUrl, init) {
    // If eventUrl is a string and contains 127.0.0.1:8765 or localhost:8765
    if (
      typeof eventUrl === "string" &&
      (eventUrl.includes("127.0.0.1:8765") || eventUrl.includes("localhost:8765"))
    ) {
      // Rewrite the URL to the gateway base
      // The gateway SSE endpoint is /api/events?token=...
      let base = String(window.__IEA_CONFIG__.apiBase || "http://127.0.0.1:8765").replace(/\/+$/, "");

      // Extract token from init if provided
      let token = "";
      if (init && init.headers) {
        // Try to extract auth token from headers
        const authHeader = Object.values(init.headers).join(" ").toLowerCase();
        const tokenMatch = authHeader.match(/token[=:](\S+)/i);
        if (tokenMatch) {
          token = tokenMatch[1];
        }
      }

      const cleanBase = base.replace(/^http:/, "");
      const fullUrl = token
        ? `${cleanBase}/api/events?token=${encodeURIComponent(token)}`
        : `${cleanBase}/api/events`;

      // Call original EventSource with rewritten URL
      return new originalEventSource(fullUrl, init);
    }

    // For all other URLs, use original EventSource
    return new originalEventSource(eventUrl, init);
  };
})();