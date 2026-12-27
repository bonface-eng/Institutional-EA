/* Landing scene: real TradingView embeds, isolated from trading controls. */
(function () {
  "use strict";
  function mount() {
    var host = document.getElementById("iea-live-screens");
    if (!host || host.dataset.mounted) return;
    host.dataset.mounted = "1";
    function screen(x,y,w,h,angle) {
      var el=document.createElement("div");
      el.style.cssText="position:absolute;overflow:hidden;background:#131722;color:#dbe7f5;font-family:Arial,sans-serif;transform-origin:center;pointer-events:none;";
      el.style.left=x/624*100+"%"; el.style.top=y/624*100+"%";
      el.style.width=w/624*100+"%"; el.style.height=h/624*100+"%";
      el.style.transform="rotate("+angle+"deg)"; host.appendChild(el); return el;
    }
    function widget(el, name, config) {
      var wrap=document.createElement("div"); wrap.className="tradingview-widget-container";
      wrap.style.cssText="width:100%;height:100%";
      var inner=document.createElement("div"); inner.className="tradingview-widget-container__widget";
      inner.style.cssText="width:100%;height:100%"; wrap.appendChild(inner);
      var s=document.createElement("script"); s.src="https://s3.tradingview.com/external-embedding/embed-widget-"+name+".js";
      s.async=true; s.textContent=JSON.stringify(config); wrap.appendChild(s); el.appendChild(wrap);
    }
    var common={autosize:true,interval:"60",timezone:"Etc/UTC",theme:"dark",style:"2",locale:"en",allow_symbol_change:false,hide_top_toolbar:true,hide_side_toolbar:true,save_image:false,calendar:false,support_host:"https://www.tradingview.com"};
    widget(screen(41,142,168,116,-4),"advanced-chart",Object.assign({},common,{symbol:"OANDA:XAUUSD"}));
    widget(screen(228,126,168,116,0),"stock-heatmap",{exchanges:[],dataSource:"SPX500",grouping:"sector",blockSize:"market_cap_basic",blockColor:"change",locale:"en",symbolUrl:"",colorTheme:"dark",hasTopBar:false,isDataSetEnabled:false,isZoomEnabled:false,hasSymbolTooltip:false,width:"100%",height:"100%"});
    widget(screen(415,142,168,116,4),"advanced-chart",Object.assign({},common,{symbol:"OANDA:EURUSD",style:"1"}));
    var bot=screen(108,274,114,78,0);
    bot.style.cssText+=";box-sizing:border-box;padding:3%;background:#111c2c;display:flex;flex-direction:column;justify-content:center;gap:3%;";
    bot.innerHTML='<div style="font-size:clamp(6px,1.1vw,13px);font-weight:bold;color:#50d6a0">● BOT RUNNING</div><div style="font-size:clamp(5px,.8vw,10px);color:#cbd5e1">Institutional EA</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:2%;font-size:clamp(5px,.7vw,9px);text-align:center"><span style="background:#16794f;border-radius:2px;padding:3%">Start</span><span style="background:#966715;border-radius:2px;padding:3%">Pause</span><span style="background:#9e3840;border-radius:2px;padding:3%">Stop</span><span style="background:#713b47;border-radius:2px;padding:3%">Close all</span></div>';
    var brand=screen(402,274,114,78,0);
    brand.style.cssText+=";display:flex;align-items:center;justify-content:center;flex-direction:column;background:#101a2b;";
    var logo=document.createElement("img");logo.src="/institutional-ea-logo.png";logo.alt="Institutional EA";logo.style.cssText="width:55%;height:55%;object-fit:contain";brand.appendChild(logo);
    var name=document.createElement("strong");name.textContent="Institutional EA";name.style.cssText="font-size:clamp(6px,1vw,12px);color:#e2e8f0";brand.appendChild(name);
  }
  new MutationObserver(mount).observe(document.documentElement,{childList:true,subtree:true});
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",mount); else mount();
})();