/* Rotating, accessible marketing headlines for the public landing hero. */
(function () {
  "use strict";

  if (typeof window === "undefined" || typeof document === "undefined") return;

  var phrases = [
    "Trade with Structure, Discipline, and Built-In Risk Protection",
    "Trade Smarter with Precision, Control, and Risk-First Protection",
    "Bring Institutional Discipline to Every Trading Decision",
    "Navigate the Markets with Clarity, Confidence, and Control",
    "Build Consistency with Structured Strategies and Intelligent Risk Management"
  ];
  var reduceMotion = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

  function initialize(headline) {
    if (headline.dataset.ieaShuffleReady === "true") return;
    var text = headline.querySelector(".iea-hero-phrase");
    if (!text) return;

    headline.dataset.ieaShuffleReady = "true";
    var current = phrases.indexOf(text.textContent.trim());
    if (current < 0) current = 0;

    function chooseNext() {
      var next = current;
      while (next === current) {
        next = Math.floor(Math.random() * phrases.length);
      }
      return next;
    }

    function isActive() {
      return headline.isConnected &&
        document.body.classList.contains("iea-mode-public") &&
        headline.getClientRects().length > 0 &&
        document.visibilityState !== "hidden";
    }

    function scheduleNext() {
      window.setTimeout(function () {
        if (!headline.isConnected) return;
        if (!isActive()) {
          scheduleNext();
          return;
        }

        var next = chooseNext();
        if (reduceMotion && reduceMotion.matches) {
          current = next;
          text.textContent = phrases[current];
          scheduleNext();
          return;
        }

        text.classList.add("is-changing");
        window.setTimeout(function () {
          if (!headline.isConnected) return;
          current = next;
          text.textContent = phrases[current];
          window.requestAnimationFrame(function () {
            text.classList.remove("is-changing");
            scheduleNext();
          });
        }, 390);
      }, 5000);
    }

    scheduleNext();
  }

  function scan(node) {
    if (!node) return;
    if (node.nodeType === 1 && node.matches("[data-iea-hero-shuffle]")) initialize(node);
    if (node.querySelectorAll) {
      node.querySelectorAll("[data-iea-hero-shuffle]").forEach(initialize);
    }
  }

  function start() {
    scan(document);
    var observer = new MutationObserver(function (records) {
      records.forEach(function (record) {
        record.addedNodes.forEach(scan);
      });
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
