import { test, expect } from "@playwright/test";

const PUBLIC_ROUTES = [
  { path: "/", heading: /Trade with Structure, Discipline/i },
  { path: "/features", heading: /Everything you need to trade with discipline/i },
  { path: "/platform", heading: /Built around your MetaTrader 5 account/i },
  { path: "/pricing", heading: /Simple, transparent pricing/i },
  { path: "/about", heading: /Calm technology for disciplined traders/i },
  { path: "/contact", heading: /We're here to help/i },
  { path: "/terms", heading: /Terms of Use/i },
  { path: "/privacy", heading: /Privacy Policy/i },
  { path: "/get-started", heading: /Get started/i },
  { path: "/sign-in", heading: /Welcome back/i },
  { path: "/sign-up", heading: /Create your account/i },
  { path: "/forgot-password", heading: /Reset your password/i },
  { path: "/reset-password", heading: /Choose a new password/i },
];

const VIEWPORTS = [
  { width: 360, height: 800 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
  { width: 430, height: 932 },
  { width: 768, height: 1024 },
  { width: 820, height: 1180 },
  { width: 1024, height: 768 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

async function installMockSupabase(page, options = {}) {
  await page.route("**/runtime-config.js", async (route) => {
    const body = `
      window.__IEA_CONFIG__ = {
        apiBase: undefined,
        supabase: { url: "https://example.supabase.co", anonKey: "sb_publishable_test_key" }
      };
      window.__IEA_SUPABASE_CONFIG = window.__IEA_CONFIG__.supabase;
    `;
    await route.fulfill({ contentType: "application/javascript", body });
  });

  await page.route("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2", async (route) => {
    const initialSession = options.initialSession || null;
    const requireConfirm = Boolean(options.requireConfirm);
    const body = `
      (function () {
        var listeners = [];
        window.__IEA_MOCK_AUTH_CALLS__ = { getSession: 0, signInWithPassword: 0, onAuthStateChange: 0 };
        var session = ${JSON.stringify(initialSession)};
        var signedInOnce = Boolean(session);
        var failGetSessionAfterSignIn = ${JSON.stringify(Boolean(options.failGetSessionAfterSignIn))};
        function readStored() {
          try {
            var raw = localStorage.getItem("mock_iea_session");
            return raw ? JSON.parse(raw) : session;
          } catch (_) { return session; }
        }
        function writeStored(next) {
          session = next;
          try {
            if (next) localStorage.setItem("mock_iea_session", JSON.stringify(next));
            else localStorage.removeItem("mock_iea_session");
          } catch (_) {}
        }
        function notify(event, s) {
          listeners.forEach(function (fn) { try { fn(event, s); } catch (_) {} });
        }
        window.supabase = {
          createClient: function () {
            return {
              auth: {
                getSession: async function () {
                  window.__IEA_MOCK_AUTH_CALLS__.getSession += 1;
                  if (failGetSessionAfterSignIn && signedInOnce) {
                    return { data: { session: null }, error: { message: "Simulated transient session refresh failure" } };
                  }
                  return { data: { session: readStored() }, error: null };
                },
                signInWithPassword: async function (creds) {
                  window.__IEA_MOCK_AUTH_CALLS__.signInWithPassword += 1;
                  if (creds.email === "trader@example.com" && creds.password === "ValidPass123!") {
                    var s = { access_token: "tok_test", user: { id: "u-1", email: creds.email } };
                    writeStored(s);
                    signedInOnce = true;
                    notify("SIGNED_IN", s);
                    return { data: { session: s, user: s.user }, error: null };
                  }
                  return { data: { session: null, user: null }, error: { message: "Invalid login credentials" } };
                },
                signUp: async function (opts) {
                  if (opts.email === "existing@example.com") {
                    return { data: { session: null, user: null }, error: { message: "User already registered" } };
                  }
                  if (${requireConfirm}) {
                    return { data: { session: null, user: { id: "u-2", email: opts.email } }, error: null };
                  }
                  var s = { access_token: "tok_new", user: { id: "u-2", email: opts.email } };
                  writeStored(s);
                  notify("SIGNED_IN", s);
                  return { data: { session: s, user: s.user }, error: null };
                },
                resend: async function () { return { data: {}, error: null }; },
                resetPasswordForEmail: async function () { return { data: {}, error: null }; },
                updateUser: async function () { return { data: { user: { id: "u-1" } }, error: null }; },
                exchangeCodeForSession: async function (code) {
                  if (code === "valid-code") {
                    var s = { access_token: "tok_pkce", user: { id: "u-3", email: "pkce@example.com" } };
                    writeStored(s);
                    return { data: { session: s, user: s.user }, error: null };
                  }
                  return { data: { session: null }, error: { message: "Invalid or expired confirmation code" } };
                },
                signOut: async function () {
                  writeStored(null);
                  notify("SIGNED_OUT", null);
                  return { error: null };
                },
                onAuthStateChange: function (cb) {
                  window.__IEA_MOCK_AUTH_CALLS__.onAuthStateChange += 1;
                  listeners.push(cb);
                  // Supabase emits INITIAL_SESSION after subscription; model that browser lifecycle event.
                  setTimeout(function () {
                    try { cb("INITIAL_SESSION", readStored()); } catch (_) {}
                  }, 0);
                  return { data: { subscription: { unsubscribe: function () {} } } };
                }
              },
              rpc: async function (name) {
                var mockAccess = ${JSON.stringify(options.mockAccess || {
                  authenticated: true,
                  plan: "free_trial",
                  plan_name: "Free Trial",
                  status: "trialing",
                  seconds_remaining: 82800,
                  chart_access: true,
                  daily_entry_limit: null,
                  entries_used_today: 0,
                  entries_remaining_today: null,
                  can_enter_trade: true,
                  has_pending_payment: false,
                  unlimited_upgrade_price: 999,
                })};
                if (name === "start_iea_trial" || name === "get_iea_access") {
                  return { data: mockAccess, error: null };
                }
                if (name === "consume_iea_entry") {
                  if (mockAccess.status === "expired") {
                    return { data: { allowed: false, reason: "trial_expired", message: "Your free trial has ended." }, error: null };
                  }
                  if (mockAccess.plan === "starter" && mockAccess.entries_used_today >= 3) {
                    return { data: { allowed: false, reason: "daily_limit_reached", message: "You have reached today's entry limit. Your allowance resets at 00:00 UTC, or upgrade to Unlimited for no daily limits." }, error: null };
                  }
                  return { data: { allowed: true, entries_used_today: (mockAccess.entries_used_today || 0) + 1 }, error: null };
                }
                if (name === "submit_iea_payment") {
                  return { data: { ok: true, status: "pending", message: "Thank you. We are confirming your payment and will activate your plan shortly." }, error: null };
                }
                return { data: null, error: null };
              }
            };
          }
        };
      })();
    `;
    await route.fulfill({ contentType: "application/javascript", body });
  });

  // Most tests exercise dashboard controls rather than the first-login notice.
  // Dismiss that notice automatically unless a test explicitly opts in to inspect it.
  if (!options.keepMaintenanceNotice) {
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        const dismissMaintenanceNotice = () => {
          const notice = document.getElementById("iea-cloud-maintenance-notice");
          if (!notice) return;
          const continueButton = Array.from(notice.querySelectorAll("button[data-iea-modal-close]"))
            .find((button) => /Continue to dashboard/i.test(button.textContent || ""));
          if (continueButton) {
            observer.disconnect();
            continueButton.click();
          }
        };
        const observer = new MutationObserver(dismissMaintenanceNotice);
        observer.observe(document.documentElement, { childList: true, subtree: true });
        dismissMaintenanceNotice();
      }, { once: true });
    });
  }

  // Vercel serverless functions are not hosted by the local static preview server.
  // Mock the same-origin read-only API so dashboard/auth E2E tests exercise the
  // browser adapter without treating the local server's expected 404s as app failures.
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    if (request.method() !== "GET") {
      await route.fulfill({
        status: 405,
        contentType: "application/json",
        body: JSON.stringify({ error: "READ_ONLY_ENFORCED" }),
      });
      return;
    }

    const url = new URL(request.url());
    const metrics = {
      positionsCount: 0,
      openPositions: 0,
      pendingOrders: 0,
      dailyPnl: null,
      balance: null,
      equity: null,
      currency: "USD",
      updatedAt: new Date().toISOString(),
    };
    const payloads = {
      "/api/control-info": {
        baseUrl: url.origin,
        token: null,
        transport: "same-origin-read-only",
      },
      "/api/dashboard-snapshot": {
        status: null,
        account: {
          id: "00000000-0000-4000-8000-000000000001",
          account_number: "••••1234",
          broker_name: "Test Broker",
          server_name: "Test-Demo",
          account_type: "demo",
          currency: "USD",
          account_status: "configured",
        },
        metrics,
        positions: { positions: [], total: 0 },
        pendingOrders: { orders: [], total: 0 },
        logs: { logs: [], total: 0 },
        fetchedAt: new Date().toISOString(),
      },
      "/api/status": { status: "STOPPED", engine: { status: "STOPPED" } },
      "/api/metrics": metrics,
      "/api/positions": { positions: [], total: 0 },
      "/api/pending-orders": { orders: [], total: 0 },
      "/api/logs": { logs: [], total: 0 },
      "/api/audit": { events: [], total: 0 },
      "/api/accounts": {
        accounts: [{
          id: "00000000-0000-4000-8000-000000000001",
          user_id: "u-1",
          account_number: "••••1234",
          broker: "Test Broker",
          broker_server: "Test-Demo",
          account_currency: "USD",
          account_type: "demo",
          account_status: "configured",
          last_sync: null,
        }],
        timestamp: new Date().toISOString(),
      },
      "/api/alerts": { alerts: [], total: 0 },
      "/api/analytics/equity": { points: [], total: 0 },
      "/api/signals": { signals: [], total: 0 },
      "/api/health": { status: "STOPPED" },
      "/api/health/selfcheck": { status: "STOPPED", checks: [] },
      "/api/sync/health": { status: "STOPPED" },
      "/api/mt5/snapshot": { status: "STOPPED", account: null },
      "/api/trades/history": { trades: [], total: 0 },
      "/api/trades/replay": { trades: [], total: 0 },
      "/api/trades/screenshots": { screenshots: [], total: 0 },
      "/api/market/candles": { candles: [], total: 0 },
      "/api/chart/drawings": { drawings: [], total: 0 },
    };
    if (!Object.prototype.hasOwnProperty.call(payloads, url.pathname)) {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Cache-Control": "no-store" },
      body: JSON.stringify(payloads[url.pathname]),
    });
  });
}

