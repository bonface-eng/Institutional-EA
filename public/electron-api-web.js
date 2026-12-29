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

  // Always install the web adapter, even without runtime configuration, so the dashboard cannot enter browser-mock mode.
  window.__IEA_WEB_MODE__ = true;

  // Web trading data always uses the same-origin Vercel API. Never call the VPS directly.

  // Public website and API are intentionally on separate first-party hostnames.
  // Only this public API origin receives the user's short-lived Supabase access token.
  const configuredApiBase = window.__IEA_CONFIG__ && window.__IEA_CONFIG__.apiBase
    ? String(window.__IEA_CONFIG__.apiBase)
    : "https://api.institutionalea.com";
  let apiOrigin;
  try {
    const parsedApi = new URL(configuredApiBase, window.location.origin);
    if (parsedApi.protocol !== "https:" && parsedApi.hostname !== "localhost") {
      throw new Error("The Institutional EA API must use HTTPS.");
    }
    apiOrigin = parsedApi.origin;
  } catch (_) {
    throw new Error("Institutional EA API configuration is invalid.");
  }
  const gatewayBase = apiOrigin.replace(/\/+$/, "") + "/api";
  const ACCOUNT_SELECTION_KEY = "iea.activeTradingAccount.v1";
  let activeAccountSelection = null;
  try {
    const saved = sessionStorage.getItem(ACCOUNT_SELECTION_KEY);
    activeAccountSelection = saved ? JSON.parse(saved) : null;
  } catch (_) {
    activeAccountSelection = null;
  }

  function clearActiveTradingAccount() {
    activeAccountSelection = null;
    try { sessionStorage.removeItem(ACCOUNT_SELECTION_KEY); } catch (_) {}
    window.dispatchEvent(new CustomEvent("iea:trading-account-changed", {detail:{accountId:null}}));
  }

  // Helper: build full URL for a gateway endpoint. Account selection is always
  // explicit once a user has more than one authorized MT5 account.
  function buildUrl(endpoint) {
    const cleanEndpoint = endpoint.startsWith("/api/")
      ? endpoint.slice(4)
      : endpoint.startsWith("/") ? endpoint : "/" + endpoint;
    const url = new URL(gatewayBase + cleanEndpoint, window.location.origin);
    if (activeAccountSelection && !["/accounts", "/control-info"].includes(url.pathname.replace(/^\/api/, ""))) {
      url.searchParams.set("accountId", activeAccountSelection.accountId);
    }
    return url.toString();
  }

  async function getAccessToken() {
    const client = window.__IEA_SUPABASE_CLIENT
      || (typeof window.getSupabase === "function" ? window.getSupabase() : null);
    let session = null;
    if (client && client.auth && typeof client.auth.getSession === "function") {
      const result = await client.auth.getSession();
      if (result.error) throw result.error;
      session = result.data && result.data.session ? result.data.session : null;
      window.__IEA_SUPABASE_SESSION = session;
    } else {
      session = window.__IEA_SUPABASE_SESSION || null;
    }
    if (!session || !session.access_token) {
      clearActiveTradingAccount();
      throw new Error("A valid Supabase session is required.");
    }
    const userId = session.user && session.user.id ? String(session.user.id) : "";
    if (activeAccountSelection && activeAccountSelection.userId !== userId) clearActiveTradingAccount();
    return session.access_token;
  }

  // Same-origin authenticated fetch. Browser never receives the VPS gateway secret.
  async function gatewayFetch(endpoint, init = {}) {
    let url = buildUrl(endpoint);
    const method = String(init.method || "GET").toUpperCase();
    if (method !== "GET") {
      const response = new Response(JSON.stringify({error:"READ_ONLY_ENFORCED",message:"Trading and service mutations are disabled in the web dashboard."}), {
        status:405, headers:{"Content-Type":"application/json"},
      });
      return {response,text:await response.clone().text(),data:await response.json(),url};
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

    // Rebuild after session validation: getAccessToken may have cleared an
    // account selection that belonged to a different Supabase user.
    url = buildUrl(endpoint);
    const headers = new Headers(init.headers || {});
    headers.set("Accept", "application/json");
    headers.set("Authorization", "Bearer " + token);
    let response;
    try {
      response = await fetch(url, {method:"GET",headers,credentials:"omit",mode:"cors",cache:"no-store"});
    } catch (error) {
      const message = error && error.message ? error.message : "The read-only service is unavailable.";
      response = new Response(JSON.stringify({error:"UPSTREAM_UNAVAILABLE",message}),{status:503,headers:{"Content-Type":"application/json"}});
    }
    const text = await response.text();
    let data;
    try { data = text ? JSON.parse(text) : {error:"EMPTY_RESPONSE"}; } catch { data = {error:"INVALID_JSON_RESPONSE"}; }
    if (data === null || typeof data !== "object") data = {error:"INVALID_RESPONSE"};
    return {response,text,data,url};
  }

  // Poll the authenticated read-only API and fan out dashboard events.
  // This avoids long-lived serverless SSE requests while keeping the UI refreshed.
  const gatewayEventSubscribers = new Set();
  const seenGatewayLogs = new Set();
  let gatewayPollTimer = null;
  let gatewayPollBusy = false;
  let gatewayConnected = false;
  let gatewayFailures = 0;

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
        gatewayFailures = Math.min(gatewayFailures + 1, 6);
        emitGatewayEvent({ type: "control-service-status", status: "OFFLINE", reason: snapshot.error || "VPS_UNAVAILABLE" });
      } else {
        gatewayFailures = 0;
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
      gatewayFailures = Math.min(gatewayFailures + 1, 6);
      emitGatewayEvent({ type: "control-service-status", status: "OFFLINE" });
    } finally {
      gatewayPollBusy = false;
      if (gatewayEventSubscribers.size > 0 && document.visibilityState !== "hidden") {
        gatewayPollTimer = window.setTimeout(pollGatewaySnapshot, Math.min(60000, 5000 * Math.pow(2, gatewayFailures)));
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
  window.addEventListener("supabase:sign-out", clearActiveTradingAccount);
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
    // Read-only account discovery and explicit multi-account selection.
    getTradingAccounts: async () => {
      const {response,data} = await gatewayFetch("/accounts");
      if (!response || !response.ok || !Array.isArray(data.accounts)) {
        return {success:false,accounts:[],error:data.error || "TRADING_ACCOUNTS_UNAVAILABLE"};
      }
      if (activeAccountSelection && !data.accounts.some((account) => account.id === activeAccountSelection.accountId)) {
        clearActiveTradingAccount();
      }
      return {success:true,accounts:data.accounts,selectedAccountId:activeAccountSelection?.accountId || (data.accounts.length === 1 ? data.accounts[0].id : null)};
    },
    setActiveTradingAccount: async (accountId) => {
      const requestedId = String(accountId || "").trim();
      if (!requestedId) return {success:false,error:"ACCOUNT_ID_REQUIRED"};
      const {response,data} = await gatewayFetch("/accounts");
      if (!response || !response.ok || !Array.isArray(data.accounts)) {
        return {success:false,error:data.error || "TRADING_ACCOUNTS_UNAVAILABLE"};
      }
      const account = data.accounts.find((item) => item.id === requestedId);
      if (!account) return {success:false,error:"ACCOUNT_ACCESS_DENIED"};
      const session = window.__IEA_SUPABASE_SESSION || null;
      const userId = session?.user?.id ? String(session.user.id) : "";
      if (!userId) return {success:false,error:"AUTHENTICATION_REQUIRED"};
      activeAccountSelection = {accountId:requestedId,userId};
      try { sessionStorage.setItem(ACCOUNT_SELECTION_KEY, JSON.stringify(activeAccountSelection)); } catch (_) {}
      window.dispatchEvent(new CustomEvent("iea:trading-account-changed", {detail:{accountId:requestedId,account}}));
      return {success:true,account};
    },
    getActiveTradingAccountId: () => activeAccountSelection?.accountId || null,
    clearActiveTradingAccount,

    // Platform
    platform: () => navigator.platform || "unknown",

    // Bot state
    getBotState: async () => {
      const {data} = await gatewayFetch("/status");
      return data || {error:"Engine status is unavailable."};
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
      return data || {error:"Service status is unavailable."};
    },

    // Get account metrics
    getAccountMetrics: async () => {
      const {data} = await gatewayFetch("/metrics");
      return data || {error:"Account metrics are unavailable."};
    },

    // Get positions
    getPositions: async () => {
      const {data} = await gatewayFetch("/positions");
      return data || {error:"Position data is unavailable."};
    },

    // Get logs (limited)
    getLogs: async (limit) => {
      const {data} = await gatewayFetch(`/logs?limit=${limit || 100}`);
      return data || {error:"Log data is unavailable."};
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
      return data || {error:"Pending-order data is unavailable."};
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
      if (String(method || "GET").toUpperCase() !== "GET") return {ok:false,error:"READ_ONLY_ENFORCED",message:"Trading and service controls are disabled in web mode."};
      const {data} = await gatewayFetch(apiPath || "/api/status");
      return data;
    },

    getControlConnectionInfo: async () => {
      const {data} = await gatewayFetch("/control-info");
      return data || {error:"Control connection information is unavailable."};
    },

    getControlServiceStatus: async () => {
      const {data} = await gatewayFetch("/status");
      return data || {error:"Control-service status is unavailable."};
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
      const client = window.__IEA_SUPABASE_CLIENT || (typeof window.getSupabase === "function" ? window.getSupabase() : null);
      if (!client || !client.auth || typeof client.auth.getSession !== "function") {
        return {configured:false,authenticated:false,user:null,profile:null,subscription:null,entitlement:{status:"unavailable",isActive:false,reason:"Website authentication is not configured."},connectivity:"offline"};
      }
      // The shell and dashboard share one Supabase client and one in-memory session.
      // Prefer the session already accepted by the shell; a second getSession() call can
      // fail during token refresh and otherwise make the dashboard show a second sign-in.
      const cachedSession = window.__IEA_SUPABASE_SESSION;
      if (cachedSession && cachedSession.access_token && cachedSession.user) {
        return {configured:true,authenticated:true,user:cachedSession.user,profile:null,subscription:null,entitlement:{status:"unavailable",isActive:false,reason:"Plan access is verified by the website entitlement service."},connectivity:"online"};
      }
      const result = await client.auth.getSession();
      if (result.error) return {configured:true,authenticated:false,user:null,profile:null,subscription:null,entitlement:{status:"unavailable",isActive:false,reason:"Supabase session verification is unavailable."},connectivity:"offline",error:result.error.message || "Session verification failed."};
      const session = result.data && result.data.session ? result.data.session : null;
      window.__IEA_SUPABASE_SESSION = session;
      return {configured:true,authenticated:Boolean(session),user:session ? session.user : null,profile:null,subscription:null,entitlement:{status:"unavailable",isActive:false,reason:"Plan access is verified by the website entitlement service."},connectivity:"online"};
    },
    cloudSignInBrowser: async () => ({ok:false,message:"Use the secure Institutional EA website sign-in form."}),
    cloudSignInPassword: async (email,password) => {
      const client=window.__IEA_SUPABASE_CLIENT || (typeof window.getSupabase==="function" ? window.getSupabase() : null);
      if(!client || !client.auth) return {ok:false,message:"Website authentication is unavailable."};
      const result=await client.auth.signInWithPassword({email,password});
      if(result.error) return {ok:false,message:result.error.message};
      if(result.data && result.data.session) window.__IEA_SUPABASE_SESSION=result.data.session;
      window.dispatchEvent(new Event("supabase:sign-in"));
      return {ok:true,state:await window.electronAPI.cloudGetState()};
    },
    cloudSignUp: async (fullName,email,password) => {
      const client=window.__IEA_SUPABASE_CLIENT || (typeof window.getSupabase==="function" ? window.getSupabase() : null);
      if(!client || !client.auth) return {ok:false,message:"Website authentication is unavailable."};
      const result=await client.auth.signUp({email,password,options:{data:{full_name:fullName},emailRedirectTo:window.location.origin+"/auth/callback"}});
      if(result.error) return {ok:false,message:result.error.message};
      if(result.data && result.data.session) window.__IEA_SUPABASE_SESSION=result.data.session;
      return {ok:true,needsEmailVerification:!result.data.session,state:await window.electronAPI.cloudGetState()};
    },
    cloudSignOut: async () => {
      const client=window.__IEA_SUPABASE_CLIENT || (typeof window.getSupabase==="function" ? window.getSupabase() : null);
      if(!client || !client.auth) return {ok:false,message:"Website authentication is unavailable."};
      const result=await client.auth.signOut();
      if(result.error) return {ok:false,message:result.error.message};
      window.__IEA_SUPABASE_SESSION=null;
      window.dispatchEvent(new Event("supabase:sign-out"));
      return {ok:true};
    },
    cloudRecoverPassword: async (email) => {
      const client=window.__IEA_SUPABASE_CLIENT || (typeof window.getSupabase==="function" ? window.getSupabase() : null);
      if(!client || !client.auth) return {ok:false,message:"Website authentication is unavailable."};
      const result=await client.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin+"/reset-password"});
      return result.error ? {ok:false,message:result.error.message} : {ok:true};
    },
    cloudResendVerification: async (email) => {
      const client=window.__IEA_SUPABASE_CLIENT || (typeof window.getSupabase==="function" ? window.getSupabase() : null);
      if(!client || !client.auth) return {ok:false,message:"Website authentication is unavailable."};
      const result=await client.auth.resend({type:"signup",email,options:{emailRedirectTo:window.location.origin+"/auth/callback"}});
      return result.error ? {ok:false,message:result.error.message} : {ok:true};
    },
    cloudRefresh: async () => window.electronAPI.cloudGetState(),
    cloudGetPayments: async () => ({ok:false,payments:null,error:"Payment history is unavailable through the read-only dashboard adapter."}),
    cloudSubmitPayment: async () => ({ok:false,message:"Payment operations are unavailable in web dashboard mode."}),
    cloudGetDevices: async () => ({ok:false,devices:null,error:"Device management is unavailable through the read-only dashboard adapter."}),
    cloudRevokeDevice: async () => ({ok:false,message:"Device management is unavailable in web dashboard mode."}),
    cloudOpenExternalPortal: async (routePath) => {
      const path=String(routePath || "/").startsWith("/") ? String(routePath || "/") : "/"+String(routePath);
      const url=window.location.origin+path;
      if(typeof window.__IEA_NAVIGATE__==="function") window.__IEA_NAVIGATE__(path); else window.location.assign(url);
      return {ok:true,url};
    },
    cloudMobilePairing: async () => ({ok:false,message:"Mobile pairing is unavailable in web dashboard mode."}),
    cloudMobilePushSnapshot: async () => ({ok:false,message:"Mobile synchronization writes are unavailable in web dashboard mode."}),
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

  // Disable visible trading and service mutation controls in web mode.
  const MUTATING_CONTROL_LABEL = /^(?:start(?: engine| bot| trading| entries| demo)?(?:\s*\([^)]*\))?|pause(?: trading| entries| new trade entries)?|resume(?: trading| entries| new trade entries)?|stop(?: engine| bot)?|close all(?: positions)?|emergency close all|confirm close all|buy|sell|place (?:market |pending )?order|modify position|close position|cancel(?: all| pending)?(?: order| orders)?|set break.?even|set trailing stop|restart services|reconnect(?: control service)?|connect mt5|disconnect(?: mt5| engine| telegram)?|deploy ea|launch mt5|save config(?:uration)?|clear logs|kill switch|emergency stop|pair telegram)$/i;
  function isMutationControl(element) {
    if (!element || !element.matches || !element.matches("button, [role='button']")) return false;
    const candidates=[element.getAttribute("aria-label")||"",element.getAttribute("title")||"",element.innerText||element.textContent||""];
    return candidates.some((value)=>MUTATING_CONTROL_LABEL.test(String(value).replace(/\s+/g," ").replace(/\s*\([^)]*\)\s*$/,"").trim()));
  }
  function enforceReadOnlyControls(root) {
    if(!root) return;
    const disable=(element)=>{
      if(!isMutationControl(element)) return;
      if("disabled" in element && element.disabled!==true) element.disabled=true;
      if(element.getAttribute("aria-disabled")!=="true") element.setAttribute("aria-disabled","true");
      if(element.getAttribute("data-iea-readonly-control")!=="true") element.setAttribute("data-iea-readonly-control","true");
      if(!element.getAttribute("title")) element.setAttribute("title","Disabled in the read-only web dashboard. Use the desktop application for trading actions.");
    };
    if(root.matches) disable(root);
    if(root.querySelectorAll) root.querySelectorAll("button, [role='button']").forEach(disable);
  }
  function installReadOnlyControls() {
    if(!document.body || document.body.getAttribute("data-iea-readonly-installed")==="true") return;
    document.body.setAttribute("data-iea-readonly-installed","true");
    document.body.classList.add("iea-web-read-only");
    enforceReadOnlyControls(document.body);
    const observer=new MutationObserver((records)=>{
      for(const record of records) {
        const node=record.target;
        const element=node && node.nodeType===1 ? node : node && node.parentElement;
        const button=element && element.closest ? element.closest("button, [role='button']") : null;
        enforceReadOnlyControls(button || element || document.body);
      }
    });
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["disabled","aria-disabled","title"]});
    document.addEventListener("click",(event)=>{
      const target=event.target && event.target.closest ? event.target.closest("button, [role='button']") : null;
      if(isMutationControl(target)){event.preventDefault();event.stopImmediatePropagation();}
    },true);
  }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",installReadOnlyControls,{once:true});
  else installReadOnlyControls();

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
      const finalUrl = new URL(parsed.pathname + parsed.search, apiOrigin).href;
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