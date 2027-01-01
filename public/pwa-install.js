(function () {
  "use strict";
  var deferredInstallPrompt = null, banner = null, message = null, installButton = null;
  var dismissedThisSession = false, installed = false;
  function isStandalone() {
    return installed || (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  }
  function isPublicPage() {
    var path = window.location.pathname.replace(/\/+$/, "") || "/";
    return document.body && document.body.classList.contains("iea-mode-public") &&
      !/^\/(?:dashboard|sign-in|sign-up|forgot-password|reset-password|auth)(?:\/|$)/.test(path);
  }
  function setVisible(visible) {
    if (!banner) return;
    banner.hidden = !visible;
    banner.setAttribute("aria-hidden", visible ? "false" : "true");
  }
  function updateCopy() {
    if (!message || !installButton) return;
    var appleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    var safariMac = /Macintosh/i.test(navigator.userAgent) && /Safari/i.test(navigator.userAgent) && !/Chrome|Chromium|Edg/i.test(navigator.userAgent);
    if (deferredInstallPrompt) {
      message.textContent = "Install Institutional EA for a dedicated app experience on this device.";
      installButton.textContent = "Install app";
    } else if (appleMobile) {
      message.textContent = "Add Institutional EA to your Home Screen: tap Share, then choose “Add to Home Screen”.";
      installButton.textContent = "How to install";
    } else if (safariMac) {
      message.textContent = "In Safari, choose File → Add to Dock to install Institutional EA on your Mac.";
      installButton.textContent = "How to install";
    } else {
      message.textContent = "Install Institutional EA for quick, app-style access. Open your browser menu and choose Install app or Add to Home Screen.";
      installButton.textContent = "How to install";
    }
  }
  function instructions() {
    if (!message) return;
    var appleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    var safariMac = /Macintosh/i.test(navigator.userAgent) && /Safari/i.test(navigator.userAgent) && !/Chrome|Chromium|Edg/i.test(navigator.userAgent);
    if (appleMobile) message.textContent = "To install: tap Share in Safari, scroll the share sheet, choose “Add to Home Screen”, then confirm.";
    else if (safariMac) message.textContent = "To install: in Safari's menu bar, select File → Add to Dock, then confirm.";
    else message.textContent = "To install: open your browser menu (⋮ or ⋯) and choose “Install Institutional EA” or “Add to Home Screen”.";
  }
  async function install() {
    if (!deferredInstallPrompt) { instructions(); return; }
    var promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    updateCopy();
    try {
      await promptEvent.prompt();
      var choice = await promptEvent.userChoice;
      if (choice && choice.outcome === "accepted") { dismissedThisSession = true; setVisible(false); }
      else updateCopy();
    } catch (_) { instructions(); }
  }
  function sync() { setVisible(!isStandalone() && !dismissedThisSession && isPublicPage()); updateCopy(); }
  function init() {
    banner = document.createElement("aside");
    banner.id = "iea-pwa-install-banner";
    banner.className = "iea-pwa-install-banner";
    banner.setAttribute("role", "region");
    banner.setAttribute("aria-label", "Install Institutional EA");
    banner.hidden = true;
    banner.innerHTML = '<div class="iea-pwa-install-brand"><img src="/institutional-ea-logo.png" alt="" width="42" height="42" /><div><strong>Get the Institutional EA app</strong><span>Install for faster, app-style access.</span></div></div><p class="iea-pwa-install-message" id="iea-pwa-install-message"></p><div class="iea-pwa-install-actions"><button type="button" class="iea-pwa-install-primary" id="iea-pwa-install-action">Install app</button><button type="button" class="iea-pwa-install-dismiss" id="iea-pwa-install-dismiss">Not now</button></div>';
    document.body.appendChild(banner);
    message = banner.querySelector("#iea-pwa-install-message");
    installButton = banner.querySelector("#iea-pwa-install-action");
    installButton.addEventListener("click", install);
    banner.querySelector("#iea-pwa-install-dismiss").addEventListener("click", function () { dismissedThisSession = true; setVisible(false); });
    sync();
    if (window.MutationObserver) new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("pageshow", sync);
    window.addEventListener("popstate", sync);
    window.addEventListener("beforeinstallprompt", function (event) { event.preventDefault(); deferredInstallPrompt = event; sync(); });
    window.addEventListener("appinstalled", function () { installed = true; dismissedThisSession = true; sync(); });
    if ("serviceWorker" in navigator) window.addEventListener("load", function () {
      navigator.serviceWorker.register("/service-worker.js", { scope: "/" }).catch(function (error) {
        console.warn("Institutional EA static asset worker registration failed.", error);
      });
    }, { once: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