test.describe("Public routes, refresh, aliases, and nested assets", () => {
  for (const r of PUBLIC_ROUTES) {
    test(`direct navigation and reload work for ${r.path}`, async ({ page }) => {
      const failedRequests = [];
      const pageErrors = [];
      page.on("response", (res) => {
        if (res.url().startsWith("http://127.0.0.1") && res.status() >= 400) {
          failedRequests.push(`${res.status()} ${res.url()}`);
        }
      });
      page.on("pageerror", (err) => pageErrors.push(err.message));

      await installMockSupabase(page);
      const resp = await page.goto(r.path, { waitUntil: "domcontentloaded" });
      expect(resp?.status()).toBe(200);
      await expect(page.getByRole("heading", { name: r.heading })).toBeVisible();
      expect(new URL(page.url()).pathname).toBe(r.path);

      const reloadResp = await page.reload({ waitUntil: "domcontentloaded" });
      expect(reloadResp?.status()).toBe(200);
      await expect(page.getByRole("heading", { name: r.heading })).toBeVisible();
      expect(new URL(page.url()).pathname).toBe(r.path);

      expect(pageErrors).toEqual([]);
      expect(failedRequests).toEqual([]);
    });
  }

  test("landing header navigation resolves every public destination without 404s", async ({ page }) => {
    await installMockSupabase(page);
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/");

    for (const [label, expectedPath, heading] of [
      ["Features", "/features", /Everything you need to trade with discipline/i],
      ["Platform", "/platform", /Built around your MetaTrader 5 account/i],
      ["Pricing", "/pricing", /Simple, transparent pricing/i],
      ["About", "/about", /Calm technology for disciplined traders/i],
      ["Contact", "/contact", /We're here to help/i],
      ["Home", "/", /Trade with Structure, Discipline/i],
    ]) {
      await page.locator("#iea-desktop-nav").getByRole("link", { name: label }).click();
      await expect(page).toHaveURL(new RegExp(`${expectedPath.replace("/", "\\/")}$`));
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    }

    await page.locator("#iea-auth-buttons").getByRole("link", { name: "Sign In" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByRole("heading", { name: /Welcome back/i })).toBeVisible();
  });

  test("direct /dashboard navigation opens the real workstation for an authenticated session", async ({ page }) => {
  await installMockSupabase(page, {
    initialSession: {
      access_token: "tok_existing",
      user: { id: "u-1", email: "trader@example.com" },
    },
  });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.locator("body")).toHaveClass(/iea-mode-dashboard/);
  await expect(page.locator("#root")).toBeVisible();
  await expect(page.locator("#iea-public-landing")).toBeHidden();
  await expect(page.locator("#iea-header")).toBeHidden();
  await expect(page.locator('[data-testid="kpi-card-account"]')).toBeVisible();
});

test("successful sign-in stays on the dashboard when a secondary session read transiently fails", async ({ page }) => {
  await installMockSupabase(page, { failGetSessionAfterSignIn: true });
  await page.goto("/sign-in");
  await page.fill("#iea-signin-email", "trader@example.com");
  await page.fill("#iea-signin-password", "ValidPass123!");
  await page.locator("#iea-signin-form button[type='submit']").click();

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.locator("body")).toHaveClass(/iea-mode-dashboard/);
  await expect(page.locator('[data-testid="kpi-card-account"]')).toBeVisible();
  await expect(page.getByRole("heading", { name: /Welcome back/i })).toBeHidden();
  await page.waitForTimeout(1200);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.locator("body")).toHaveClass(/iea-mode-dashboard/);
});

test("successful sign-in enters only the dashboard once and shows maintenance guidance there", async ({ page }) => {
  await installMockSupabase(page, { keepMaintenanceNotice: true });
  await page.goto("/sign-in");
  await page.fill("#iea-signin-email", "trader@example.com");
  await page.fill("#iea-signin-password", "ValidPass123!");
  await page.locator("#iea-signin-form button[type='submit']").click();

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.locator("body")).toHaveClass(/iea-mode-dashboard/);
  await expect(page.locator("body")).toHaveAttribute("data-iea-route", "dashboard");
  await expect(page.locator("#root")).toBeVisible();
  await expect(page.locator('[data-testid="kpi-card-account"]')).toBeVisible();
  await expect(page.locator("#iea-header")).toBeHidden();
  await expect(page.locator("#iea-public-landing")).toBeHidden();
  await expect(page.locator("#iea-public-footer")).toBeHidden();
  await expect(page.locator("#iea-auth-page")).toBeHidden();

  const notice = page.getByRole("dialog", { name: /Cloud services are temporarily under maintenance/i });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText(/Cloud bot access will resume as soon as possible/i);
  const windowsDownload = notice.getByRole("link", { name: /Download Institutional EA for Windows/i });
  await expect(windowsDownload).toHaveAttribute("href", "#download-access");
  await expect(windowsDownload).toHaveAttribute("data-download-platform", "windows");
  await notice.getByRole("button", { name: "Continue to dashboard" }).click();
  await expect(notice).toBeHidden();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.locator("body")).toHaveClass(/iea-mode-dashboard/);
  await expect(page.locator("#iea-public-landing")).toBeHidden();

  await page.waitForTimeout(250);
  const authCalls = await page.evaluate(() => window.__IEA_MOCK_AUTH_CALLS__);
  expect(authCalls.signInWithPassword).toBe(1);
  expect(authCalls.onAuthStateChange).toBe(1);
});

