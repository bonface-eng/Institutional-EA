/**
 * Central entitlement manager for Institutional EA web app.
 * Uses Supabase RPC functions as the single source of truth (never the client clock).
 * Exposes window.__IEA_ENTITLEMENT__ with plan, status, chartAccess, entriesRemaining,
 * trialTimeRemaining, and gating helpers for charts, trading entries, and payments.
 */
(function () {
  "use strict";

  var BINANCE_USDT_TRC20_ADDRESS = "TPP26iUrsJmstHVGh38rHYBipo6drZvj9D";
  var BINANCE_QR_URL = "/assets/binance-usdt-trc20-qr.jpg";

  var state = {
    loaded: false,
    authenticated: false,
    plan: null,
    planName: null,
    status: "none",
    trialStartedAt: null,
    trialEndsAt: null,
    activatedAt: null,
    paymentReference: null,
    amount: null,
    currency: "USD",
    secondsRemaining: 0,
    syncedAtMs: Date.now(),
    chartAccess: false,
    dailyEntryLimit: 0,
    entriesUsedToday: 0,
    entriesRemainingToday: 0,
    canEnterTrade: false,
    resetsAtUtc: null,
    hasPendingPayment: false,
    pendingPlan: null,
    pendingReference: null,
    pendingAmount: null,
    unlimitedUpgradePrice: 999,
    error: null,
  };

  var listeners = [];
  var ticker = null;
  var refreshTimer = null;
  var overlayEl = null;
  var bannerEl = null;
  var chartLockEl = null;

  function emit() {
    listeners.forEach(function (fn) {
      try { fn(getSnapshot()); } catch (_) {}
    });
    renderOverlays();
  }

  function formatDuration(totalSeconds) {
    var s = Math.max(0, Math.floor(totalSeconds || 0));
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    return (
      String(h).padStart(2, "0") + ":" +
      String(m).padStart(2, "0") + ":" +
      String(sec).padStart(2, "0")
    );
  }

  function getLiveSecondsRemaining() {
    if (state.status !== "trialing") return 0;
    var elapsed = Math.floor((Date.now() - state.syncedAtMs) / 1000);
    return Math.max(0, state.secondsRemaining - Math.max(0, elapsed));
  }

  function getSnapshot() {
    var secs = getLiveSecondsRemaining();
    var effectiveStatus = state.status;
    var chartAccess = state.chartAccess;
    var canEnter = state.canEnterTrade;
    if (state.plan === "free_trial" && effectiveStatus === "trialing" && secs <= 0) {
      effectiveStatus = "expired";
      chartAccess = false;
      canEnter = false;
    }
    return {
      loaded: state.loaded,
      authenticated: state.authenticated,
      plan: state.plan,
      planName: state.planName,
      status: effectiveStatus,
      trialStartedAt: state.trialStartedAt,
      trialEndsAt: state.trialEndsAt,
      activatedAt: state.activatedAt,
      paymentReference: state.paymentReference,
      amount: state.amount,
      currency: state.currency,
      trialSecondsRemaining: secs,
      trialTimeRemaining: formatDuration(secs),
      chartAccess: chartAccess,
      dailyEntryLimit: state.dailyEntryLimit,
      entriesUsedToday: state.entriesUsedToday,
      entriesRemaining: state.entriesRemainingToday,
      canEnterTrade: canEnter,
      resetsAtUtc: state.resetsAtUtc,
      hasPendingPayment: state.hasPendingPayment,
      pendingPlan: state.pendingPlan,
      pendingReference: state.pendingReference,
      pendingAmount: state.pendingAmount,
      unlimitedUpgradePrice: state.unlimitedUpgradePrice,
      error: state.error,
    };
  }

  function applyServerPayload(data) {
    if (!data || typeof data !== "object") return;
    state.loaded = true;
    state.authenticated = Boolean(data.authenticated);
    state.plan = data.plan || null;
    state.planName = data.plan_name || (data.plan === "free_trial" ? "Free Trial" : data.plan === "starter" ? "Starter" : data.plan === "unlimited" ? "Unlimited" : null);
    state.status = data.status || "none";
    state.trialStartedAt = data.trial_started_at || null;
    state.trialEndsAt = data.trial_ends_at || null;
    state.activatedAt = data.activated_at || null;
    state.paymentReference = data.payment_reference || null;
    state.amount = data.amount !== undefined ? data.amount : null;
    state.currency = data.currency || "USD";
    state.secondsRemaining = Math.max(0, Number(data.seconds_remaining || 0));
    state.syncedAtMs = Date.now();
    state.chartAccess = Boolean(data.chart_access);
    state.dailyEntryLimit = data.daily_entry_limit === null ? null : Number(data.daily_entry_limit || 0);
    state.entriesUsedToday = Number(data.entries_used_today || 0);
    state.entriesRemainingToday = data.entries_remaining_today === null ? null : Number(data.entries_remaining_today || 0);
    state.canEnterTrade = Boolean(data.can_enter_trade);
    state.resetsAtUtc = data.resets_at_utc || null;
    state.hasPendingPayment = Boolean(data.has_pending_payment);
    state.pendingPlan = data.pending_plan || null;
    state.pendingReference = data.pending_reference || null;
    state.pendingAmount = data.pending_amount !== undefined ? data.pending_amount : null;
    state.unlimitedUpgradePrice = Number(data.unlimited_upgrade_price !== undefined ? data.unlimited_upgrade_price : 999);
    state.error = null;
    emit();
  }

  function getSupa() {
    return typeof window.getSupabase === "function" ? window.getSupabase() : null;
  }

  async function refresh(startTrialIfNeeded) {
    var supa = getSupa();
    if (!supa || !window.__IEA_SUPABASE_SESSION) {
      state.loaded = true;
      state.authenticated = false;
      state.plan = null;
      state.status = "none";
      emit();
      return getSnapshot();
    }
    try {
      var rpcName = startTrialIfNeeded ? "start_iea_trial" : "get_iea_access";
      var res = await supa.rpc(rpcName);
      if (res && res.error) throw res.error;
      if (res && res.data) {
        if (res.data.reason === "email_not_confirmed") {
          state.error = res.data.message;
          state.loaded = true;
          emit();
        } else {
          applyServerPayload(res.data);
        }
      }
    } catch (err) {
      state.error = "We couldn't verify your plan right now. Please refresh to try again.";
      state.loaded = true;
      emit();
    }
    return getSnapshot();
  }

  async function consumeEntry() {
    var supa = getSupa();
    if (!supa || !window.__IEA_SUPABASE_SESSION) {
      return { allowed: false, message: "Please sign in to open a trade." };
    }
    try {
      var res = await supa.rpc("consume_iea_entry");
      if (res && res.error) throw res.error;
      var payload = res && res.data ? res.data : { allowed: false, message: "Unable to verify your entry limit right now." };
      await refresh(false);
      return payload;
    } catch (err) {
      return { allowed: false, message: "We couldn't verify your daily entry limit right now. Please try again." };
    }
  }

  async function submitPayment(planCode, reference) {
    var supa = getSupa();
    if (!supa || !window.__IEA_SUPABASE_SESSION) {
      return { ok: false, message: "Please sign in before submitting a payment." };
    }
    try {
      var res = await supa.rpc("submit_iea_payment", {
        p_plan_code: planCode,
        p_reference: String(reference || "").trim(),
        p_payment_method: "usdt_trc20",
      });
      if (res && res.error) throw res.error;
      var payload = res && res.data ? res.data : { ok: false, message: "We couldn't save your payment reference. Please try again." };
      await refresh(false);
      return payload;
    } catch (err) {
      return { ok: false, message: "We couldn't submit your payment right now. Please check your connection and try again." };
    }
  }

  function isDashboardVisible() {
    return document.body && document.body.classList.contains("iea-mode-dashboard");
  }

  function openUpgradeModal(defaultPlan) {
    var existing = document.getElementById("iea-upgrade-modal");
    if (existing) existing.parentNode.removeChild(existing);

    var snap = getSnapshot();
    var starterPrice = 499;
    var unlimitedPrice = snap.plan === "starter" && snap.status === "active" ? 500 : 999;
    var selected = defaultPlan === "starter" && snap.plan !== "starter" ? "starter" : "unlimited";

    var modal = document.createElement("div");
    modal.id = "iea-upgrade-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "Choose a Plan");
    modal.style.cssText =
      "position:fixed;inset:0;z-index:9500;display:flex;align-items:center;justify-content:center;padding:1rem;background:rgba(0,0,0,0.82);font-family:'Plus Jakarta Sans Variable','Plus Jakarta Sans',system-ui,sans-serif;";

    function renderModalInner() {
      var amount = selected === "starter" ? starterPrice : unlimitedPrice;
      var planLabel = selected === "starter" ? "Starter ($499 one-time)" : (unlimitedPrice === 500 ? "Unlimited Upgrade ($500 one-time)" : "Unlimited ($999 one-time)");
      modal.innerHTML =
        '<div style="width:100%;max-width:540px;max-height:92vh;overflow-y:auto;background:var(--iea-surface-card,#0a0a0a);border:1px solid var(--iea-border-strong,#333);border-radius:14px;padding:1.5rem;color:var(--iea-text-primary,#fafafa);">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:1rem;">' +
            '<h2 style="margin:0;font-size:1.25rem;font-weight:750;">Choose Your Plan</h2>' +
            '<button type="button" id="iea-up-close" aria-label="Close" style="background:transparent;border:1px solid var(--iea-border-strong,#333);color:inherit;width:32px;height:32px;border-radius:8px;cursor:pointer;font-size:1.2rem;line-height:1;">&times;</button>' +
          '</div>' +
          '<div style="display:grid;grid-template-columns:' + (snap.plan === "starter" && snap.status === "active" ? "1fr" : "1fr 1fr") + ';gap:0.75rem;margin-bottom:1.25rem;">' +
            (snap.plan === "starter" && snap.status === "active"
              ? ""
              : '<button type="button" data-plan="starter" style="text-align:left;padding:0.9rem;border-radius:10px;cursor:pointer;background:' + (selected === "starter" ? "#111827" : "transparent") + ';border:1px solid ' + (selected === "starter" ? "#2563eb" : "var(--iea-border-strong,#333)") + ';color:inherit;">' +
                  '<div style="font-weight:700;font-size:0.95rem;">Starter</div>' +
                  '<div style="font-size:1.2rem;font-weight:800;margin:0.2rem 0;">$499 <span style="font-size:0.75rem;font-weight:500;opacity:0.75;">one-time</span></div>' +
                  '<div style="font-size:0.78rem;opacity:0.75;">3 entries/day &middot; No live charts</div>' +
                '</button>') +
            '<button type="button" data-plan="unlimited" style="text-align:left;padding:0.9rem;border-radius:10px;cursor:pointer;background:' + (selected === "unlimited" ? "#111827" : "transparent") + ';border:1px solid ' + (selected === "unlimited" ? "#2563eb" : "var(--iea-border-strong,#333)") + ';color:inherit;">' +
              '<div style="font-weight:700;font-size:0.95rem;">Unlimited <span style="font-size:0.68rem;padding:0.12rem 0.4rem;border-radius:999px;background:#2563eb;color:#fff;margin-left:0.3rem;">Best Value</span></div>' +
              '<div style="font-size:1.2rem;font-weight:800;margin:0.2rem 0;">$' + unlimitedPrice + ' <span style="font-size:0.75rem;font-weight:500;opacity:0.75;">one-time</span></div>' +
              '<div style="font-size:0.78rem;opacity:0.75;">Unlimited entries &middot; All charts &amp; analysis</div>' +
            '</button>' +
          '</div>' +
          '<div style="padding:1rem;border-radius:10px;border:1px solid var(--iea-border-default,#262626);background:var(--iea-surface-inset,#050505);margin-bottom:1rem;">' +
            '<div style="font-size:0.82rem;font-weight:700;margin-bottom:0.5rem;">Pay ' + amount + ' USDT (TRON TRC20) for ' + planLabel + '</div>' +
            '<div style="display:flex;gap:1rem;align-items:center;flex-wrap:wrap;">' +
              '<img src="' + BINANCE_QR_URL + '" alt="USDT TRC20 deposit QR code" style="width:96px;height:96px;border-radius:8px;background:#fff;padding:4px;" />' +
              '<div style="flex:1;min-width:180px;">' +
                '<div style="font-size:0.72rem;opacity:0.7;margin-bottom:0.25rem;">Deposit Address (TRC20)</div>' +
                '<div style="font-family:monospace;font-size:0.78rem;word-break:break-all;padding:0.45rem 0.6rem;border-radius:6px;border:1px solid var(--iea-border-strong,#333);">' + BINANCE_USDT_TRC20_ADDRESS + '</div>' +
                '<button type="button" id="iea-up-copy" style="margin-top:0.4rem;padding:0.35rem 0.7rem;border-radius:6px;border:1px solid var(--iea-border-strong,#333);background:transparent;color:inherit;font-size:0.75rem;cursor:pointer;">Copy Address</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<form id="iea-up-form" style="display:flex;flex-direction:column;gap:0.75rem;">' +
            '<label style="font-size:0.82rem;font-weight:600;">Transaction Reference (TXID)' +
              '<input type="text" id="iea-up-ref" required placeholder="Paste your transaction ID after sending" style="display:block;width:100%;margin-top:0.35rem;padding:0.65rem 0.85rem;border-radius:8px;border:1px solid var(--iea-border-strong,#333);background:var(--iea-surface-inset,#050505);color:inherit;font-size:0.9rem;box-sizing:border-box;" />' +
            '</label>' +
            '<div id="iea-up-msg" style="display:none;padding:0.65rem 0.8rem;border-radius:8px;font-size:0.84rem;line-height:1.45;"></div>' +
            '<button type="submit" id="iea-up-submit" style="padding:0.75rem 1rem;border-radius:8px;border:0;background:#2563eb;color:#fff;font-size:0.92rem;font-weight:700;cursor:pointer;">Submit Payment Reference</button>' +
          '</form>' +
          '<p style="margin:0.85rem 0 0;font-size:0.75rem;opacity:0.68;line-height:1.45;">Your plan activates automatically once we verify your payment. Daily Starter limits reset at 00:00 UTC.</p>' +
        '</div>';

      modal.querySelector("#iea-up-close").onclick = function () {
        if (modal.parentNode) modal.parentNode.removeChild(modal);
      };
      modal.querySelectorAll("[data-plan]").forEach(function (btn) {
        btn.onclick = function () {
          selected = btn.getAttribute("data-plan");
          renderModalInner();
        };
      });
      modal.querySelector("#iea-up-copy").onclick = function () {
        if (navigator.clipboard) navigator.clipboard.writeText(BINANCE_USDT_TRC20_ADDRESS).catch(function () {});
        var b = modal.querySelector("#iea-up-copy");
        if (b) b.textContent = "Copied!";
      };
      modal.querySelector("#iea-up-form").onsubmit = async function (e) {
        e.preventDefault();
        var refInput = modal.querySelector("#iea-up-ref");
        var msgEl = modal.querySelector("#iea-up-msg");
        var submitBtn = modal.querySelector("#iea-up-submit");
        submitBtn.disabled = true;
        submitBtn.textContent = "Submitting…";
        var res = await submitPayment(selected, refInput.value);
        submitBtn.disabled = false;
        submitBtn.textContent = "Submit Payment Reference";
        msgEl.style.display = "block";
        if (res.ok) {
          msgEl.style.background = "#052e16";
          msgEl.style.border = "1px solid #166534";
          msgEl.style.color = "#86efac";
          msgEl.textContent = "Thank you. We are confirming your payment and will activate your plan shortly.";
          refInput.value = "";
        } else {
          msgEl.style.background = "#2a0a0a";
          msgEl.style.border = "1px solid #7f1d1d";
          msgEl.style.color = "#fca5a5";
          msgEl.textContent = res.message || "We couldn't submit your payment right now. Please try again.";
        }
      };
    }

    renderModalInner();
    document.body.appendChild(modal);
  }

  function renderBanner(snap) {
    if (!isDashboardVisible() || !snap.authenticated || !snap.loaded) {
      if (bannerEl && bannerEl.parentNode) bannerEl.parentNode.removeChild(bannerEl);
      bannerEl = null;
      return;
    }

    var shouldShow = snap.status === "trialing" || (snap.plan === "starter" && snap.status === "active");
    if (!shouldShow) {
      if (bannerEl && bannerEl.parentNode) bannerEl.parentNode.removeChild(bannerEl);
      bannerEl = null;
      return;
    }

    if (!bannerEl) {
      bannerEl = document.createElement("div");
      bannerEl.id = "iea-entitlement-banner";
      bannerEl.setAttribute("role", "status");
      bannerEl.style.cssText =
        "position:fixed;bottom:14px;left:50%;transform:translateX(-50%);z-index:45;display:flex;align-items:center;gap:0.75rem;flex-wrap:wrap;justify-content:center;padding:0.55rem 1rem;border-radius:10px;font-size:0.8rem;font-family:'Plus Jakarta Sans Variable','Plus Jakarta Sans',system-ui,sans-serif;max-width:calc(100vw - 24px);";
      document.body.appendChild(bannerEl);
    }

    if (snap.status === "trialing") {
      var low = snap.trialSecondsRemaining > 0 && snap.trialSecondsRemaining < 7200;
      bannerEl.style.background = low ? "#261a05" : "#0a0a0a";
      bannerEl.style.border = "1px solid " + (low ? "#854d0e" : "#333333");
      bannerEl.style.color = low ? "#fde68a" : "#fafafa";
      bannerEl.innerHTML =
        '<span>Your 24-hour free trial is active. Time remaining: <strong style="font-family:monospace">' + snap.trialTimeRemaining + '</strong>' +
        (low ? " &mdash; Ending soon." : "") +
        '</span>' +
        '<button type="button" id="iea-banner-upgrade" style="padding:0.32rem 0.75rem;border-radius:6px;border:0;background:#2563eb;color:#fff;font-size:0.76rem;font-weight:700;cursor:pointer;">Upgrade</button>';
      var btn = bannerEl.querySelector("#iea-banner-upgrade");
      if (btn) btn.onclick = function () { openUpgradeModal("unlimited"); };
    } else if (snap.plan === "starter") {
      var limitReached = snap.entriesRemaining <= 0;
      bannerEl.style.background = limitReached ? "#2a0a0a" : "#0a0a0a";
      bannerEl.style.border = "1px solid " + (limitReached ? "#7f1d1d" : "#333333");
      bannerEl.style.color = limitReached ? "#fca5a5" : "#fafafa";
      bannerEl.innerHTML =
        '<span>' +
        (limitReached
          ? "You have reached today's entry limit. Your allowance resets at 00:00 UTC, or upgrade to Unlimited for no daily limits."
          : snap.entriesUsedToday + " of 3 entries used today") +
        '</span>' +
        '<button type="button" id="iea-banner-upgrade" style="padding:0.32rem 0.75rem;border-radius:6px;border:0;background:#2563eb;color:#fff;font-size:0.76rem;font-weight:700;cursor:pointer;">Upgrade</button>';
      var sBtn = bannerEl.querySelector("#iea-banner-upgrade");
      if (sBtn) sBtn.onclick = function () { openUpgradeModal("unlimited"); };
    }
  }

  function renderExpiryLock(snap) {
    var shouldLock =
      isDashboardVisible() &&
      snap.authenticated &&
      snap.loaded &&
      (snap.status === "expired" || snap.status === "cancelled" || (snap.status === "pending_payment" && !snap.plan));

    if (!shouldLock) {
      if (overlayEl && overlayEl.parentNode) overlayEl.parentNode.removeChild(overlayEl);
      overlayEl = null;
      return;
    }

    if (!overlayEl) {
      overlayEl = document.createElement("div");
      overlayEl.id = "iea-trial-expired-lock";
      overlayEl.setAttribute("role", "dialog");
      overlayEl.setAttribute("aria-modal", "true");
      overlayEl.setAttribute("aria-label", "Your free trial has ended");
      overlayEl.style.cssText =
        "position:fixed;inset:0;z-index:9000;background:#000000;color:#fafafa;overflow-y:auto;display:flex;align-items:center;justify-content:center;padding:2rem 1.25rem;font-family:'Plus Jakarta Sans Variable','Plus Jakarta Sans',system-ui,sans-serif;";
      document.body.appendChild(overlayEl);
    }

    overlayEl.innerHTML =
      '<div style="width:100%;max-width:780px;text-align:center;">' +
        '<img src="/institutional-ea-logo.png" alt="Institutional EA" width="48" height="48" style="border-radius:10px;border:1px solid #333;background:#000;margin-bottom:1.25rem;" />' +
        '<h1 style="margin:0 0 0.75rem;font-size:clamp(1.75rem,4vw,2.5rem);font-weight:800;">Your free trial has ended</h1>' +
        '<p style="margin:0 auto 2rem;max-width:560px;color:#a1a1aa;font-size:1rem;line-height:1.6;">' +
        (snap.hasPendingPayment
          ? "Thank you. We are confirming your payment and will activate your plan shortly."
          : "Choose Starter or Unlimited below to unlock your dashboard and keep trading with Institutional EA.") +
        '</p>' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:1rem;text-align:left;margin-bottom:2rem;">' +
          '<div style="padding:1.5rem;border-radius:12px;border:1px solid #262626;background:#0a0a0a;">' +
            '<div style="font-size:1.05rem;font-weight:700;">Starter</div>' +
            '<div style="font-size:2rem;font-weight:800;margin:0.35rem 0;">$499 <span style="font-size:0.85rem;font-weight:500;color:#a1a1aa;">one-time</span></div>' +
            '<p style="color:#a1a1aa;font-size:0.88rem;line-height:1.5;margin:0 0 1rem;">3 trade entries per day. Does not include live charts and market analysis.</p>' +
            '<button type="button" id="iea-lock-starter" style="width:100%;padding:0.75rem;border-radius:8px;border:1px solid #3f3f46;background:#141414;color:#fff;font-weight:700;cursor:pointer;">Get Starter</button>' +
          '</div>' +
          '<div style="padding:1.5rem;border-radius:12px;border:1px solid #2563eb;background:#0a0a0a;">' +
            '<div style="font-size:1.05rem;font-weight:700;">Unlimited <span style="font-size:0.7rem;padding:0.15rem 0.5rem;border-radius:999px;background:#2563eb;color:#fff;margin-left:0.4rem;">Most Popular</span></div>' +
            '<div style="font-size:2rem;font-weight:800;margin:0.35rem 0;">$999 <span style="font-size:0.85rem;font-weight:500;color:#a1a1aa;">one-time</span></div>' +
            '<p style="color:#a1a1aa;font-size:0.88rem;line-height:1.5;margin:0 0 1rem;">Unlimited trade entries. Every feature, including live charts and full market analysis.</p>' +
            '<button type="button" id="iea-lock-unlimited" style="width:100%;padding:0.75rem;border-radius:8px;border:0;background:#2563eb;color:#fff;font-weight:700;cursor:pointer;">Get Unlimited</button>' +
          '</div>' +
        '</div>' +
        '<button type="button" id="iea-lock-signout" style="background:transparent;border:0;color:#a1a1aa;text-decoration:underline;cursor:pointer;font-size:0.9rem;">Sign Out</button>' +
      '</div>';

    overlayEl.querySelector("#iea-lock-starter").onclick = function () { openUpgradeModal("starter"); };
    overlayEl.querySelector("#iea-lock-unlimited").onclick = function () { openUpgradeModal("unlimited"); };
    overlayEl.querySelector("#iea-lock-signout").onclick = function () {
      if (typeof window.signOut === "function") window.signOut();
    };
  }

  function renderChartGate(snap) {
    var shouldBlockChart = isDashboardVisible() && snap.authenticated && snap.loaded && snap.plan === "starter" && snap.status === "active";
    var chartHost = document.querySelector(".iea-card:has(.bg-\\[var\\(--iea-chart-bg\\)\\])");
    if (!chartHost) {
      var canvasWrap = document.querySelector('[class*="iea-chart-toolbar-bg"]');
      if (canvasWrap && canvasWrap.parentElement) chartHost = canvasWrap.parentElement;
    }

    if (!shouldBlockChart) {
      if (chartLockEl && chartLockEl.parentNode) chartLockEl.parentNode.removeChild(chartLockEl);
      chartLockEl = null;
      if (chartHost) {
        chartHost.style.position = "";
        Array.prototype.forEach.call(chartHost.children, function (ch) {
          if (ch.id !== "iea-starter-chart-lock") ch.style.visibility = "";
        });
      }
      return;
    }

    if (!chartHost) return;
    chartHost.style.position = "relative";
    Array.prototype.forEach.call(chartHost.children, function (ch) {
      if (ch.id !== "iea-starter-chart-lock") ch.style.visibility = "hidden";
    });
    if (!chartLockEl || chartLockEl.parentNode !== chartHost) {
      if (chartLockEl && chartLockEl.parentNode) chartLockEl.parentNode.removeChild(chartLockEl);
      chartLockEl = document.createElement("div");
      chartLockEl.id = "iea-starter-chart-lock";
      chartLockEl.style.cssText =
        "position:absolute;inset:0;z-index:20;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:2rem;background:var(--iea-surface-card,#0a0a0a);border-radius:18px;border:1px solid var(--iea-border-default,#262626);color:var(--iea-text-primary,#fafafa);";
      chartLockEl.innerHTML =
        '<h3 style="margin:0 0 0.5rem;font-size:1.25rem;font-weight:750;">Unlock live charts and market analysis with the Unlimited plan</h3>' +
        '<p style="margin:0 0 1.25rem;max-width:440px;color:var(--iea-text-secondary,#a1a1aa);font-size:0.92rem;line-height:1.55;">Upgrade from Starter by paying the $500 one-time difference to unlock live charts, zone analysis, and unlimited daily trade entries.</p>' +
        '<button type="button" id="iea-chart-upgrade-btn" style="padding:0.7rem 1.4rem;border-radius:8px;border:0;background:#2563eb;color:#fff;font-size:0.9rem;font-weight:700;cursor:pointer;">Upgrade to Unlimited</button>';
      chartHost.appendChild(chartLockEl);
      chartLockEl.querySelector("#iea-chart-upgrade-btn").onclick = function () {
        openUpgradeModal("unlimited");
      };
    }
  }

  function renderOverlays() {
    var snap = getSnapshot();
    renderExpiryLock(snap);
    renderBanner(snap);
    renderChartGate(snap);
  }

  function startTimers() {
    if (ticker) return;
    ticker = setInterval(function () {
      if (state.status === "trialing" && isDashboardVisible()) {
        renderOverlays();
      } else if (state.plan === "starter" && isDashboardVisible()) {
        renderChartGate(getSnapshot());
      }
    }, 1000);
    refreshTimer = setInterval(function () {
      if (window.__IEA_SUPABASE_SESSION) refresh(false);
    }, 60000);
  }

  function stopTimers() {
    if (ticker) { clearInterval(ticker); ticker = null; }
    if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null; }
    if (overlayEl && overlayEl.parentNode) overlayEl.parentNode.removeChild(overlayEl);
    if (bannerEl && bannerEl.parentNode) bannerEl.parentNode.removeChild(bannerEl);
    if (chartLockEl && chartLockEl.parentNode) chartLockEl.parentNode.removeChild(chartLockEl);
    overlayEl = null;
    bannerEl = null;
    chartLockEl = null;
  }

  window.addEventListener("supabase:sign-in", function () {
    startTimers();
    refresh(true);
  });
  window.addEventListener("supabase:sign-out", stopTimers);
  window.addEventListener("iea:stop-background", stopTimers);
  window.addEventListener("locationchange", function () {
    renderOverlays();
  });

  // Public API (matches useEntitlement shape)
  window.__IEA_ENTITLEMENT__ = {
    refresh: refresh,
    getSnapshot: getSnapshot,
    consumeEntry: consumeEntry,
    submitPayment: submitPayment,
    openUpgradeModal: openUpgradeModal,
    subscribe: function (fn) {
      listeners.push(fn);
      return function () {
        listeners = listeners.filter(function (l) { return l !== fn; });
      };
    },
    useEntitlement: getSnapshot,
  };

  startTimers();
})();
