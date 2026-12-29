(function(){
"use strict";
var names={windows:"Windows",android:"Android",macos:"macOS",ios:"iOS"};
// Private Supabase Storage object paths; access requires an active platform grant.
var releases={windows:"windows/InstitutionalEA-Setup.exe",android:"android/InstitutionalEA.apk",macos:"macos/InstitutionalEA.dmg",ios:"ios/InstitutionalEA.ipa"};
var panel=null,session=null,client=null,admin=false,grants=[],token=null,entry=null,dialog=null,last=null,version=0,checking=false;
function el(tag,t){var n=document.createElement(tag);if(t)n.textContent=t;return n;}
function button(t,fn){var b=el("button",t);b.type="button";b.className="iea-btn iea-btn-primary";b.addEventListener("click",fn);return b;}
function note(parent,t){var p=el("p",t);p.setAttribute("role","status");parent.appendChild(p);return p;}
function link(parent,t,href){var a=el("a",t);a.href=href;parent.appendChild(a);}
async function rpc(n,args){var r=await client.rpc(n,args||{});if(r.error)throw r.error;return r.data;}
function close(){if(dialog){var d=dialog;dialog=null;d.remove();}}
function modal(title){close();var d=el("dialog");dialog=d;d.className="iea-card";d.style.cssText="box-sizing:border-box;max-width:440px;width:min(440px,calc(100vw - 32px));margin:auto;padding:28px 24px 24px;color:var(--iea-text-primary,CanvasText);background:var(--iea-surface-card,Canvas);border:1px solid var(--iea-border-default,currentColor);border-radius:18px;z-index:10000;position:relative";if(title){var h=el("h2",title);h.style.cssText="margin:0 42px 18px 0;font-size:20px;font-weight:650";d.appendChild(h);}var x=el("button","×");x.type="button";x.className="iea-pin-close";x.setAttribute("aria-label","Close download code dialog");x.style.cssText="position:absolute;right:12px;top:12px;width:36px;height:36px;display:grid;place-items:center;border:1px solid var(--iea-border-default,currentColor);border-radius:50%;background:var(--iea-surface-card-alt,Canvas);color:var(--iea-text-primary,CanvasText);font-size:23px;line-height:1;cursor:pointer";x.addEventListener("click",close);d.appendChild(x);d.addEventListener("close",function(){if(dialog===d)close();});document.body.appendChild(d);return d;}
function platformSelect(){var s=el("select");s.setAttribute("aria-label","Platform");s.className="iea-input";Object.keys(releases).forEach(function(k){var o=el("option",names[k]);o.value=k;s.appendChild(o);});return s;}
function issue(){if(!admin)return;var d=modal(null);
var f=el("form"),label=el("label","User account email"),email=el("input");email.type="email";email.required=true;email.placeholder="user@example.com";email.className="iea-input";label.appendChild(email);f.appendChild(label);var s=platformSelect();f.appendChild(s);
var b=el("button","Generate download code");b.type="submit";b.className="iea-pin-submit";f.appendChild(b);var out=note(f,"");out.className="iea-pin-status";
f.addEventListener("submit",async function(e){e.preventDefault();b.disabled=true;out.textContent="Generating…";try{var r=await rpc("iea_account_code_create",{p_email:email.value.trim(),p_platform:s.value});out.textContent="Code: "+r.pin+" — "+names[r.platform]+". Expires "+new Date(r.expires_at).toLocaleString()+". Share privately with the user.";}catch(e){out.textContent="Could not generate code. Verify your admin access and the user's confirmed email.";}finally{b.disabled=false;}});
d.appendChild(f);d.showModal();}
// Public GitHub release assets. PIN grants gate this UI, not direct access to public releases.
var releaseUrls={windows:"https://github.com/bonface-eng/Institutional-EA/releases/download/Setup.exe/InstitutionalEA-Setup.exe",android:"https://github.com/bonface-eng/Institutional-EA/releases/download/apk/InstitutionalEA.apk"};
function download(k){
if(!releaseUrls[k]||!session||grants.indexOf(k)<0)return;
var a=el("a");a.href=releaseUrls[k];a.rel="noopener";document.body.appendChild(a);a.click();a.remove();
}
// PIN entry is intentionally four digits: the server issues four-digit codes.
function pinStyles(){
if(document.getElementById("iea-pin-styles"))return;
var style=el("style");style.id="iea-pin-styles";style.textContent=`
dialog.iea-pin-dialog{box-sizing:border-box;width:min(400px,calc(100vw - 32px))!important;max-width:400px!important;padding:30px 24px 26px!important;border:1px solid var(--iea-border-default,currentColor)!important;border-radius:20px!important;background:var(--iea-surface-card,Canvas)!important;color:var(--iea-text-primary,CanvasText)!important;box-shadow:0 24px 80px var(--iea-card-shadow,rgba(0,0,0,.22))!important;text-align:center;overflow:visible}
dialog.iea-pin-dialog::backdrop{background:var(--overlay-bg,rgba(0,0,0,.62));backdrop-filter:blur(5px)}
.iea-pin-dialog .iea-pin-close{position:absolute;right:13px;top:13px;width:36px;height:36px;display:grid;place-items:center;border:1px solid var(--iea-border-default,currentColor);border-radius:50%;background:var(--iea-surface-card-alt,Canvas);color:var(--iea-text-primary,CanvasText);font-size:23px;line-height:1;cursor:pointer}
.iea-pin-dialog .iea-pin-close:hover{background:var(--iea-hover-bg,rgba(128,128,128,.12))}
.iea-pin-dialog .iea-pin-art{width:132px;height:138px;margin:6px auto 16px;display:block;filter:drop-shadow(0 10px 16px rgba(0,0,0,.18))}
.iea-pin-dialog h2{font-size:25px;letter-spacing:-.045em;line-height:1.2;margin:0 0 9px;color:var(--iea-text-primary,CanvasText)}
.iea-pin-dialog .iea-pin-description{font-size:13px;line-height:1.55;color:var(--iea-text-secondary,GrayText);margin:0 auto 22px;max-width:290px}
.iea-pin-dialog .iea-pin-slots{display:flex;justify-content:center;gap:9px;margin:0 0 14px}
.iea-pin-dialog .iea-pin-digit{box-sizing:border-box;width:49px;min-width:0;height:54px;padding:0;text-align:center;border:1px solid var(--iea-border-default,currentColor);border-radius:12px;background:var(--iea-surface-inset,Canvas);color:var(--iea-text-primary,CanvasText);font:600 23px/1 system-ui;box-shadow:inset 0 1px 3px rgba(128,128,128,.08);outline:none}
.iea-pin-dialog .iea-pin-digit:focus{border-color:var(--iea-accent-primary,currentColor);box-shadow:0 0 0 3px var(--iea-accent-primary-soft,rgba(37,99,235,.15))}
.iea-pin-dialog .iea-pin-submit{width:100%;border:1px solid var(--iea-accent-primary,currentColor);border-radius:11px;background:var(--iea-accent-primary,#2563eb);color:var(--iea-accent-on-primary,#fff);padding:12px;font-weight:650;cursor:pointer}
.iea-pin-dialog .iea-pin-submit:disabled{opacity:.55;cursor:wait}
.iea-pin-dialog .iea-pin-status{font-size:12px;line-height:1.5;color:var(--iea-text-secondary,GrayText);margin:12px 0 0;min-height:18px}
.iea-download-generate{display:flex;align-items:center;justify-content:center;min-width:220px;max-width:100%;margin:0 auto;padding:13px 28px!important;text-align:center}
#iea-download-access-panel:has(.iea-download-generate){display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;text-align:center}

#iea-download-access-panel:has(.iea-generate-code){padding:20px;display:flex;justify-content:center;align-items:center}
.iea-generate-code{background:var(--iea-primary,#2563eb)!important;color:#fff!important;border:1px solid transparent!important;border-radius:12px!important;box-shadow:0 4px 14px #2563eb25;transition:filter .15s,transform .15s}
.iea-generate-code:hover{filter:brightness(1.1);transform:translateY(-1px)}
dialog.iea-issue-dialog{text-align:left!important;background:var(--iea-shell-card,#111827)!important;color:var(--iea-shell-text,#f4f6ff)!important}
.iea-issue-dialog h2{color:inherit!important;padding-right:32px}
.iea-issue-dialog input,.iea-issue-dialog select{background:var(--iea-shell-bg,#152039)!important;color:var(--iea-shell-text,#fff)!important;border-color:var(--iea-shell-border,#405274)!important}
.iea-issue-dialog .iea-pin-submit{background:#223451!important;color:#fff!important}
.iea-issue-dialog .iea-issue-close{display:grid;place-items:center}
.iea-issue-dialog form{display:grid;gap:12px}
.iea-issue-dialog label{display:grid;gap:6px}
.iea-issue-dialog input,.iea-issue-dialog select{box-sizing:border-box;width:100%;padding:10px;border:1px solid #405274;border-radius:10px;background:#152039;color:#fff;font:inherit}
.iea-issue-close{position:absolute;right:13px;top:13px;width:34px;height:34px;border:1px solid #35405a;border-radius:50%;background:#172034;color:#c9d3e9;font-size:22px;cursor:pointer}
.iea-generate-code{min-width:min(240px,100%);min-height:48px;padding:12px 28px;font-size:16px}
`;document.head.appendChild(style);
}
function promptCode(k){if(!releaseUrls[k])return;if(!session){if(panel){panel.replaceChildren(el("h2","Download access"));note(panel,"Sign in to enter your administrator-issued code.");link(panel,"Sign in","/sign-in?redirectTo=%2Fdownloads");}return;}
if(grants.indexOf(k)>=0){download(k);return;}
pinStyles();
var d=modal("4 digit code");d.className="iea-card iea-pin-dialog";
var heading=d.firstChild;heading.id="iea-pin-title";d.setAttribute("aria-labelledby",heading.id);

var art=el("div");art.className="iea-pin-art";art.setAttribute("aria-hidden","true");
// Decorative metallic padlock, matching the dark reference artwork.
art.innerHTML='<svg viewBox="0 0 150 155" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="iea-metal" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#e0e8f8"/><stop offset=".22" stop-color="#58677d"/><stop offset=".48" stop-color="#111824"/><stop offset=".7" stop-color="#8795aa"/><stop offset="1" stop-color="#202b3e"/></linearGradient><linearGradient id="iea-body" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#465064"/><stop offset=".32" stop-color="#202838"/><stop offset=".75" stop-color="#0b101b"/><stop offset="1" stop-color="#101726"/></linearGradient><linearGradient id="iea-fade" x1="0" y1="0" x2="0" y2="1"><stop offset=".6" stop-color="#0e1524" stop-opacity="0"/><stop offset="1" stop-color="#0e1524" stop-opacity=".9"/></linearGradient></defs><path d="M35 79V53a40 40 0 0 1 80 0v26" fill="none" stroke="#080d16" stroke-width="15"/><path d="M35 79V53a40 40 0 0 1 80 0v26" fill="none" stroke="url(#iea-metal)" stroke-width="10"/><path d="M39 76V53a36 36 0 0 1 72 0v23" fill="none" stroke="#a2b0c4" stroke-opacity=".55" stroke-width="1.5"/><rect x="9" y="75" width="132" height="76" rx="5" fill="url(#iea-body)" stroke="#536077" stroke-width="1"/><path d="M12 78h126" stroke="#a4b1c4" stroke-opacity=".5"/><path d="M75 102l8 5v10l-8 5-8-5v-10z" fill="#080d16" stroke="#303b50" stroke-width="2"/><rect x="0" y="75" width="150" height="80" fill="url(#iea-fade)"/></svg>';
d.insertBefore(art,heading);
var desc=el("p","Please enter the 4 digit download code issued to your account for "+names[k]+".");desc.className="iea-pin-description";d.appendChild(desc);
var f=el("form"),slots=el("div"),digits=[];slots.className="iea-pin-slots";f.appendChild(slots);
for(var j=0;j<4;j++){var i=el("input");i.type="password";i.inputMode="numeric";i.pattern="[0-9]*";i.maxLength=1;i.autocomplete=j===0?"one-time-code":"off";i.className="iea-pin-digit";i.setAttribute("aria-label","PIN digit "+(j+1)+" of 4");digits.push(i);slots.appendChild(i);}
var b=el("button","Verify and download");b.type="submit";b.className="iea-pin-submit";f.appendChild(b);var out=note(f,"");out.className="iea-pin-status";
function fill(value,start){var v=value.replace(/[^0-9]/g,"").slice(0,4-start);for(var n=0;n<v.length;n++)digits[start+n].value=v[n];digits[Math.min(start+v.length,3)].focus();}
digits.forEach(function(i,index){i.addEventListener("input",function(){var v=i.value.replace(/[^0-9]/g,"");i.value=v.slice(-1);if(v&&index<3)digits[index+1].focus();});
i.addEventListener("paste",function(e){e.preventDefault();fill((e.clipboardData||window.clipboardData).getData("text"),index);});
i.addEventListener("keydown",function(e){if(e.key==="Backspace"&&!i.value&&index>0){e.preventDefault();digits[index-1].value="";digits[index-1].focus();}else if(e.key==="ArrowLeft"&&index>0){e.preventDefault();digits[index-1].focus();}else if(e.key==="ArrowRight"&&index<3){e.preventDefault();digits[index+1].focus();}});});
f.addEventListener("submit",async function(e){e.preventDefault();var pin=digits.map(function(i){return i.value;}).join("");if(!/^[0-9]{4}$/.test(pin)){out.textContent="Enter all four digits.";return;}b.disabled=true;out.textContent="Verifying…";
try{var r=await rpc("iea_account_code_redeem",{p_pin:pin,p_platform:k});if(dialog!==d||!d.isConnected)return;digits.forEach(function(i){i.value="";});if(!r.ok){out.textContent=r.reason==="rate_limited"?"Too many attempts. Try again in 15 minutes.":r.reason==="sign_in_required"?"Sign in with a confirmed account.":"Invalid, expired or mismatched code.";digits[0].focus();return;}if(grants.indexOf(k)<0)grants.push(k);close();download(k);}catch(e){out.textContent="Could not verify code. Please try again.";}finally{b.disabled=false;}});
d.appendChild(f);d.showModal();digits[0].focus();}
function render(){if(!panel)return;pinStyles();panel.replaceChildren();if(!admin)panel.appendChild(el("h2","Download access"));
panel.style.removeProperty("display");panel.style.removeProperty("justify-content");panel.style.removeProperty("align-items");
if(!session){note(panel,"Sign in to use an administrator-issued download code.");link(panel,"Sign in","/sign-in?redirectTo=%2Fdownloads");return;}
if(admin){var generate=button("Generate code",issue);generate.className+=" iea-download-generate";panel.appendChild(generate);}
else note(panel,"Select an available platform below to enter your four-digit download code.");
}
async function refresh(){var c=window.__IEA_SUPABASE_CLIENT,s=window.__IEA_SUPABASE_SESSION,t=s&&s.access_token;
if(!c||!t){if(token||session){client=c;session=null;token=null;admin=false;grants=[];removeEntry();render();}return;}
if(token===t)return;
token=t;client=c;session=s;admin=false;grants=[];removeEntry();render();
try{var r=await rpc("iea_download_status");if(token!==t)return;var status=r;admin=status.admin===true;grants=Array.isArray(r.platforms)?r.platforms:[];render();sidebar();}
catch(e){if(token===t){if(panel){render();var p=note(panel,"Download access could not be verified.");p.appendChild(button("Retry access check",function(){token=null;refresh();}));} window.setTimeout(function(){if(token===t){token=null;refresh();}},15000);}}
}
function removeEntry(){if(entry)entry.remove();entry=null;close();}
function sidebar(){
var sidebar=document.querySelector('[data-testid="terminal-hover-sidebar"]');
var nav=sidebar || document.querySelector('nav[aria-label="Screen Navigation"]');
if(!admin||!nav||!document.body.classList.contains("iea-mode-dashboard")){if(entry){entry.remove();entry=null;}return;}
var settings=nav.querySelector('button[aria-label="Settings"]');
var signout=nav.querySelector('[data-testid="sidebar-sign-out-button"]');
var anchor=settings||signout;
var targetParent=anchor&&anchor.parentNode?anchor.parentNode:nav;
var expanded=!!sidebar&&sidebar.getAttribute("data-expanded")==="true";
if(entry&&entry.isConnected&&entry.parentNode===targetParent&&(!anchor||anchor.nextSibling===entry)&&entry.dataset.expanded===(expanded?"true":"false"))return;
if(entry)entry.remove();
entry=button("Generate code",issue);
entry.setAttribute("aria-label","Generate code");
entry.title="Generate code";
entry.dataset.testid="sidebar-download-codes-button";
entry.dataset.expanded=expanded?"true":"false";
entry.className="group relative w-full flex items-center rounded-[11px] transition-all duration-200 text-iea-textSecondary hover:text-iea-textPrimary hover:bg-[var(--iea-hover-bg)] border border-transparent "+(expanded?"h-10 px-3 justify-between":"h-10 justify-center");
entry.textContent="";
var content=el("div");
var icon=el("svg");
icon.setAttribute("viewBox","0 0 24 24");
icon.setAttribute("fill","none");
icon.setAttribute("stroke","currentColor");
icon.setAttribute("stroke-width","1.8");
icon.setAttribute("stroke-linecap","round");
icon.setAttribute("stroke-linejoin","round");
icon.setAttribute("aria-hidden","true");
icon.innerHTML='<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8 2 2-2 2 1 1-2 2-1-1-4 4"/>';
if(expanded){
  content.className="flex items-center space-x-3 min-w-0";
  icon.setAttribute("class","w-[18px] h-[18px] shrink-0 text-iea-textSecondary group-hover:text-iea-textPrimary");
  var label=el("span","Generate code");
  label.className="iea-sidebar-label text-[13px] whitespace-nowrap truncate";
  content.appendChild(icon);
  content.appendChild(label);
}else{
  content.className="w-10 h-10 rounded-[11px] flex items-center justify-center transition-colors text-iea-textSecondary group-hover:text-iea-textPrimary group-hover:bg-[var(--iea-hover-bg)]";
  icon.setAttribute("class","w-[18px] h-[18px]");
  content.appendChild(icon);
}
entry.appendChild(content);
if(anchor&&anchor.parentNode===targetParent)targetParent.insertBefore(entry,anchor.nextSibling);else targetParent.appendChild(entry);
}
function watch(){var p=document.getElementById("iea-download-access-panel");if(p!==last){last=p;panel=p;render();}refresh();sidebar();}
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("[data-download-platform]");if(!a)return;e.preventDefault();promptCode(a.dataset.downloadPlatform);});
// React and the shell both update the dashboard DOM. Never run reconciliation
// inside the MutationObserver microtask: our own inserts/removals can otherwise
// feed back into the observer and starve input and painting.
var watchScheduled=false;
function scheduleWatch(){
  if(watchScheduled)return;
  watchScheduled=true;
  window.requestAnimationFrame(function(){watchScheduled=false;watch();});
}
var sidebarSelector='[data-testid="terminal-hover-sidebar"], nav[aria-label="Screen Navigation"]';
var panelSelector='#iea-download-access-panel';
function containsTarget(node,selector){
  return node.nodeType===1 && (node.matches(selector)||!!node.querySelector(selector));
}
new MutationObserver(function(records){
  // Ignore unrelated React renders, modal contents and our own panel writes.
  // Only a changed mount point or a removed sidebar action needs reconciliation.
  for(var i=0;i<records.length;i++){
    var r=records[i];
    if(r.type==="attributes"&&r.attributeName==="data-expanded"&&r.target.matches('[data-testid="terminal-hover-sidebar"]')){
      scheduleWatch();break;
    }
    if(Array.prototype.some.call(r.addedNodes,function(n){return containsTarget(n,sidebarSelector)||containsTarget(n,panelSelector);})||
       Array.prototype.some.call(r.removedNodes,function(n){return containsTarget(n,sidebarSelector)||containsTarget(n,panelSelector)||n===entry||(n.nodeType===1&&entry&&n.contains(entry));})){
      scheduleWatch();break;
    }
  }
}).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["data-expanded"]});
window.addEventListener("storage",scheduleWatch);window.addEventListener("focus",scheduleWatch);
window.setInterval(scheduleWatch,2000);watch();
})();