test("direct /dashboard navigation sends signed-out visitors to sign-in, never the public landing", async ({ page }) => {
  await installMockSupabase(page);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in\?redirectTo=%2Fdashboard$/);
  await expect(page.getByRole("heading", { name: /Welcome back/i })).toBeVisible();
  await expect(page.locator("body")).toHaveClass(/iea-mode-auth/);
  await expect(page.locator("#iea-public-landing")).toBeHidden();
  await expect(page.locator("#root")).toBeHidden();
});

test("dashboard toolbar controls stay aligned and inside the viewport on phones and tablets", async ({ page }) => {
  await installMockSupabase(page, {
    initialSession: {
      access_token: "tok_existing",
      user: { id: "u-1", email: "trader@example.com" },
    },
  });
  await page.goto("/dashboard");
  await expect(page.locator("body")).toHaveClass(/iea-mode-dashboard/);
  // Wait for the React dashboard to finish mounting before exercising responsive breakpoints.
  await expect(page.locator('[data-testid="kpi-card-account"]')).toBeVisible();
  await expect(page.locator('section[aria-label="Terminal Top Status Bar"] .iea-dashboard-header-status')).toBeVisible();

  for (const width of [360, 375, 390, 412, 420, 430, 768, 820, 1023]) {
    await page.setViewportSize({ width, height: 900 });
    const toolbar = page.locator('section[aria-label="Terminal Top Status Bar"]');
    const controls = toolbar.locator('[aria-label="Engine and MT5 Controls"]');
    await expect(toolbar).toBeVisible();
    // Compact breakpoints intentionally hide the status-badge row and secondary toolbar actions.
    await expect(toolbar.locator(".iea-dashboard-header-status")).toBeVisible();
    await expect(controls).toBeVisible();

    const metrics = await controls.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const buttons = [...el.querySelectorAll("button")].map((button) => {
        const box = button.getBoundingClientRect();
        const style = getComputedStyle(button);
        return { left: box.left, right: box.right, width: box.width, height: box.height,
          visible: style.display !== "none" && style.visibility !== "hidden" && box.width > 0 && box.height > 0 };
      }).filter((button) => button.visible);
      return {
        left: rect.left,
        right: rect.right,
        width: rect.width,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        display: style.display,
        buttons,
      };
    });
    expect(metrics.left).toBeGreaterThanOrEqual(-1);
    expect(metrics.right).toBeLessThanOrEqual(width + 1);
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 2);
    expect(["flex", "grid"]).toContain(metrics.display);
    expect(metrics.buttons.length).toBeGreaterThan(0);
    for (const button of metrics.buttons) {
      expect(button.width).toBeGreaterThanOrEqual(38);
      expect(button.height).toBeGreaterThanOrEqual(38);
      expect(button.left).toBeGreaterThanOrEqual(-1);
      expect(button.right).toBeLessThanOrEqual(width + 1);
    }
  }
});

