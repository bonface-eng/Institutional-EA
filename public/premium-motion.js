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

  function animateHeroHeadline(headline) {
    if (headline.dataset.ieaTypewriterReady === "true") return;
    var words = Array.prototype.slice.call(headline.querySelectorAll(".iea-hero-word"));
    if (!words.length || typeof words[0].animate !== "function") return;

    headline.dataset.ieaTypewriterReady = "true";
    words.forEach(function (word) {
      word.style.opacity = "0";
      word.style.transform = "translate3d(0, .22em, 0) scale(.82)";
      word.style.filter = "blur(5px)";
    });

    function wait(ms) {
      return new Promise(function (resolve) { window.setTimeout(resolve, ms); });
    }

    function isVisiblePublicHeadline() {
      return headline.isConnected &&
        document.body.classList.contains("iea-mode-public") &&
        !document.hidden &&
        headline.getClientRects().length > 0;
    }

    function revealWithoutMotion() {
      words.forEach(function (word) {
        word.style.opacity = "1";
        word.style.transform = "none";
        word.style.filter = "none";
      });
    }

    async function runLoop() {
      while (headline.isConnected) {
        if (motionPreference && motionPreference.matches) {
          revealWithoutMotion();
          return;
        }
        if (!isVisiblePublicHeadline()) {
          await wait(500);
          continue;
        }

        for (var i = 0; i < words.length; i += 1) {
          if (!isVisiblePublicHeadline()) break;
          var word = words[i];
          word.style.opacity = "0";
          word.style.transform = "translate3d(0, .22em, 0) scale(.82)";
          word.style.filter = "blur(5px)";
          var entrance = word.animate([
            { opacity: 0, transform: "translate3d(0, .22em, 0) scale(.82)", filter: "blur(5px)" },
            { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)", filter: "blur(0)" }
          ], {
            duration: 520,
            easing: "cubic-bezier(.2, .75, .25, 1)",
            fill: "forwards"
          });
          await entrance.finished.catch(function () {});
          word.style.opacity = "1";
          word.style.transform = "translate3d(0, 0, 0) scale(1)";
          word.style.filter = "none";
          entrance.cancel();
          await wait(110);
        }

        if (!isVisiblePublicHeadline()) continue;
        await wait(2200);

        var exits = words.map(function (word) {
          var animation = word.animate([
            { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)", filter: "blur(0)" },
            { opacity: 0, transform: "translate3d(0, -.08em, 0) scale(.94)", filter: "blur(3px)" }
          ], {
            duration: 460,
            easing: "cubic-bezier(.4, 0, .2, 1)",
            fill: "forwards"
          });
          return animation.finished.catch(function () {}).then(function () {
            word.style.opacity = "0";
            word.style.transform = "translate3d(0, .22em, 0) scale(.82)";
            word.style.filter = "blur(5px)";
            animation.cancel();
          });
        });
        await Promise.all(exits);
        await wait(420);
      }
    }

    runLoop();
  }

  function scan(node) {
    if (!node || (node.nodeType !== 1 && node.nodeType !== 9)) return;
    var cardIndex = 0;
    if (node.nodeType === 1 && node.matches(".iea-hero-typewriter")) animateHeroHeadline(node);
    node.querySelectorAll(".iea-hero-typewriter").forEach(animateHeroHeadline);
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
    mutations.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "data-testid"]
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
