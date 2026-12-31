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
      terminal: '<path d="M4 5h16v14H4z"/><path d="m7 9 3 3-3 3M12 15h4"/>',
      accounts: '<circle cx="9" cy="8" r="3"/><path d="M3 20c.4-3.2 2.4-5 6-5s5.6 1.8 6 5M16 5.5a3 3 0 0 1 0 5.8M18 15c1.8.7 2.8 2.2 3 5"/>',
      settings: '<circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.8 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.8-1l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.8-1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.8 1l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1 0 2Z"/>',
      more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'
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
    const pick = (pattern) => buttons.find((button) => pattern.test(button.getAttribute("aria-label") || ""));
    const preferred = [
      { key: "dashboard", label: "Dashboard", pattern: /^dashboard$/i },
      { key: "terminal", label: "MT5 Terminal", pattern: /(mt5|terminal)/i },
      { key: "accounts", label: "Accounts", pattern: /accounts?/i },
      { key: "settings", label: "Settings", pattern: /settings?/i }
    ];
    const selected = [];
    preferred.forEach((entry) => {
      const button = pick(entry.pattern);
      if (button && !selected.some((item) => item.button === button)) {
        selected.push({ ...entry, label: button.getAttribute("aria-label") || entry.label, button });
      }
    });
    buttons.forEach((button) => {
      if (selected.length >= 4 || selected.some((item) => item.button === button)) return;
      selected.push({ key: "route-" + selected.length, label: button.getAttribute("aria-label") || "", button });
    });
    return selected.slice(0, 4);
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
    help.textContent = "Select a workspace section. More opens the full authorized navigation.";
    dock.appendChild(help);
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
    liveDock.replaceChildren(help);
    items.forEach((item) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "iea-global-mobile-nav-item";
      button.setAttribute("aria-label", item.label);
      if (item.button.getAttribute("aria-current") === "page") button.setAttribute("aria-current", "page");
      button.innerHTML = icon(item.key) + "<span></span>";
      button.querySelector("span").textContent = item.label;
      button.addEventListener("click", () => item.button.click());
      liveDock.appendChild(button);
    });

    const more = document.createElement("button");
    more.type = "button";
    more.className = "iea-global-mobile-nav-item iea-global-mobile-nav-more";
    more.setAttribute("aria-label", "More navigation");
    more.innerHTML = icon("more") + "<span>More</span>";
    more.addEventListener("click", () => {
      const menu = document.getElementById("iea-dashboard-menu-toggle");
      if (menu) menu.click();
    });
    liveDock.appendChild(more);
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