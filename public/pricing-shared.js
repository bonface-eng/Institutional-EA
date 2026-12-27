/**
 * Shared single source of truth for Institutional EA pricing plans, comparison table,
 * pricing FAQ, and the Account & Billing "Your plan" summary card.
 * Used identically by the landing page, /pricing page, and dashboard Account & Billing.
 * Flat minimalist design tokens only — zero wallet/crypto addresses.
 */
(function () {
  "use strict";

  var PLANS = [
    {
      code: "free_trial",
      name: "Free Trial",
      badge: "Try Everything",
      price: "$0",
      period: "/ 24 hours",
      description: "24 hours of full access. No payment required.",
      ctaLabel: "Start Free Trial",
      ctaVariant: "secondary",
      recommended: false,
      features: [
        { included: true, text: "Unlimited trade entries" },
        { included: true, text: "Live charts and full market analysis" },
        { included: true, text: "Complete dashboard and risk protection" },
        { included: true, text: "One trial per account, starts automatically" },
      ],
    },
    {
      code: "starter",
      name: "Starter",
      badge: "One-Time Payment",
      price: "$499",
      period: "one-time",
      description: "$499 one-time payment. 3 trade entries per day. Does not include live charts and market analysis.",
      ctaLabel: "Get Starter",
      ctaVariant: "secondary",
      recommended: false,
      features: [
        { included: true, text: "3 trade entries per UTC day" },
        { included: true, text: "Dashboard, positions, history & alerts" },
        { included: true, text: "Built-in risk protection controls" },
        { included: false, text: "No live charts or market analysis" },
      ],
    },
    {
      code: "unlimited",
      name: "Unlimited",
      badge: "Most Popular",
      price: "$999",
      period: "one-time",
      description: "$999 one-time payment. Unlimited trade entries. Every feature, including live charts and full market analysis.",
      ctaLabel: "Get Unlimited",
      ctaVariant: "primary",
      recommended: true,
      features: [
        { included: true, text: "Unlimited trade entries every day" },
        { included: true, text: "Live charts & full zone analysis" },
        { included: true, text: "Every dashboard feature, zero limits" },
        { included: true, text: "Upgrade from Starter for just $500" },
      ],
    },
  ];

  var COMPARISON_ROWS = [
    ["Trade entries per day", "3 (resets 00:00 UTC)", "Unlimited", "Unlimited"],
    ["Live charts & market analysis", true, false, true],
    ["Trading dashboard & history", true, true, true],
    ["Built-in risk protection", true, true, true],
    ["Support & platform updates", true, true, true],
  ];

  var FAQS = [
    {
      q: "How does the 24-hour free trial work?",
      a: "Your 24-hour trial starts automatically the first time you open the dashboard after verifying your account. You get full access to every feature with no payment required. Each account receives one trial.",
    },
    {
      q: "What happens when my free trial ends?",
      a: "After 24 hours, dashboard access pauses and you will see a screen to choose either Starter ($499 one-time) or Unlimited ($999 one-time). Your account and history stay safe.",
    },
    {
      q: "What does one-time payment mean?",
      a: "You pay once with no recurring monthly charge. Starter and Unlimited are both one-time purchases confirmed after payment verification.",
    },
    {
      q: "When does the daily entry limit reset?",
      a: "On the Starter plan, your 3 trade entries reset every day at 00:00 UTC. The Unlimited plan has no daily limits.",
    },
    {
      q: "Can I upgrade from Starter to Unlimited later?",
      a: "Yes. Active Starter members pay only the $500 difference to upgrade to Unlimited and unlock live charts, full market analysis, and unlimited daily entries.",
    },
  ];

  var PLAN_RANK = { free_trial: 1, starter: 2, unlimited: 3 };

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderCell(val) {
    if (val === true) return '<span style="color:var(--iea-profit,#22c55e);font-weight:700">&#10003;</span>';
    if (val === false) return '<span style="color:var(--iea-text-muted,#71717a);font-weight:700">&#10005;</span>';
    return esc(val);
  }

  function renderPricingSection(opts) {
    opts = opts || {};
    var signedIn = Boolean(opts.signedIn);
    var currentPlan = opts.currentPlan || null;
    var currentStatus = opts.currentStatus || null;
    var isAccountView = Boolean(opts.isAccountView);
    var includeFaq = Boolean(opts.includeFaq);
    var includeComparison = opts.includeComparison !== false;

    var cards =
      '<div class="iea-pricing-grid">' +
      PLANS.map(function (p) {
        var isCurrent = isAccountView && currentPlan === p.code && (currentStatus === "active" || currentStatus === "trialing");
        var isLower = isAccountView && currentPlan && (currentStatus === "active" || currentStatus === "trialing") && (PLAN_RANK[p.code] || 0) < (PLAN_RANK[currentPlan] || 0);
        var isUpgrade = isAccountView && currentPlan && (currentStatus === "active" || currentStatus === "trialing") && (PLAN_RANK[p.code] || 0) > (PLAN_RANK[currentPlan] || 0);
        var badgeText = isCurrent ? "Current plan" : p.badge;
        var priceText = isUpgrade && currentPlan === "starter" && p.code === "unlimited" ? "$500" : p.price;
        var periodText = isUpgrade && currentPlan === "starter" && p.code === "unlimited" ? "upgrade" : p.period;

        var ctaHtml;
        if (isCurrent) {
          ctaHtml =
            '<button type="button" disabled class="iea-btn iea-btn-secondary iea-btn-lg" style="width:100%;opacity:0.6;cursor:not-allowed">Current plan</button>';
        } else if (isLower) {
          ctaHtml =
            '<button type="button" disabled class="iea-btn iea-btn-secondary iea-btn-lg" style="width:100%;opacity:0.45;cursor:not-allowed">Included</button>';
        } else if (isUpgrade || (isAccountView && (currentStatus === "expired" || currentStatus === "none" || !currentPlan))) {
          var label = isUpgrade ? "Upgrade" : p.ctaLabel;
          var cls = p.recommended ? "iea-btn-primary" : "iea-btn-secondary";
          ctaHtml =
            '<a class="iea-btn ' + cls + ' iea-btn-lg" href="/pricing" data-iea-nav style="width:100%">' + esc(label) + "</a>";
        } else if (p.code === "free_trial") {
          ctaHtml =
            '<a class="iea-btn iea-btn-secondary iea-btn-lg" href="' + (signedIn ? "/dashboard" : "/get-started") + '" data-iea-nav style="width:100%">' + esc(signedIn ? "Go to Dashboard" : p.ctaLabel) + "</a>";
        } else {
          var btnCls = p.recommended ? "iea-btn-primary" : "iea-btn-secondary";
          var dest = signedIn ? "/pricing" : "/sign-up";
          ctaHtml =
            '<a class="iea-btn ' + btnCls + ' iea-btn-lg" href="' + dest + '" data-iea-nav style="width:100%">' + esc(p.ctaLabel) + "</a>";
        }

        var items = p.features
          .map(function (f) {
            return f.included
              ? '<li><span class="iea-checklist-check">&#10003;</span><span>' + esc(f.text) + "</span></li>"
              : '<li><span class="iea-cross">&#10005;</span><span style="color:var(--iea-shell-subtle,var(--iea-text-muted,#71717a))">' + esc(f.text) + "</span></li>";
          })
          .join("");

        return (
          '<article class="iea-tier-card' + (p.recommended && !isAccountView ? " recommended" : isCurrent ? " recommended" : "") + '">' +
            '<span class="iea-tier-badge">' + esc(badgeText) + "</span>" +
            '<h3 style="margin:0;font-size:1.2rem;font-weight:750;">' + esc(p.name) + "</h3>" +
            '<div class="iea-price-value"><span class="iea-price-amount">' + esc(priceText) + '</span><span class="iea-price-period">' + esc(periodText) + "</span></div>" +
            '<p style="color:var(--iea-shell-muted,var(--iea-text-secondary,#a1a1aa));font-size:0.9rem;line-height:1.55;margin:0 0 1rem;">' + esc(p.description) + "</p>" +
            '<ul class="iea-checklist">' + items + "</ul>" +
            '<div class="iea-hero-actions">' + ctaHtml + "</div>" +
          "</article>"
        );
      }).join("") +
      "</div>";

    var comparison = "";
    if (includeComparison) {
      comparison =
        '<section class="iea-pricing-comparison" aria-labelledby="iea-comparison-title">' +
          '<div class="iea-comparison-intro">' +
            '<div><span class="iea-comparison-eyebrow">Choose your access</span><h2 id="iea-comparison-title">Compare every plan</h2><p>See exactly what is included before you get started.</p></div>' +
            '<span class="iea-comparison-note">One-time plans. No recurring fees.</span>' +
          '</div>' +
          '<div class="iea-comparison-grid" role="table" aria-label="Plan feature comparison">' +
            '<div class="iea-comparison-head" role="row">' +
              '<div class="iea-comparison-feature-head" role="columnheader">Platform features</div>' +
              '<div class="iea-comparison-plan-head" role="columnheader"><span>Free Trial</span><strong>$0</strong><small>24 hours</small></div>' +
              '<div class="iea-comparison-plan-head" role="columnheader"><span>Starter</span><strong>$499</strong><small>One-time</small></div>' +
              '<div class="iea-comparison-plan-head iea-comparison-plan-featured" role="columnheader"><span>Unlimited</span><strong>$999</strong><small>One-time · Full access</small></div>' +
            '</div>' +
            COMPARISON_ROWS.map(function (row) {
              return (
                '<div class="iea-comparison-row" role="row">' +
                  '<div class="iea-comparison-feature" role="rowheader">' + esc(row[0]) + '</div>' +
                  [1, 2, 3].map(function (index) {
                    var value = row[index];
                    var included = value === true;
                    var excluded = value === false;
                    var content = included
                      ? '<span class="iea-comparison-check" aria-hidden="true">&#10003;</span><span class="iea-comparison-sr">Included</span>'
                      : excluded
                        ? '<span class="iea-comparison-cross" aria-hidden="true">&#10005;</span><span class="iea-comparison-sr">Not included</span>'
                        : '<span class="iea-comparison-value-text">' + esc(value) + '</span>';
                    return '<div class="iea-comparison-value" role="cell" data-plan="' + ['Free Trial', 'Starter', 'Unlimited'][index - 1] + '">' + content + '</div>';
                  }).join('') +
                '</div>'
              );
            }).join('') +
          '</div>' +
          '<p class="iea-comparison-footnote">Starter allowances reset daily at 00:00 UTC. Upgrade from Starter to Unlimited at any time for the $500 difference.</p>' +
        '</section>';
    }

    var faq = "";
    if (includeFaq) {
      faq =
        '<div class="iea-section-head" style="margin-top:3.5rem"><h2>Pricing Questions</h2><p>Clear answers before you choose a plan.</p></div>' +
        '<div class="iea-faq-list">' +
          FAQS.map(function (item) {
            return '<details class="iea-faq-item"><summary>' + esc(item.q) + "</summary><p>" + esc(item.a) + "</p></details>";
          }).join("") +
        "</div>";
    }

    return cards + comparison + faq;
  }

  function formatLocalDate(iso) {
    if (!iso) return "—";
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return "—";
      return d.toLocaleString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZoneName: "short",
      });
    } catch (_) {
      return "—";
    }
  }

  function renderAccountSummaryCard(snap) {
    if (!snap || !snap.loaded) {
      return (
        '<div class="iea-plan-summary" aria-busy="true">' +
          '<div class="iea-skel" style="width:140px;height:14px;margin-bottom:12px;"></div>' +
          '<div class="iea-skel" style="width:220px;height:28px;margin-bottom:16px;"></div>' +
          '<div class="iea-skel-grid">' +
            '<div class="iea-skel" style="height:54px;"></div>' +
            '<div class="iea-skel" style="height:54px;"></div>' +
            '<div class="iea-skel" style="height:54px;"></div>' +
          "</div>" +
        "</div>"
      );
    }

    var planLabel = snap.planName || (snap.plan === "free_trial" ? "Free Trial" : snap.plan === "starter" ? "Starter" : snap.plan === "unlimited" ? "Unlimited" : "No active plan");
    var statusLabel = "Inactive";
    var statusTone = "neutral";
    if (snap.status === "active") { statusLabel = "Active"; statusTone = "profit"; }
    else if (snap.status === "trialing") { statusLabel = "Trial"; statusTone = "accent"; }
    else if (snap.status === "expired") { statusLabel = "Expired"; statusTone = "danger"; }
    else if (snap.status === "pending_payment") { statusLabel = "Pending confirmation"; statusTone = "warning"; }

    var startDate = snap.activatedAt ? formatLocalDate(snap.activatedAt) : (snap.trialStartedAt ? formatLocalDate(snap.trialStartedAt) : "—");
    var expiryLine = "—";
    var subNote = "";

    if (snap.status === "trialing" && snap.trialEndsAt) {
      expiryLine = formatLocalDate(snap.trialEndsAt);
      subNote = "Time remaining: " + (snap.trialTimeRemaining || "00:00:00");
    } else if (snap.status === "expired") {
      expiryLine = snap.expiresAt || snap.trialEndsAt ? formatLocalDate(snap.expiresAt || snap.trialEndsAt) : "Ended";
      subNote = "Your access has ended";
    } else if ((snap.plan === "starter" || snap.plan === "unlimited") && snap.status === "active") {
      expiryLine = snap.expiresAt ? formatLocalDate(snap.expiresAt) : "Lifetime access, no expiry";
    } else if (snap.status === "pending_payment") {
      expiryLine = "Awaiting confirmation";
      subNote = "Thank you. We are confirming your payment and will activate your plan shortly.";
    }

    var entriesText = "—";
    if (snap.plan === "starter" && snap.status === "active") {
      entriesText = (snap.entriesUsedToday || 0) + " of 3 entries used today";
    } else if (snap.plan === "unlimited" && snap.status === "active") {
      entriesText = "Unlimited";
    } else if (snap.status === "trialing") {
      entriesText = "Unlimited during trial";
    } else if (snap.status === "expired") {
      entriesText = "0 available";
    }

    var badgeBg = statusTone === "profit" ? "var(--iea-profit-soft,#052e16)" : statusTone === "danger" ? "var(--iea-danger-soft,#2a0a0a)" : statusTone === "warning" ? "var(--iea-warning-soft,#261a05)" : "var(--iea-accent-primary-soft,#0f172a)";
    var badgeFg = statusTone === "profit" ? "var(--iea-profit,#22c55e)" : statusTone === "danger" ? "var(--iea-danger,#ef4444)" : statusTone === "warning" ? "var(--iea-warning,#f59e0b)" : "var(--iea-accent-primary,#60a5fa)";
    var badgeBorder = statusTone === "profit" ? "var(--iea-profit-border,#166534)" : statusTone === "danger" ? "var(--iea-danger-border,#7f1d1d)" : statusTone === "warning" ? "var(--iea-warning-border,#854d0e)" : "var(--iea-accent-primary-border,#1e3a8a)";

    return (
      '<section class="iea-plan-summary" aria-label="Your plan">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:0.75rem;margin-bottom:1.15rem;">' +
          '<div>' +
            '<div style="font-size:0.72rem;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:var(--iea-text-muted,#71717a);margin-bottom:0.25rem;">Your plan</div>' +
            '<h2 style="margin:0;font-size:1.5rem;font-weight:800;color:var(--iea-text-primary,#fafafa);">' + esc(planLabel) + "</h2>" +
          "</div>" +
          '<span style="display:inline-flex;align-items:center;padding:0.28rem 0.75rem;border-radius:999px;font-size:0.76rem;font-weight:700;background:' + badgeBg + ";color:" + badgeFg + ";border:1px solid " + badgeBorder + ';">' + esc(statusLabel) + "</span>" +
        "</div>" +
        '<div class="iea-plan-meta-grid">' +
          '<div class="iea-plan-meta-box">' +
            '<div class="iea-plan-meta-label">Start / Purchase Date</div>' +
            '<div class="iea-plan-meta-val">' + esc(startDate) + "</div>" +
          "</div>" +
          '<div class="iea-plan-meta-box">' +
            '<div class="iea-plan-meta-label">Expiry</div>' +
            '<div class="iea-plan-meta-val">' + esc(expiryLine) + "</div>" +
            (subNote ? '<div style="font-size:0.78rem;margin-top:0.2rem;color:' + (snap.status === "expired" ? "var(--iea-danger,#f87171)" : "var(--iea-text-secondary,#a1a1aa)") + ';font-family:monospace;">' + esc(subNote) + "</div>" : "") +
          "</div>" +
          '<div class="iea-plan-meta-box">' +
            '<div class="iea-plan-meta-label">Daily Entries</div>' +
            '<div class="iea-plan-meta-val">' + esc(entriesText) + "</div>" +
          "</div>" +
        "</div>" +
        '<div style="margin-top:1.25rem;padding-top:1rem;border-top:1px solid var(--iea-border-subtle,#222);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:0.75rem;">' +
          '<span style="font-size:0.86rem;color:var(--iea-text-secondary,#a1a1aa);">To complete your purchase, choose a plan on our pricing page. Need help? <a href="/contact" data-iea-nav style="color:var(--iea-accent-primary,#60a5fa);text-decoration:underline;">Contact our support team.</a></span>' +
          '<a href="/pricing" data-iea-nav class="iea-btn iea-btn-primary" style="text-decoration:none">View Pricing</a>' +
        "</div>" +
      "</section>"
    );
  }

  window.__IEA_PRICING__ = {
    PLANS: PLANS,
    COMPARISON_ROWS: COMPARISON_ROWS,
    FAQS: FAQS,
    renderPricingSection: renderPricingSection,
    renderAccountSummaryCard: renderAccountSummaryCard,
    formatLocalDate: formatLocalDate,
  };
})();
