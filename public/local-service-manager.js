/**
 * Central local trading service connection manager for Institutional EA.
 * Manages requests to http://127.0.0.1:8765 and http://localhost:8765 safely:
 * - Only contacts the local engine when dashboard is open, tab is visible, user is authenticated,
 *   and their plan permits the endpoint (Starter never requests charts; expired requests nothing).
 * - Deduplicates concurrent in-flight GET requests to the same URL.
 * - Uses exponential backoff (2s, 4s, 8s, 16s, 32s, 60s) on failure and resets on success.
 * - Pauses when the tab is hidden and stops completely on sign-out.
 * - Handles offline/blocked/Private-Network-Access cleanly without console spam.
 */
(function () {
  "use strict";

  var LOCAL_ORIGIN_RE = /^https?:\/\/(127\.0\.0\.1|localhost):8765(\/|$)/i;
  var CHART_PATH_RE = /^\/api\/(market\/candles|chart\/drawings|analytics\/equity|signals)/i;
  var BACKOFF_STEPS_MS = [2000, 4000, 8000, 16000, 32000, 60000];

  var originalFetch = window.fetch.bind(window);
  var OriginalEventSource = window.EventSource;

  var serviceState = "offline"; // "connected" | "connecting" | "offline"
  var failureCount = 0;
  var nextRetryAt = 0;
  var stopped = false;
  var inflight = new Map();
  var listeners = [];
  var activeSources = new Set();

  function setState(next) {
    if (serviceState === next) return;
    serviceState = next;
    listeners.forEach(function (fn) {
      try { fn(next); } catch (_) {}
    });
  }

  function isDashboardOpen() {
    return Boolean(document.body && document.body.classList.contains("iea-mode-dashboard"));
  }

  function isTabVisible() {
    return document.visibilityState !== "hidden";
  }

  function isChartEndpoint(url) {
    try {
      var u = new URL(url, window.location.origin);
      return CHART_PATH_RE.test(u.pathname);
    } catch (_) {
      return false;
    }
  }

  function isAllowedByPlan(url) {
    var ent = window.__IEA_ENTITLEMENT__ ? window.__IEA_ENTITLEMENT__.getSnapshot() : null;
    if (!ent || !ent.loaded) return false;
    if (ent.status === "expired" || ent.status === "cancelled" || ent.status === "none") return false;
    if (ent.plan === "starter" && isChartEndpoint(url)) return false;
    return true;
  }

  function makeSilentOfflineResponse() {
    return new Response(
      JSON.stringify({
        ok: false,
        offline: true,
        message: "Open the Institutional EA desktop app on this computer to connect your trading engine.",
      }),
      {
        status: 503,
        statusText: "Service Unavailable",
        headers: { "Content-Type": "application/json" },
      }
    );
  }

  function recordFailure() {
    var idx = Math.min(failureCount, BACKOFF_STEPS_MS.length - 1);
    nextRetryAt = Date.now() + BACKOFF_STEPS_MS[idx];
    failureCount++;
    setState("offline");
  }

  function recordSuccess() {
    failureCount = 0;
    nextRetryAt = 0;
    setState("connected");
  }

  function shouldAllowRequest(url, method) {
    if (stopped) return false;
    if (!window.__IEA_SUPABASE_SESSION) return false;
    if (!isDashboardOpen()) return false;
    if (!isTabVisible()) return false;
    if (!isAllowedByPlan(url)) return false;
    // Allow user-initiated non-GET actions through even during backoff.
    if (method && method.toUpperCase() !== "GET") return true;
    // During backoff, only skip repeated background polls.
    if (Date.now() < nextRetryAt) return false;
    return true;
  }

  // Wrap fetch ONLY for loopback :8765 trading service requests.
  window.fetch = function (input, init) {
    var url = typeof input === "string" ? input : input instanceof Request ? input.url : "";
    if (!LOCAL_ORIGIN_RE.test(url)) {
      return originalFetch(input, init);
    }

    var method = (init && init.method) || (input instanceof Request ? input.method : "GET");
    if (!shouldAllowRequest(url, method)) {
      return Promise.resolve(makeSilentOfflineResponse());
    }

    var isGet = method.toUpperCase() === "GET";
    if (isGet && inflight.has(url)) {
      return inflight.get(url).then(function (res) {
        return res.clone();
      });
    }

    if (serviceState === "offline") setState("connecting");

    var reqPromise = originalFetch(input, init)
      .then(function (res) {
        if (res.ok) recordSuccess();
        else if (res.status >= 500) recordFailure();
        return res;
      })
      .catch(function () {
        recordFailure();
        return makeSilentOfflineResponse();
      })
      .finally(function () {
        if (isGet) inflight.delete(url);
      });

    if (isGet) {
      inflight.set(url, reqPromise);
      return reqPromise.then(function (res) { return res.clone(); });
    }
    return reqPromise;
  };

  // Guard EventSource for loopback :8765 so offline/hidden/unauthenticated tabs never spam SSE errors.
  if (typeof OriginalEventSource === "function") {
    function ManagedEventSource(url, config) {
      if (typeof url === "string" && LOCAL_ORIGIN_RE.test(url)) {
        if (!shouldAllowRequest(url, "GET")) {
          // Return a dormant EventSource-compatible stub with zero network traffic.
          return {
            readyState: 2,
            url: url,
            onopen: null,
            onmessage: null,
            onerror: null,
            close: function () {},
            addEventListener: function () {},
            removeEventListener: function () {},
            dispatchEvent: function () { return false; },
          };
        }
        var src = new OriginalEventSource(url, config);
        activeSources.add(src);
        var origClose = src.close.bind(src);
        src.close = function () {
          activeSources.delete(src);
          return origClose();
        };
        src.addEventListener("open", recordSuccess);
        src.addEventListener("error", function () {
          recordFailure();
          activeSources.delete(src);
          try { origClose(); } catch (_) {}
        });
        return src;
      }
      return new OriginalEventSource(url, config);
    }
    ManagedEventSource.prototype = OriginalEventSource.prototype;
    ManagedEventSource.CONNECTING = 0;
    ManagedEventSource.OPEN = 1;
    ManagedEventSource.CLOSED = 2;
    window.EventSource = ManagedEventSource;
  }

  function stopAll() {
    stopped = true;
    nextRetryAt = 0;
    failureCount = 0;
    inflight.clear();
    activeSources.forEach(function (src) {
      try { src.close(); } catch (_) {}
    });
    activeSources.clear();
    setState("offline");
  }

  function reconnect() {
    stopped = false;
    nextRetryAt = 0;
    failureCount = 0;
    setState("connecting");
    return originalFetch("http://127.0.0.1:8765/api/status", { method: "GET" })
      .then(function (res) {
        if (res.ok) {
          recordSuccess();
          return { connected: true };
        }
        recordFailure();
        return { connected: false };
      })
      .catch(function () {
        recordFailure();
        return { connected: false };
      });
  }

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") {
      activeSources.forEach(function (src) {
        try { src.close(); } catch (_) {}
      });
      activeSources.clear();
    } else if (!stopped && window.__IEA_SUPABASE_SESSION && isDashboardOpen()) {
      nextRetryAt = 0;
    }
  });

  window.addEventListener("supabase:sign-in", function () {
    stopped = false;
    nextRetryAt = 0;
    failureCount = 0;
  });
  window.addEventListener("supabase:sign-out", stopAll);
  window.addEventListener("iea:stop-background", stopAll);

  window.__IEA_LOCAL_SERVICE__ = {
    getState: function () { return serviceState; },
    reconnect: reconnect,
    stop: stopAll,
    subscribe: function (fn) {
      listeners.push(fn);
      return function () {
        listeners = listeners.filter(function (l) { return l !== fn; });
      };
    },
  };
})();