test("theme toggle switches and persists across landing, sign-in, reload, and dashboard", async ({ page }) => {
    await installMockSupabase(page);
    await page.goto("/");
    const initial = await page.locator("html").getAttribute("data-theme");
    const target = initial === "dark" ? "light" : "dark";

    await page.locator("#iea-theme-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", target);

    // Persists across reload and navigation to /sign-in and /sign-up
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", target);
    await page.goto("/sign-in");
    await expect(page.locator("html")).toHaveAttribute("data-theme", target);
    await page.goto("/sign-up");
    await expect(page.locator("html")).toHaveAttribute("data-theme", target);

    // Sign in and verify dashboard uses the exact same saved theme
    await page.goto("/sign-in");
    await page.fill("#iea-signin-email", "trader@example.com");
    await page.fill("#iea-signin-password", "ValidPass123!");
    await page.locator("#iea-signin-form button[type='submit']").click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.locator("body")).toHaveClass(/iea-mode-dashboard/);
    await expect(page.locator("#root")).toBeVisible();
    await expect(page.locator('[data-testid="kpi-card-account"]')).toBeVisible();
    await expect(page).toHaveTitle(/Dashboard \| Institutional EA/);
    await expect(page.locator("html")).toHaveAttribute("data-theme", target);

    // Sign out preserves theme preference
    await page.locator('[data-testid="sidebar-sign-out-button"]').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("html")).toHaveAttribute("data-theme", target);
  });

  test("legacy aliases and trailing slashes redirect cleanly without 404s or loops", async ({ page }) => {
    await installMockSupabase(page);
    const aliasChecks = [
      ["/home", "/", /Trade with Structure, Discipline/i],
      ["/index.html", "/", /Trade with Structure, Discipline/i],
      ["/login", "/sign-in", /Welcome back/i],
      ["/signin", "/sign-in", /Welcome back/i],
      ["/auth/sign-in", "/sign-in", /Welcome back/i],
      ["/signup", "/sign-up", /Create your account/i],
      ["/register", "/sign-up", /Create your account/i],
      ["/auth/sign-up", "/sign-up", /Create your account/i],
      ["/forgot", "/forgot-password", /Reset your password/i],
      ["/docs", "/platform", /Built around your MetaTrader 5 account/i],
      ["/sign-in/", "/sign-in", /Welcome back/i],
      ["/features/", "/features", /Everything you need to trade with discipline/i],
    ];
    for (const [from, expected, heading] of aliasChecks) {
      const resp = await page.goto(from, { waitUntil: "domcontentloaded" });
      expect(resp?.status(), `status for ${from}`).toBe(200);
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
      expect(new URL(page.url()).pathname, `normalized pathname for ${from}`).toBe(expected);
    }
  });

  test("all protected sub-routes redirect unauthenticated visitors to /sign-in", async ({ page }) => {
    await installMockSupabase(page);
    for (const p of [
      "/dashboard",
      "/positions",
      "/orders",
      "/signals",
      "/alerts",
      "/history",
      "/analytics",
      "/control",
      "/diagnose",
      "/settings",
      "/billing",
      "/account",
      "/account/subscription",
    ]) {
      const resp = await page.goto(p, { waitUntil: "domcontentloaded" });
      expect(resp?.status(), `status for ${p}`).toBe(200);
      const u = new URL(page.url());
      expect(u.pathname, `redirect path for ${p}`).toBe("/sign-in");
      expect(u.searchParams.get("redirectTo"), `redirectTo for ${p}`).toBe(p);
    }
  });

  test("static assets and logo load cleanly on nested /auth/callback route", async ({ page }) => {
    const failedLocal = [];
    page.on("response", (res) => {
      if (res.url().includes("127.0.0.1") && res.status() >= 400) {
        failedLocal.push(`${res.status()} ${res.url()}`);
      }
    });
    await installMockSupabase(page);
    await page.goto("/auth/callback?code=valid-code");
    await expect(page).toHaveURL(/\/dashboard$/);
    expect(failedLocal).toEqual([]);
  });

  test("missing static files with extensions and /api paths still return 404", async ({ request }) => {
    const apiResp = await request.get("/api/nonexistent");
    expect(apiResp.status()).toBe(404);
    const assetResp = await request.get("/assets/does-not-exist.js");
    expect(assetResp.status()).toBe(404);
  });

  test("hero video and poster load with 200 status, exact single H1, and stay dark in light theme", async ({ page, request }) => {
    const vidResp = await request.get("/Instituitional%20EA%20hero.mp4");
    expect(vidResp.status()).toBe(200);
    const posterResp = await request.get("/hero-poster.jpg");
    expect(posterResp.status()).toBe(200);

    await installMockSupabase(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "domcontentloaded" });

    // Single H1 with exact copy
    await expect(page.locator("h1:visible")).toHaveCount(1);
    await expect(page.locator("h1:visible")).toHaveText("Trade with Structure, Discipline, and Built-In Risk Protection");
    await expect(page.locator(".iea-hero-video")).toHaveAttribute("muted", "");
    await expect(page.locator(".iea-hero-video")).toHaveAttribute("loop", "");
    await expect(page.locator(".iea-hero-video")).toHaveAttribute("autoplay", "");
    await expect(page.locator(".iea-hero-video")).toHaveAttribute("aria-hidden", "true");

    // Ensure light mode keeps hero text white over the dark overlay
    const currentTheme = await page.locator("html").getAttribute("data-theme");
    if (currentTheme !== "light") {
      await page.click("#iea-theme-toggle");
    }
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    const heroColor = await page.locator(".iea-hero h1").evaluate((el) => getComputedStyle(el).color);
    expect(heroColor).toBe("rgb(255, 255, 255)");
  });

  test("hero respects prefers-reduced-motion by rendering poster only without video", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await installMockSupabase(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".iea-hero-poster")).toBeVisible();
    await expect(page.locator(".iea-hero-video")).toHaveCount(0);
  });
});

