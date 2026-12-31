(() => {
  "use strict";

  const BREAKPOINT = 1023;
  const DOCK_ID = "iea-global-mobile-bottom-nav";
  const HEADER_ID = "iea-global-mobile-header";
  const SELECTOR = '[data-testid="terminal-hover-sidebar"]';
  let sidebarObserver = null;
  let observedSidebar = null;

  const icon = (name) => {
    const paths = {
      dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
      signals: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
      positions: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 13h5M8 17h3"/>',
      history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
      terminal: '<path d="M4 5h16v14H4z"/><path d="m7 9 3 3-3 3M12 15h4"/>'
    };
    return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + (paths[name] || paths.dashboard) + "</svg>";
  };

  function routeButtons(sidebar) {
    const nav = sidebar && sidebar.querySelector('nav[aria-label="Screen Navigation"]');
    if (!nav) return [];
    return Array.from(nav.querySelectorAll('button[aria-label]')).filter((button) => {
      const label = (button.getAttribute("aria-label") || "").trim();
      return label && !/sign.?out|pin navigation|help|download/i.test(label);
    });
  }

  function chooseItems(sidebar) {
    const buttons = routeButtons(sidebar);
    const preferred = [
      { key: "dashboard", label: "Dashboard", pattern: /^dashboard$/i },
      { key: "signals", label: "Signals", pattern: /signals?/i },
      { key: "positions", label: "Positions", pattern: /positions?/i },
      { key: "history", label: "History", pattern: /history/i },
      { key: "terminal", label: "MT5 Terminal", pattern: /(mt5|meta\s*trader\s*5|terminal)/i }
    ];
    return preferred.flatMap((entry) => {
      const button = buttons.find((candidate) =>
        entry.pattern.test(candidate.getAttribute("aria-label") || "")
      );
      return button ? [{ ...entry, button }] : [];
    });
  }

  function createShell() {
    if (document.getElementById(HEADER_ID)) return;
    const header = document.createElement("header");
    header.id = HEADER_ID;
    header.className = "iea-global-mobile-header";
    header.setAttribute("aria-label", "Institutional EA mobile header");

    const brand = document.createElement("div");
    brand.className = "iea-global-mobile-brand";
    brand.innerHTML = '<img src="/institutional-ea-logo.png" alt="" /><span><strong>Institutional EA</strong><small data-iea-page-title>Trading workspace</small></span>';

    const status = document.createElement("div");
    status.className = "iea-global-mobile-status";
    status.setAttribute("aria-live", "polite");
    status.textContent = "Workspace";

    header.append(brand, status);
    document.body.appendChild(header);

    const dock = document.createElement("nav");
    dock.id = DOCK_ID;
    dock.className = "iea-global-mobile-nav";
    dock.setAttribute("aria-label", "Mobile primary navigation");
    const help = document.createElement("span");
    help.id = "iea-global-mobile-nav-help";
    help.className = "iea-visually-hidden";
    help.textContent = "Primary sections: Dashboard, Signals, Positions, History and MT5 Terminal. Open the menu in the header for other authorized sections.";
    dock.appendChild(help);
    dock.setAttribute("aria-describedby", help.id);
    document.body.appendChild(dock);
  }

  function updateShell() {
    const active = document.body.classList.contains("iea-mode-dashboard");
    const compact = window.innerWidth <= BREAKPOINT;
    const header = document.getElementById(HEADER_ID);
    const dock = document.getElementById(DOCK_ID);
    const toggle = document.getElementById("iea-dashboard-menu-toggle");

    if (!active || !compact) {
      if (header) header.hidden = true;
      if (dock) dock.hidden = true;
      if (toggle) {
        toggle.style.position = "";
        toggle.style.top = "";
        toggle.style.left = "";
        toggle.style.right = "";
        if (header && toggle.parentElement === header) document.body.appendChild(toggle);
      }
      return;
    }

    createShell();
    const liveHeader = document.getElementById(HEADER_ID);
    const liveDock = document.getElementById(DOCK_ID);
    liveHeader.hidden = false;
    liveDock.hidden = false;

    const menuToggle = document.getElementById("iea-dashboard-menu-toggle");
    if (menuToggle && menuToggle.parentElement !== liveHeader) liveHeader.insertBefore(menuToggle, liveHeader.firstChild);

    const sidebar = document.querySelector(SELECTOR);
    const buttons = routeButtons(sidebar);
    const items = chooseItems(sidebar);
    const current = buttons.find((button) => button.getAttribute("aria-current") === "page");
    const pageTitle = liveHeader.querySelector("[data-iea-page-title]");
    if (pageTitle) pageTitle.textContent = current ? (current.getAttribute("aria-label") || "Dashboard") : "Dashboard";

    const liveStatus = document.querySelector(".iea-dashboard-header-status");
    const statusHost = liveHeader.querySelector(".iea-global-mobile-status");
    if (statusHost) {
      statusHost.replaceChildren();
      if (liveStatus) {
        const clone = liveStatus.cloneNode(true);
        clone.classList.add("iea-global-mobile-status-chip");
        statusHost.appendChild(clone);
      } else statusHost.textContent = "Workspace";
    }

    const help = liveDock.querySelector("#iea-global-mobile-nav-help");
    const existing = Array.from(liveDock.querySelectorAll("button[data-nav-key]"));
    const sameDestinations = existing.length === items.length &&
      existing.every((button, index) => button.dataset.navKey === items[index].key);
    if (!sameDestinations) {
      liveDock.replaceChildren(help);
      items.forEach((item) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "iea-global-mobile-nav-item";
        button.dataset.navKey = item.key;
        button.setAttribute("aria-label", item.label);
        if (item.key === "terminal") {
          button.innerHTML = icon(item.key) + '<span class="iea-mobile-nav-terminal-label"><span>MT5</span><span>Terminal</span></span>';
        } else {
          button.innerHTML = icon(item.key) + "<span></span>";
          button.querySelector("span").textContent = item.label;
        }
        button.addEventListener("click", () => button.__ieaRouteButton?.click());
        liveDock.appendChild(button);
      });
    }
    const navButtons = Array.from(liveDock.querySelectorAll("button[data-nav-key]"));
    navButtons.forEach((button, index) => {
      const item = items[index];
      button.__ieaRouteButton = item.button;
      if (item.button.getAttribute("aria-current") === "page") {
        button.setAttribute("aria-current", "page");
      } else {
        button.removeAttribute("aria-current");
      }
    });
  }

  function observeSidebar() {
    const sidebar = document.querySelector(SELECTOR);
    if (sidebar === observedSidebar) return;
    if (sidebarObserver) sidebarObserver.disconnect();
    observedSidebar = sidebar;
    if (sidebar) {
      sidebarObserver = new MutationObserver(updateShell);
      sidebarObserver.observe(sidebar, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-current", "aria-label"] });
    }
  }

  function start() {
    const root = document.getElementById("root") || document.body;
    const rootObserver = new MutationObserver(() => {
      observeSidebar();
      updateShell();
    });
    rootObserver.observe(root, { childList: true, subtree: true });
    const bodyObserver = new MutationObserver(updateShell);
    bodyObserver.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("resize", updateShell, { passive: true });
    window.addEventListener("locationchange", updateShell);
    observeSidebar();
    updateShell();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
