/* Accessible, one-time scroll reveals for dynamically rendered site surfaces. */
(function () {
  "use strict";

  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (!("IntersectionObserver" in window)) return;

  var motionPreference = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;
  if (motionPreference && motionPreference.matches) return;

  var root = document.documentElement;
  var observed = new WeakSet();
  var selectorGroups = {
    cards: [
      "#iea-public-landing .iea-tier-card",
      "#iea-public-landing .iea-card",
      "#iea-public-landing .iea-grid-2 > *",
      "#iea-public-landing .iea-grid-3 > *",
      "#iea-public-landing .iea-grid-4 > *",
      "#iea-public-landing .iea-comparison-plan-head",
      "#iea-public-landing .iea-comparison-row",
      "#iea-public-landing .iea-faq-item",
      "#iea-auth-page .iea-auth-card",
      "#iea-auth-page .iea-auth-head",
      ".iea-main-panel .iea-plan-summary",
      ".iea-main-panel .iea-plan-meta-box",
      ".iea-main-panel [data-testid*='card']",
      ".iea-main-panel [class*='rounded-xl'][class*='border']",
      ".iea-main-panel [class*='rounded-2xl'][class*='border']"
    ].join(","),
    headings: [
      "#iea-public-landing h1",
      "#iea-public-landing h2",
      "#iea-public-landing h3",
      "#iea-auth-page h1",
      "#iea-auth-page h2",
      ".iea-main-panel h1",
      ".iea-main-panel h2",
      ".iea-main-panel h3"
    ].join(",")
  };

  function isLargeDashboardCard(element) {
    if (!element.closest(".iea-main-panel")) return true;
    if (
      element.matches(".iea-plan-summary, .iea-plan-meta-box, [data-testid*='card']")
    ) return true;

    var rect = element.getBoundingClientRect();
    return rect.width >= 220 && rect.height >= 100 &&
      !element.matches("button, a, input, select, textarea, label");
  }

  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-visible");
      observer.unobserve(entry.target);
    });
  }, {
    root: null,
    rootMargin: "0px 0px -7% 0px",
    threshold: 0.08
  });

  function prepare(element, type, index) {
    if (observed.has(element)) return;
    if (type === "card" && !isLargeDashboardCard(element)) return;
    observed.add(element);
    element.classList.add("iea-motion-reveal");
    if (type === "card") {
      element.classList.add("iea-motion-card");
      element.style.setProperty("--iea-motion-delay", Math.min(index % 4, 3) * 65 + "ms");
    } else {
      element.classList.add("iea-motion-heading");
    }
    observer.observe(element);
  }

  function scan(node) {
    if (!node || (node.nodeType !== 1 && node.nodeType !== 9)) return;
    var cardIndex = 0;
    if (node.nodeType === 1) {
      if (node.matches(selectorGroups.cards)) prepare(node, "card", cardIndex++);
      if (node.matches(selectorGroups.headings)) prepare(node, "heading", 0);
    }
    node.querySelectorAll(selectorGroups.cards).forEach(function (element) {
      prepare(element, "card", cardIndex++);
    });
    node.querySelectorAll(selectorGroups.headings).forEach(function (element) {
      prepare(element, "heading", 0);
    });
  }

  function start() {
    root.classList.add("iea-motion-enabled");
    scan(document);
    var mutations = new MutationObserver(function (records) {
      records.forEach(function (record) {
        if (record.type === "childList") {
          record.addedNodes.forEach(scan);
        } else if (record.type === "attributes") {
          scan(record.target);
        }
      });
    });
    // Dashboard components frequently toggle classes while rendering and responding to input.
    // Those attribute changes do not introduce new reveal targets; observing them caused
    // repeated full-subtree scans and unnecessary main-thread work.
    mutations.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