test.describe("Authentication lifecycle, sign-out, and no Cloud Pairing", () => {
  test("dashboard sign-out button never opens Cloud Pairing and blocks Back button", async ({ page }) => {
    await installMockSupabase(page);
    await page.goto("/sign-in");
    await page.fill("#iea-signin-email", "trader@example.com");
    await page.fill("#iea-signin-password", "ValidPass123!");
    await page.locator("#iea-signin-form button[type='submit']").click();
    await expect(page).toHaveURL(/\/dashboard$/);

    // Ensure Cloud Pairing text never appears in dashboard DOM
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(/Cloud Pairing|6-Character Pairing Code|AFX982|Pair Desktop/i);

    // Click sidebar Sign Out button
    await page.locator('[data-testid="sidebar-sign-out-button"]').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: /Trade with Structure, Discipline/i })).toBeVisible();

    // Pressing Back must NOT restore the authenticated dashboard
    await page.goBack();
    await expect(page).not.toHaveURL(/\/dashboard$/);
  });

  test("sign out clears state even when remote signOut throws and redirects to /", async ({ page }) => {
    await installMockSupabase(page);
    await page.goto("/sign-in");
    await page.fill("#iea-signin-email", "trader@example.com");
    await page.fill("#iea-signin-password", "ValidPass123!");
    await page.locator("#iea-signin-form button[type='submit']").click();
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.evaluate(() => {
      const orig = window.__IEA_SUPABASE_CLIENT.auth.signOut;
      window.__IEA_SUPABASE_CLIENT.auth.signOut = async () => {
        throw new Error("Simulated network failure");
      };
      // Also clear mock storage after throwing to verify guard on /dashboard
      window.addEventListener("beforeunload", () => {
        localStorage.removeItem("mock_iea_session");
      });
      void orig;
    });

    await page.locator('[data-testid="sidebar-sign-out-button"]').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("#iea-global-notice")).toHaveCount(0);
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(new RegExp([["couldn", "'t complete ", "sign out"], ["couldn", "'t sign you ", "out"]].map((parts) => parts.join("")).join("|"), "i"));
  });

  test("unauthenticated /dashboard redirects to /sign-in with redirectTo preserved", async ({ page }) => {
    await installMockSupabase(page);
    await page.goto("/dashboard?tab=positions");
    await expect(page).toHaveURL(/\/sign-in\?redirectTo=%2Fdashboard%3Ftab%3Dpositions$/);
    await expect(page.getByRole("heading", { name: /Welcome back/i })).toBeVisible();
  });

  test("invalid external redirectTo is safely sanitized to /dashboard after login", async ({ page }) => {
    await installMockSupabase(page);
    await page.goto("/sign-in?redirectTo=https://evil.example/steal");
    await page.fill("#iea-signin-email", "trader@example.com");
    await page.fill("#iea-signin-password", "ValidPass123!");
    await page.locator("#iea-signin-form button[type='submit']").click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("sign-in shows friendly error message, toggles password, and enters dashboard", async ({ page }) => {
    await installMockSupabase(page);
    await page.goto("/sign-in");

    const pw = page.locator("#iea-signin-password");
    await expect(pw).toHaveAttribute("type", "password");
    await page.locator("[data-toggle-password='iea-signin-password']").click();
    await expect(pw).toHaveAttribute("type", "text");
    await page.locator("[data-toggle-password='iea-signin-password']").click();
    await expect(pw).toHaveAttribute("type", "password");

    await page.fill("#iea-signin-email", "trader@example.com");
    await page.fill("#iea-signin-password", "WrongPassword!");
    await page.locator("#iea-signin-form button[type='submit']").click();
    await expect(page.locator("#iea-auth-error")).toContainText(/check your email and password/i);

    await page.fill("#iea-signin-password", "ValidPass123!");
    await page.locator("#iea-signin-form button[type='submit']").click();
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.reload();
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.goto("/sign-in");
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("sign-up shows email confirmation screen when confirmation is required", async ({ page }) => {
    await installMockSupabase(page, { requireConfirm: true });
    await page.goto("/get-started");
    await page.fill("#iea-signup-firstname", "Ada");
    await page.fill("#iea-signup-lastname", "Lovelace");
    await page.fill("#iea-signup-email", "ada@example.com");
    await page.fill("#iea-signup-password", "StrongPass123!");
    await page.fill("#iea-signup-confirmpassword", "StrongPass123!");
    await page.check("#iea-signup-terms");
    await page.locator("#iea-signup-form button[type='submit']").click();
    await expect(page.getByRole("heading", { name: /Confirm your email/i })).toBeVisible();
    await expect(page.locator("#iea-confirm-email")).toHaveText("ada@example.com");
    await page.click("#iea-confirm-resend");
    await expect(page.locator("#iea-auth-success")).toContainText(/confirmation email sent/i);
  });

  test("forgot password flow sends recovery email with reassuring confirmation", async ({ page }) => {
    await installMockSupabase(page);
    await page.goto("/sign-in");
    await page.click("#iea-forgot-password-link");
    await expect(page).toHaveURL(/\/forgot-password$/);
    await page.fill("#iea-forgot-email", "trader@example.com");
    await page.locator("#iea-forgot-form button[type='submit']").click();
    await expect(page.locator("#iea-auth-success")).toContainText(/if an account exists/i);
  });

  test("free trial banner displays countdown and Upgrade button", async ({ page }) => {
    await installMockSupabase(page);
    await page.goto("/sign-in");
    await page.fill("#iea-signin-email", "trader@example.com");
    await page.fill("#iea-signin-password", "ValidPass123!");
    await page.locator("#iea-signin-form button[type='submit']").click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.locator("#iea-entitlement-banner")).toContainText(/Your 24-hour free trial is active/i);
    await expect(page.locator("#iea-entitlement-banner")).toContainText(/23:00:00|22:59:/);
    await expect(page.locator("#iea-trial-expired-lock")).toHaveCount(0);
  });

  test("expired trial shows full-page non-dismissible lock screen with Sign Out working", async ({ page }) => {
    await installMockSupabase(page, {
      mockAccess: {
        authenticated: true,
        plan: "free_trial",
        plan_name: "Free Trial",
        status: "expired",
        seconds_remaining: 0,
        chart_access: false,
        daily_entry_limit: 0,
        entries_used_today: 0,
        entries_remaining_today: 0,
        can_enter_trade: false,
        has_pending_payment: false,
        unlimited_upgrade_price: 999,
      },
    });
    await page.goto("/sign-in");
    await page.fill("#iea-signin-email", "trader@example.com");
    await page.fill("#iea-signin-password", "ValidPass123!");
    await page.locator("#iea-signin-form button[type='submit']").click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.locator("#iea-trial-expired-lock")).toBeVisible();
    await expect(page.locator("#iea-trial-expired-lock")).toContainText(/Your free trial has ended/i);
    await page.locator("#iea-lock-signout").click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("starter plan shows entry usage indicator and replaces chart with upgrade panel", async ({ page }) => {
    await installMockSupabase(page, {
      mockAccess: {
        authenticated: true,
        plan: "starter",
        plan_name: "Starter",
        status: "active",
        seconds_remaining: 0,
        chart_access: false,
        daily_entry_limit: 3,
        entries_used_today: 2,
        entries_remaining_today: 1,
        can_enter_trade: true,
        has_pending_payment: false,
        unlimited_upgrade_price: 500,
      },
    });
    await page.goto("/sign-in");
    await page.fill("#iea-signin-email", "trader@example.com");
    await page.fill("#iea-signin-password", "ValidPass123!");
    await page.locator("#iea-signin-form button[type='submit']").click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.locator("#iea-entitlement-banner")).toContainText(/2 of 3 entries used today/i);
    await expect(page.locator("#iea-starter-chart-lock")).toBeVisible();
    await expect(page.locator("#iea-starter-chart-lock")).toContainText(/Unlock live charts and market analysis with the Unlimited plan/i);
    await page.locator("#iea-chart-upgrade-btn").click();
    await expect(page).toHaveURL(/\/pricing$/);
    await expect(page.locator("#iea-upgrade-modal")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /Simple, transparent pricing/i })).toBeVisible();
    const pricingText = await page.locator("body").innerText();
    expect(pricingText).not.toMatch(new RegExp([["TPP26", "iUr"], ["TRC", "20"], ["TX", "ID"], ["Bin", "ance"], ["USD", "T"], ["Deposit", " Address"]].map((parts) => parts.join("")).join("|"), "i"));
  });

  test("authenticated desktop sidebar opens the shared Downloads page", async ({ page }) => {
    await installMockSupabase(page, {
      initialSession: {
        access_token: "tok_existing",
        user: { id: "u-1", email: "trader@example.com" },
      },
    });
    await page.goto("/dashboard");
    await expect(page.locator("body")).toHaveClass(/iea-mode-dashboard/);
    const downloads = page.getByTestId("sidebar-downloads-button");
    await expect(downloads).toBeVisible();
    await expect(downloads).toHaveAttribute("aria-label", "Downloads");
    await downloads.click();
    await expect(page).toHaveURL(/\/downloads$/);
    await expect(page.getByRole("heading", { name: "Get Institutional EA" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Download Institutional EA for Windows" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Download Institutional EA for Android" })).toBeVisible();
  });

  test("Account & Billing navigation remains available in the authenticated workspace without wallet UI", async ({ page }) => {
    await installMockSupabase(page);
    await page.goto("/sign-in");
    await page.fill("#iea-signin-email", "trader@example.com");
    await page.fill("#iea-signin-password", "ValidPass123!");
    await page.locator("#iea-signin-form button[type='submit']").click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.locator("body")).toHaveClass(/iea-mode-dashboard/);
    const accountBilling = page.locator('[data-testid="terminal-hover-sidebar"] button[aria-label="Account & Billing"]');
    await expect(accountBilling).toBeVisible();
    const dashboardText = await page.locator("#root").innerText();
    expect(dashboardText).not.toMatch(/wallet address|deposit address|withdrawal wallet/i);
    await expect(page.locator("#iea-public-landing")).toBeHidden();
  });

  test("no CSP violations or page errors on public pages or dashboard with local service offline", async ({ page }) => {
    const cspErrors = [];
    const pageErrors = [];
    page.on("console", (msg) => {
      if (msg.type() === "error" && /Content Security Policy|Refused to connect|violates/i.test(msg.text())) {
        cspErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await installMockSupabase(page);
    for (const p of ["/", "/sign-in", "/sign-up", "/pricing"]) {
      await page.goto(p, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(150);
    }

    // Sign in and inspect dashboard with local service offline
    await page.goto("/sign-in");
    await page.fill("#iea-signin-email", "trader@example.com");
    await page.fill("#iea-signin-password", "ValidPass123!");
    await page.locator("#iea-signin-form button[type='submit']").click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.waitForTimeout(400);

    const mgrState = await page.evaluate(() => window.__IEA_LOCAL_SERVICE__?.getState());
    expect(["offline", "connecting", "connected"]).toContain(mgrState);
    expect(cspErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("unlimited plan shows no banners, no limits, and no lock overlays", async ({ page }) => {
    await installMockSupabase(page, {
      mockAccess: {
        authenticated: true,
        plan: "unlimited",
        plan_name: "Unlimited",
        status: "active",
        seconds_remaining: 0,
        chart_access: true,
        daily_entry_limit: null,
        entries_used_today: 12,
        entries_remaining_today: null,
        can_enter_trade: true,
        has_pending_payment: false,
        unlimited_upgrade_price: 0,
      },
    });
    await page.goto("/sign-in");
    await page.fill("#iea-signin-email", "trader@example.com");
    await page.fill("#iea-signin-password", "ValidPass123!");
    await page.locator("#iea-signin-form button[type='submit']").click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.waitForTimeout(400);
    await expect(page.locator("#iea-entitlement-banner")).toHaveCount(0);
    await expect(page.locator("#iea-trial-expired-lock")).toHaveCount(0);
    await expect(page.locator("#iea-starter-chart-lock")).toHaveCount(0);
  });
});

test.describe("Responsive layout across all required viewports", () => {
  for (const vp of VIEWPORTS) {
    test(`no horizontal overflow at ${vp.width}x${vp.height} on landing, sign-in, and pricing`, async ({ page }) => {
      await installMockSupabase(page);
      await page.setViewportSize(vp);

      for (const route of ["/", "/sign-in", "/pricing", "/features"]) {
        await page.goto(route);
        const metrics = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(metrics.scrollWidth, `overflow on ${route} at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(
          metrics.innerWidth + 1
        );
      }

      if (vp.width <= 960) {
        await page.goto("/");
        const toggle = page.locator("#iea-menu-toggle");
        await expect(toggle).toBeVisible();
        await toggle.click();
        await expect(page.locator("#iea-mobile-menu")).toBeVisible();
        await page.locator("#iea-mobile-menu nav").getByRole("link", { name: "Features" }).click();
        await expect(page).toHaveURL(/features$/);
      }
    });
  }
});


test("public tablet and phone header stays aligned and moves account actions into the menu", async ({ page }) => {
  await installMockSupabase(page);

  for (const width of [360, 390, 768, 960, 1024, 1100]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/");
    const header = page.locator("#iea-header");
    const brand = page.locator("#iea-header .iea-brand");
    const actions = page.locator("#iea-header .iea-header-actions");
    await expect(header).toBeVisible();
    await expect(brand).toBeVisible();
    await expect(page.locator("#iea-theme-toggle")).toBeVisible();
    await expect(page.locator("#iea-menu-toggle")).toBeVisible();
    await expect(page.locator("#iea-desktop-nav")).toBeHidden();
    const desktopAccountLinks = page.locator("#iea-auth-buttons a.iea-hide-mobile");
    await expect(desktopAccountLinks).toHaveCount(2);
    await expect(desktopAccountLinks.nth(0)).toBeHidden();
    await expect(desktopAccountLinks.nth(1)).toBeHidden();

    const geometry = await page.evaluate(() => {
      const brandRect = document.querySelector("#iea-header .iea-brand").getBoundingClientRect();
      const actionsRect = document.querySelector("#iea-header .iea-header-actions").getBoundingClientRect();
      const headerRect = document.querySelector("#iea-header").getBoundingClientRect();
      return {
        brandRight: brandRect.right,
        actionsLeft: actionsRect.left,
        actionsRight: actionsRect.right,
        headerLeft: headerRect.left,
        headerRight: headerRect.right,
        viewportWidth: window.innerWidth,
      };
    });
    expect(geometry.brandRight, `brand overlaps header actions at ${width}px`).toBeLessThanOrEqual(geometry.actionsLeft + 1);
    expect(geometry.actionsRight, `header actions overflow at ${width}px`).toBeLessThanOrEqual(geometry.viewportWidth + 1);
    expect(geometry.headerLeft).toBeGreaterThanOrEqual(0);
    expect(geometry.headerRight).toBeLessThanOrEqual(geometry.viewportWidth + 1);

    await page.locator("#iea-menu-toggle").click();
    await expect(page.locator("#iea-mobile-menu")).toBeVisible();
    await expect(page.locator("#iea-mobile-auth-buttons a")).toHaveCount(2);
    await expect(page.locator("#iea-mobile-auth-buttons a").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#iea-mobile-menu")).toBeHidden();
  }
});

test("signed-in web dashboard exposes no enabled trading mutation controls", async ({ page }) => {
  await installMockSupabase(page);
  await page.goto("/sign-in");
  await page.fill("#iea-signin-email", "trader@example.com");
  await page.fill("#iea-signin-password", "ValidPass123!");
  await page.locator("#iea-signin-form button[type='submit']").click();
  await expect(page).toHaveURL(/dashboard$/);
  await expect(page.locator("body")).toHaveClass(/iea-mode-dashboard/);
  await expect(page.locator('[data-testid="kpi-card-account"]')).toBeVisible();
  const controls = page.locator('[data-iea-readonly-control="true"]');
  await expect.poll(async () => controls.count()).toBeGreaterThan(0);
  const states = await controls.evaluateAll((items) => items.map((item) => ({
    disabled: item instanceof HTMLButtonElement ? item.disabled : item.getAttribute("aria-disabled") === "true",
    ariaDisabled: item.getAttribute("aria-disabled"),
  })));
  expect(states.length).toBeGreaterThan(0);
  expect(states.every((item) => item.disabled && item.ariaDisabled === "true")).toBe(true);
});


test("Windows downloads guide opens as an accessible dialog and can be dismissed", async ({ page }) => {
  await installMockSupabase(page);
  await page.goto("/downloads");
  await page.getByRole("button", { name: /How it works for the Windows application/i }).click();
  const dialog = page.getByRole("dialog", { name: /How it works — Windows application/i });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/displayed account, broker, balance and equity/i)).toBeVisible();
  await expect(dialog.getByText(/More info/i)).toBeVisible();
  await dialog.getByRole("button", { name: "Close guide" }).click();
  await expect(dialog).toBeHidden();
});

test("authenticated dashboard shows the cloud maintenance notice and Windows app guide", async ({ page }) => {
  await installMockSupabase(page, {
    initialSession: {
      access_token: "tok_existing",
      user: { id: "u-1", email: "trader@example.com" },
    },
    keepMaintenanceNotice: true,
  });
  await page.goto("/dashboard");
  const dialog = page.getByRole("dialog", { name: /Cloud services are temporarily under maintenance/i });
  await expect(dialog).toBeVisible();
  await expect(page.locator("#iea-cloud-maintenance-notice")).toHaveClass(/iea-maintenance-modal/);
  const windowsDownload = dialog.getByRole("link", { name: /Download Institutional EA for Windows/i });
  await expect(windowsDownload).toHaveAttribute("href", "#download-access");
  await expect(windowsDownload).toHaveAttribute("data-download-platform", "windows");
  await expect(dialog.getByRole("heading", { name: "Requirements" })).toBeVisible();
  await expect(dialog.getByText(/More info/i)).toBeVisible();
  await dialog.getByRole("button", { name: "Continue to dashboard" }).click();
  await expect(dialog).toBeHidden();
});


test.describe("Dashboard mobile and tablet navigation", () => {
  for (const width of [390, 820, 1023]) {
    test(`menu opens the full workspace navigation at ${width}px and keeps sign out available`, async ({ page }) => {
      await installMockSupabase(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/sign-in");
      await page.fill("#iea-signin-email", "trader@example.com");
      await page.fill("#iea-signin-password", "ValidPass123!");
      await page.locator("#iea-signin-form button[type='submit']").click();
      await expect(page).toHaveURL(/dashboard$/);
      const maintenanceNotice = page.getByRole("dialog", { name: /Cloud services are temporarily under maintenance/i });
      if (await maintenanceNotice.isVisible().catch(() => false)) {
        await maintenanceNotice.getByRole("button", { name: "Continue to dashboard" }).click();
      }
      const toggle = page.getByTestId("dashboard-mobile-menu-toggle");
      await expect(toggle).toBeVisible();
      await toggle.click();
      const menu = page.getByRole("dialog", { name: "Dashboard navigation" });
      await expect(menu).toBeVisible();
      await expect(menu.getByRole("button", { name: "Downloads" })).toBeVisible();
      await expect(menu.getByRole("button", { name: "Account & Billing" })).toBeVisible();
      await expect(menu.getByRole("button", { name: "Settings" })).toBeVisible();
      await expect(menu.getByRole("button", { name: "Sign out" })).toBeVisible();
      await menu.getByRole("button", { name: "Dashboard" }).click();
      await expect(menu).toBeHidden();
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.locator("#root")).toBeVisible();
      await toggle.click();
      await page.getByRole("dialog", { name: "Dashboard navigation" }).getByRole("button", { name: "Sign out" }).click();
      await expect(page).toHaveURL(/\/$/);
    });
  }
});


test("authenticated dashboard surfaces adapt cleanly on phone, tablet and desktop", async ({ page }) => {
  await installMockSupabase(page, {
    initialSession: {
      access_token: "tok_existing",
      user: { id: "u-1", email: "trader@example.com" },
    },
  });
  await page.goto("/dashboard");
  await expect(page.locator("body")).toHaveClass(/iea-mode-dashboard/);
  await expect(page.locator('[data-testid="kpi-card-account"]')).toBeVisible();

  for (const viewport of [
    { width: 360, height: 800, mobile: true },
    { width: 375, height: 812, mobile: true },
    { width: 390, height: 844, mobile: true },
    { width: 412, height: 915, mobile: true },
    { width: 430, height: 932, mobile: true },
    { width: 768, height: 1024, mobile: true },
    { width: 820, height: 1180, mobile: true },
    { width: 1023, height: 768, mobile: true },
    { width: 1024, height: 768, mobile: false },
    { width: 1440, height: 900, mobile: false },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const mobileNav = page.getByRole("navigation", { name: "Mobile Companion Navigation" });
    const sidebar = page.getByTestId("terminal-hover-sidebar");

    await expect(mobileNav).toHaveCount(0);
    const toggle = page.getByTestId("dashboard-mobile-menu-toggle");
    if (viewport.width < 1024) {
      await expect(sidebar).toBeHidden();
      await expect(toggle).toBeVisible();
      await toggle.click();
      const menu = page.getByRole("dialog", { name: "Dashboard navigation" });
      await expect(menu.getByRole("button", { name: "Dashboard" })).toBeVisible();
      await menu.getByRole("button", { name: "Dashboard" }).click();
      await expect(menu).toBeHidden();
    } else {
      await expect(sidebar).toBeVisible();
      await expect(toggle).toBeHidden();
    }

    const layout = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      cardRadius: getComputedStyle(document.querySelector(".iea-main-panel .iea-card")).borderRadius,
    }));
    expect(layout.document).toBeLessThanOrEqual(layout.viewport);
    expect(layout.cardRadius).toBe(viewport.width <= 767 ? "17px" : "20px");
  }
});


test("desktop Downloads dropdown closes when the pointer leaves the disclosure", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/");
  const dropdown = page.locator("details.iea-downloads-dropdown").first();
  await dropdown.locator("summary").click();
  await expect(dropdown).toHaveAttribute("open", "");
  await page.mouse.move(24, 360);
  await expect(dropdown).not.toHaveAttribute("open", "");
});


test("landing page does not start dashboard API polling before Go to Dashboard is selected", async ({ page }) => {
  await installMockSupabase(page, {
    initialSession: {
      access_token: "tok_existing",
      user: { id: "u-1", email: "trader@example.com" },
    },
  });
  let apiRequests = 0;
  page.on("request", (request) => {
    if (/\/api\//.test(request.url())) apiRequests += 1;
  });

  await page.goto("/");
  const openDashboard = page.locator("#iea-auth-buttons").getByRole("link", { name: "Go to Dashboard" });
  await expect(openDashboard).toBeVisible();
  await page.waitForTimeout(1200);
  expect(apiRequests, "public landing must not run hidden dashboard telemetry or chart polling").toBe(0);

  await openDashboard.click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.locator("body")).toHaveClass(/iea-mode-dashboard/);
  await expect.poll(() => apiRequests).toBeGreaterThan(0);
});
