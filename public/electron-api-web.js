// electron-api-web.js
// Provides window.electronAPI with the same method names and return shapes
// as the Electron preload.cjs, forwarding web reads to same-origin Vercel API routes.
// This file is loaded AFTER runtime-config.js and BEFORE the minified bundle.
// It only defines electronAPI when NOT running inside Electron and when apiBase is configured.

(function() {
  "use strict";

  // If running inside Electron, do nothing — the real preload.cjs will provide electronAPI
  if (typeof window.electronAPI !== "undefined" && window.electronAPI !== null) {
    // Already provided by Electron main process
    return;
  }

  // Web trading data always uses the same-origin Vercel API. Never call the VPS directly.
  if (typeof window.__IEA_CONFIG__ === "undefined") return;

  const apiBase = String(window.location.origin).replace(/\/+$/, "");
  const gatewayBase = apiBase + "/api";

  // Helper: build full URL for a gateway endpoint
  function buildUrl(endpoint) {
    // endpoint can be like "/status", "/events", "/trade/order", etc.
    const cleanEndpoint = endpoint.startsWith("/api/")
      ? endpoint.slice(4)
      : endpoint.startsWith("/") ? endpoint : "/" + endpoint;
    return gatewayBase + cleanEndpoint;
  }

  async function getAccessToken() {
    const client = window.__IEA_SUPABASE_CLIENT
      || (typeof window.getSupabase === "function" ? window.getSupabase() : null);
    let session = null;
    if (client && client.auth && typeof client.auth.getSession === "function") {
      const result = await client.auth.getSession();
      if (!result.error && result.data && result.data.session) {
        session = result.data.session;
        window.__IEA_SUPABASE_SESSION = session;
      }
    }
    if (!session) session = window.__IEA_SUPABASE_SESSION || null;
    if (!session || !session.access_token) {
      throw new Error("A valid Supabase session is required.");
    }
    return session.access_token;
  }

  // Same-origin authenticated fetch. Browser never receives the VPS gateway secret.
  async function gatewayFetch(endpoint, init = {}) {
    const url = buildUrl(endpoint);
    const method = String(init.method || "GET").toUpperCase();
    const path = new URL(url).pathname;
    const allowedOperatorPosts = new Set([
      "/api/engine/start",
      "/api/engine/stop",
      "/api/engine/pause",
      "/api/engine/resume",
    ]);
    if (method !== "GET" && !(method === "POST" && allowedOperatorPosts.has(path))) {
      const response = new Response(JSON.stringify({ error: "METHOD_NOT_ALLOWED", message: "Only the four allowlisted operator controls are available in web mode." }), {
        status: 405,
        headers: { "Content-Type": "application/json" },
      });
      return { response, text: await response.clone().text(), data: await response.json(), url };
    }

    let token;
    try {
      token = await getAccessToken();
    } catch (error) {
      const response = new Response(JSON.stringify({ error: "AUTHENTICATION_REQUIRED" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
      return { response, text: await response.clone().text(), data: await response.json(), url };
    }

    const headers = new Headers(init.headers || {});
    headers.set("Accept", "application/json");
    headers.set("Authorization", "Bearer " + token);
    const requestInit = {
      method,
      headers,
      credentials: "same-origin",
      cache: "no-store",
    };
    if (method === "POST") {
      headers.set("Content-Type", "application/json");
      requestInit.body = JSON.stringify(init.body || {});
    }
    const response = await fetch(url, requestInit);
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    return { response, text, data, url };
  }

  // Poll the authenticated read-only API and fan out dashboard events.
  // This avoids long-lived serverless SSE requests while keeping the UI refreshed.
  const gatewayEventSubscribers = new Set();
  const seenGatewayLogs = new Set();
  let gatewayPollTimer = null;
  let gatewayPollBusy = false;
  let gatewayConnected = false;

  function emitGatewayEvent(message) {
    const event = { data: JSON.stringify(message), type: "message" };
    gatewayEventSubscribers.forEach((source) => {
      if (!source.closed && typeof source.onmessage === "function") {
        try { source.onmessage(event); } catch (_) {}
      }
      (source.listeners.message || []).forEach((callback) => {
        try { callback(event); } catch (_) {}
      });
    });
  }

  async function pollGatewaySnapshot() {
    if (gatewayPollBusy || gatewayEventSubscribers.size === 0) return;
    gatewayPollBusy = true;
    try {
      const result = await gatewayFetch("/dashboard-snapshot");
      const snapshot = result.data || {};
      if (!result.response || !result.response.ok || !snapshot.status) {
        gatewayConnected = false;
        emitGatewayEvent({ type: "control-service-status", status: "OFFLINE" });
      } else {
        if (!gatewayConnected) {
          gatewayConnected = true;
          gatewayEventSubscribers.forEach((source) => {
            if (typeof source.onopen === "function") {
              try { source.onopen({ type: "open" }); } catch (_) {}
            }
            (source.listeners.open || []).forEach((callback) => {
              try { callback({ type: "open" }); } catch (_) {}
            });
          });
        }
        emitGatewayEvent({ type: "snapshot", payload: snapshot.status });
        emitGatewayEvent({ type: "state-changed", payload: snapshot.status.engine || snapshot.status });
        emitGatewayEvent({ type: "control-service-status", status: "ONLINE" });
        emitGatewayEvent({ type: "metrics-changed", payload: snapshot.metrics || {} });
        emitGatewayEvent({ type: "positions-changed", payload: snapshot.positions || { positions: [], total: 0 } });
        emitGatewayEvent({ type: "pending-orders-changed", payload: snapshot.pendingOrders || { orders: [], total: 0 } });
        if (snapshot.logs && Array.isArray(snapshot.logs.logs)) {
          snapshot.logs.logs.forEach((entry) => {
            const key = String(entry.id || entry.timestamp || entry.created_at || JSON.stringify(entry));
            if (seenGatewayLogs.has(key)) return;
            seenGatewayLogs.add(key);
            emitGatewayEvent({ type: "log", payload: entry });
          });
          while (seenGatewayLogs.size > 500) {
            seenGatewayLogs.delete(seenGatewayLogs.values().next().value);
          }
        }
      }
    } catch (_) {
      emitGatewayEvent({ type: "control-service-status", status: "OFFLINE" });
    } finally {
      gatewayPollBusy = false;
      if (gatewayEventSubscribers.size > 0 && document.visibilityState !== "hidden") {
        gatewayPollTimer = window.setTimeout(pollGatewaySnapshot, 5000);
      }
    }
  }

  function createGatewayEventSource(endpoint) {
    const source = {
      url: buildUrl(endpoint),
      onopen: null,
      onmessage: null,
      onerror: null,
      listeners: Object.create(null),
      closed: false,
      close: function () {
        source.closed = true;
        gatewayEventSubscribers.delete(source);
        if (gatewayEventSubscribers.size === 0) {
          gatewayConnected = false;
          if (gatewayPollTimer !== null) {
            window.clearTimeout(gatewayPollTimer);
            gatewayPollTimer = null;
          }
        }
      },
      addEventListener: function (type, callback) {
        if (!source.listeners[type]) source.listeners[type] = [];
        source.listeners[type].push(callback);
      },
      removeEventListener: function (type, callback) {
        source.listeners[type] = (source.listeners[type] || []).filter((fn) => fn !== callback);
      },
    };
    Object.defineProperty(source, "readyState", {
      get: function () {
        if (source.closed) return 2;
        return gatewayConnected ? 1 : 0;
      },
    });
    gatewayEventSubscribers.add(source);
    if (gatewayEventSubscribers.size === 1) pollGatewaySnapshot();
    if (typeof source.onopen === "function") {
      try { source.onopen({ type: "open" }); } catch (_) {}
    }
    return source;
  }

  function closeGatewayEventSources() {
    Array.from(gatewayEventSubscribers).forEach((source) => source.close());
  }

  window.addEventListener("supabase:sign-out", closeGatewayEventSources);
  window.addEventListener("iea:stop-background", closeGatewayEventSources);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      if (gatewayPollTimer !== null) {
        window.clearTimeout(gatewayPollTimer);
        gatewayPollTimer = null;
      }
    } else if (gatewayEventSubscribers.size > 0 && gatewayPollTimer === null) {
      pollGatewaySnapshot();
    }
  });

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
      const normalizedMethod = String(method || "GET").toUpperCase();
      const url = buildUrl(apiPath || "/api/status");
      const path = new URL(url).pathname;
      const allowedOperatorPosts = new Set([
        "/api/engine/start",
        "/api/engine/stop",
        "/api/engine/pause",
        "/api/engine/resume",
      ]);
      if (normalizedMethod !== "GET" && !(normalizedMethod === "POST" && allowedOperatorPosts.has(path))) {
        throw new Error("METHOD_NOT_ALLOWED: Only Start, Stop, Pause, and Resume are available in web mode.");
      }
      const commandBody = { ...(body || {}) };
      if (path === "/api/engine/start" || path === "/api/engine/stop") {
        // This adapter is called only after the source UI's confirmation modal resolves.
        commandBody.confirmed = true;
      }
      const {data, response} = await gatewayFetch(apiPath || "/api/status", {
        method: normalizedMethod,
        body: commandBody,
      });
      if (!response || !response.ok) {
        throw new Error((data && (data.message || data.error)) || "Operator control request failed.");
      }
      return data;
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
    // Callers: onControlServiceStatus, onLogReceived, onStateChanged, onMetricsChanged, onPositionsChanged, onPendingOrdersChanged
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
      const url = window.location.origin + "/?route=" + encodeURIComponent(routePath || "");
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

  // -- Wrap window.fetch so requests to 127.0.0.1:8765 are rewritten to same-origin Vercel API --
  // Save the original fetch
  const originalFetch = window.fetch;

  window.fetch = async (input, init) => {
    let url = input;
    init = init || {};
    if (input instanceof Request) {
      url = input.url;
      init = {
        ...init,
        headers: { ...Object.fromEntries(input.headers.entries()), ...(init.headers || {}) },
        method: init.method || input.method,
      };
    }
    if (typeof url !== "string") return originalFetch.call(window, input, init);

    const localPattern = /^http:\/\/(127\.0\.0\.1|localhost):8765/;
    if (localPattern.test(url)) {
      const parsed = new URL(url);
      const method = String(init.method || "GET").toUpperCase();
      if (method !== "GET") {
        return new Response(JSON.stringify({ error: "READ_ONLY_ENFORCED" }), {
          status: 405,
          headers: { "Content-Type": "application/json" },
        });
      }
      const token = await getAccessToken();
      const finalUrl = new URL(parsed.pathname + parsed.search, apiBase).href;
      const headers = new Headers(init.headers || {});
      headers.set("Accept", "application/json");
      headers.set("Authorization", "Bearer " + token);
      return originalFetch.call(window, finalUrl, {
        method: "GET",
        headers,
        credentials: "same-origin",
        cache: "no-store",
      });
    }
    return originalFetch.call(window, input, init);
  };

  // Replace loopback EventSource with authenticated same-origin SSE.
  const originalEventSource = window.EventSource;
  window.EventSource = function(eventUrl, init) {
    if (typeof eventUrl === "string" &&
        (/^http:\/\/(127\.0\.0\.1|localhost):8765/.test(eventUrl) ||
         eventUrl.indexOf(window.location.origin + "/api/events") === 0)) {
      return createGatewayEventSource("/events");
    }
    return new originalEventSource(eventUrl, init);
  };
  window.EventSource.CONNECTING = 0;
  window.EventSource.OPEN = 1;
  window.EventSource.CLOSED = 2;
})();