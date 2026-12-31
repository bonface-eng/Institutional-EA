/* MT5 account access form. UI-only until the protected VPS provisioning API is deployed. */
(function () {
  "use strict";
  const FORM_ID = "iea-mt5-account-access";
  const TITLE = "MT5 Terminals";

  function buildForm() {
    const card = document.createElement("section");
    card.id = FORM_ID;
    card.className = "iea-card iea-mt5-access-card";
    card.setAttribute("aria-labelledby", "iea-mt5-access-title");
    card.innerHTML = `
      <div class="iea-mt5-access-head">
        <div>
          <div class="iea-mt5-access-eyebrow">ACCOUNT MANAGEMENT</div>
          <h3 id="iea-mt5-access-title">Connect an MT5 account</h3>
          <p>Add a broker account for secure authorization and synchronization.</p>
        </div>
        <span class="iea-mt5-access-count">MULTI-ACCOUNT READY</span>
      </div>
      <form class="iea-mt5-access-form" autocomplete="off" novalidate>
        <label class="iea-mt5-field">
          <span>Account login ID</span>
          <input name="login" inputmode="numeric" autocomplete="off" spellcheck="false"
            placeholder="Enter your MT5 account number" required maxlength="32" />
        </label>
        <label class="iea-mt5-field">
          <span>Broker server</span>
          <input name="server" autocomplete="off" spellcheck="false"
            placeholder="e.g. BrokerName-Demo" required maxlength="128" />
        </label>
        <label class="iea-mt5-field iea-mt5-password-field">
          <span>MT5 trading password</span>
          <span class="iea-mt5-password-wrap">
            <input name="password" type="password" autocomplete="new-password"
              placeholder="Enter your MT5 password" required maxlength="256" />
            <button type="button" class="iea-mt5-reveal" aria-label="Show password"
              aria-pressed="false">Show</button>
          </span>
        </label>
        <div class="iea-mt5-access-notice" role="status">
          <strong>Secure authorization is not active yet.</strong>
          <span>The protected VPS credential-provisioning endpoint must be installed before credentials can be submitted. This form does not send or save passwords.</span>
        </div>
        <div class="iea-mt5-access-actions">
          <button type="submit" disabled aria-disabled="true">Authorize &amp; synchronize</button>
          <span>Authorization becomes available after VPS setup.</span>
        </div>
      </form>
    `;
    const password = card.querySelector('input[name="password"]');
    const reveal = card.querySelector(".iea-mt5-reveal");
    reveal.addEventListener("click", function () {
      const visible = password.type === "password";
      password.type = visible ? "text" : "password";
      reveal.textContent = visible ? "Hide" : "Show";
      reveal.setAttribute("aria-label", visible ? "Hide password" : "Show password");
      reveal.setAttribute("aria-pressed", String(visible));
    });
    card.querySelector("form").addEventListener("submit", function (event) {
      event.preventDefault();
    });
    return card;
  }

  function mount() {
    if (document.getElementById(FORM_ID)) return;
    const heading = Array.from(document.querySelectorAll("#root h2"))
      .find((node) => node.textContent.trim() === TITLE);
    const terminalCard = heading && heading.closest(".iea-card");
    if (!terminalCard || !terminalCard.parentElement) return;
    terminalCard.insertAdjacentElement("afterend", buildForm());
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  } else {
    mount();
  }
  const observer = new MutationObserver(mount);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener("pagehide", () => observer.disconnect(), { once: true });
})();
