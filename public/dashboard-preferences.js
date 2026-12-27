// Local display preferences and accessible help. No trading actions are changed.
(() => {
  const terms = [{short:"Bal",full:"Account Balance (closed trade cash balance)",category:"Account & Risk"},{short:"Eq",full:"Account Equity (Balance + Floating P&L)",category:"Account & Risk"},{short:"P&L",full:"Profit & Loss (Realized or Floating)",category:"Account & Risk"},{short:"DD",full:"Drawdown (Peak-to-valley equity decline)",category:"Account & Risk"},{short:"Cap",full:"Hard Maximum Risk / Drawdown Ceiling",category:"Account & Risk"},{short:"Exp",full:"Open Portfolio Exposure across instruments",category:"Account & Risk"},{short:"Lev",full:"Account Margin Leverage ratio (e.g. 1:100)",category:"Account & Risk"},{short:"R / RR",full:"Risk Unit (1R = initial SL risk) / Reward-to-Risk Ratio",category:"Account & Risk"},{short:"Pos",full:"Open Market Position on MT5",category:"Execution & Orders"},{short:"Ord",full:"Pending Limit or Stop Order",category:"Execution & Orders"},{short:"SL / SL+",full:"Stop Loss / Tighten Stop Loss (stops can only move closer)",category:"Execution & Orders"},{short:"BE+",full:"Break-Even Plus cost buffer lock",category:"Execution & Orders"},{short:"TP / TP1 / TP2",full:"Take Profit target (TP1 partial 50%, TP2 final target)",category:"Execution & Orders"},{short:"Lot",full:"Standard MT5 contract volume size",category:"Execution & Orders"},{short:"Spr",full:"Current Bid-Ask Spread in points",category:"Execution & Orders"},{short:"50%",full:"Partial Close 50% of active position volume",category:"Execution & Orders"},{short:"Liq",full:"Liquidity Pools (PDH/PDL/PWH/PWL/EQH/EQL resting stops)",category:"Chart & SMC"},{short:"PDH / PDL",full:"Previous Day High / Previous Day Low liquidity level",category:"Chart & SMC"},{short:"PWH / PWL",full:"Previous Week High / Previous Week Low liquidity level",category:"Chart & SMC"},{short:"EQH / EQL",full:"Equal Highs / Equal Lows liquidity magnet (Rule R4)",category:"Chart & SMC"},{short:"FVG",full:"Fair Value Gap imbalance (Rule R6)",category:"Chart & SMC"},{short:"OB",full:"Order Block demand/supply zone (Rule R5)",category:"Chart & SMC"},{short:"IFVG",full:"Inverse Fair Value Gap reclaimed imbalance (Rule R6)",category:"Chart & SMC"},{short:"BOS",full:"Break of Structure body-close trend continuation (Rule R2)",category:"Chart & SMC"},{short:"CHoCH",full:"Change of Character early structural shift warning (Rule R3)",category:"Chart & SMC"},{short:"MSS",full:"Market Structure Shift with displacement impulse",category:"Chart & SMC"},{short:"Sess",full:"Trading Session Killzone (Asian, London, LDN/NY Overlap, NY)",category:"Chart & SMC"},{short:"LINK",full:"Real-time connection to MetaTrader 5",category:"System"},{short:"TG",full:"Telegram Notification & Alert Dispatcher",category:"System"}];
  const key = "iea_display_preferences_v1";
  const defaults = { compact: false, reducedMotion: false };
  let prefs = {...defaults};
  try { prefs = {...defaults, ...JSON.parse(localStorage.getItem(key) || "{}")}; } catch {}
  function apply() {
    document.documentElement.classList.toggle("iea-compact", prefs.compact === true);
    document.documentElement.classList.toggle("iea-reduced-motion", prefs.reducedMotion === true);
  }
  apply();
  function save() { try { localStorage.setItem(key, JSON.stringify(prefs)); } catch {} apply(); }
  function openGlossary() {
    let dialog = document.getElementById("iea-help-glossary");
    if (!dialog) {
      dialog = document.createElement("dialog"); dialog.id = "iea-help-glossary";
      dialog.setAttribute("aria-labelledby", "iea-glossary-title");
      const heading = document.createElement("h2"); heading.id = "iea-glossary-title"; heading.textContent = "Help · Glossary";
      const close = document.createElement("button"); close.type = "button"; close.textContent = "Close"; close.addEventListener("click", () => dialog.close());
      const search = document.createElement("input"); search.type = "search"; search.placeholder = "Search glossary"; search.setAttribute("aria-label", "Search glossary");
      const list = document.createElement("div"); list.className = "iea-glossary-list";
      function render() {
        list.replaceChildren();
        const q = search.value.trim().toLowerCase();
        const matches = terms.filter(t => (t.short + " " + t.full + " " + t.category).toLowerCase().includes(q));
        for (const t of matches) {
          const item = document.createElement("div"); item.className = "iea-glossary-term";
          const name = document.createElement("strong"); name.textContent = t.short;
          const desc = document.createElement("span"); desc.textContent = t.full;
          item.append(name, desc); list.append(item);
        }
        if (!matches.length) list.textContent = "No matching terms.";
      }
      search.addEventListener("input", render); render();
      dialog.append(heading, close, search, list); document.body.append(dialog);
    }
    if (!dialog.open) dialog.showModal();
  }
  window.addEventListener("iea:open-glossary", openGlossary);
  function mountSettings() {
    const section = document.querySelector('[data-testid="settings-section-application"]');
    if (!section || document.getElementById("iea-display-settings")) return;
    const panel = document.createElement("section"); panel.id = "iea-display-settings"; panel.className = "iea-card p-5 space-y-3";
    const title = document.createElement("h3"); title.textContent = "Display & accessibility"; panel.append(title);
    const description = document.createElement("p"); description.textContent = "Local display preferences; these do not change trading or risk controls."; panel.append(description);
    for (const [field, label] of [["compact", "Compact dashboard spacing"], ["reducedMotion", "Reduce interface motion"]]) {
      const row = document.createElement("label"); row.className = "iea-pref-row";
      const input = document.createElement("input"); input.type = "checkbox"; input.checked = prefs[field] === true;
      input.addEventListener("change", () => { prefs[field] = input.checked; save(); });
      row.append(input, document.createTextNode(label)); panel.append(row);
    }
    const reset = document.createElement("button"); reset.type = "button"; reset.textContent = "Reset display preferences";
    reset.addEventListener("click", () => { prefs = {...defaults}; save(); panel.remove(); mountSettings(); });
    panel.append(reset); section.after(panel);
  }
  new MutationObserver(mountSettings).observe(document.documentElement, {childList:true, subtree:true});
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountSettings); else mountSettings();
})();
