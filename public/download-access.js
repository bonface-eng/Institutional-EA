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
function modal(title){close();var d=el("dialog");dialog=d;d.className="iea-card";d.style.cssText="max-width:440px;width:90%;margin:auto;padding:24px;color:var(--iea-shell-text,#fafafa);background:var(--iea-shell-card,#0a0a0a);border:1px solid var(--iea-shell-border,#333);border-radius:16px;z-index:10000";d.appendChild(el("h2",title));d.addEventListener("close",close);document.body.appendChild(d);return d;}
function show(d){d.appendChild(button("Cancel",close));d.showModal();}
function platformSelect(){var s=el("select");s.setAttribute("aria-label","Platform");s.className="iea-input";Object.keys(releases).forEach(function(k){var o=el("option",names[k]);o.value=k;s.appendChild(o);});return s;}
function issue(){if(!admin)return;var d=modal("Download codes");d.appendChild(el("p","Generate a single-use four-digit code for a confirmed user account. Codes expire after 24 hours."));
var f=el("form"),label=el("label","User account email"),email=el("input");email.type="email";email.required=true;email.placeholder="user@example.com";email.className="iea-input";label.appendChild(email);f.appendChild(label);var s=platformSelect();f.appendChild(s);
var b=el("button","Generate download code");b.type="submit";b.className="iea-btn iea-btn-primary";f.appendChild(b);var out=note(f,"");
f.addEventListener("submit",async function(e){e.preventDefault();b.disabled=true;out.textContent="Generating…";try{var r=await rpc("iea_account_code_create",{p_email:email.value.trim(),p_platform:s.value});out.textContent="Code: "+r.pin+" — "+names[r.platform]+". Expires "+new Date(r.expires_at).toLocaleString()+". Share privately with the user.";}catch(e){out.textContent="Could not generate code. Verify your admin access and the user's confirmed email.";}finally{b.disabled=false;}});
d.appendChild(f);show(d);}
async function download(k){if(!releases[k]||!client||!token)return;
var files=releases,t=token;
try{var result=await client.storage.from("iea-installers").createSignedUrl(files[k],60);
if(token!==t)return;if(result.error||!result.data||!result.data.signedUrl)throw new Error("Download unavailable");
var a=el("a");a.href=result.data.signedUrl;a.download="";document.body.appendChild(a);a.click();a.remove();
}catch(e){if(token===t&&panel)note(panel,"Could not create a secure download link. Please try again.");}
}
function promptCode(k){if(!releases[k])return;if(!session){if(panel){panel.replaceChildren(el("h2","Download access"));note(panel,"Sign in to enter your administrator-issued code.");link(panel,"Sign in","/sign-in?redirectTo=%2Fdownloads");}return;}
if(grants.indexOf(k)>=0){download(k);return;}
var d=modal("Enter download code");d.appendChild(el("p","Enter the four-digit code issued to your account for "+names[k]+"."));
var f=el("form"),i=el("input");i.type="password";i.inputMode="numeric";i.pattern="[0-9]{4}";i.maxLength=4;i.required=true;i.autocomplete="one-time-code";i.placeholder="4-digit code";i.setAttribute("aria-label","Four-digit download code");i.className="iea-input";f.appendChild(i);
var b=el("button","Verify and download");b.type="submit";b.className="iea-btn iea-btn-primary";f.appendChild(b);var out=note(f,"");
f.addEventListener("submit",async function(e){e.preventDefault();b.disabled=true;out.textContent="Verifying…";try{var r=await rpc("iea_account_code_redeem",{p_pin:i.value,p_platform:k});i.value="";if(!r.ok){out.textContent=r.reason==="rate_limited"?"Too many attempts. Try again in 15 minutes.":r.reason==="sign_in_required"?"Sign in with a confirmed account.":"Invalid, expired or mismatched code.";return;}if(grants.indexOf(k)<0)grants.push(k);close();download(k);}catch(e){out.textContent="Could not verify code. Please try again.";}finally{b.disabled=false;}});
d.appendChild(f);show(d);i.focus();}
function render(){if(!panel)return;panel.replaceChildren(el("h2","Download access"));
if(!session){note(panel,"Sign in to use an administrator-issued download code.");link(panel,"Sign in","/sign-in?redirectTo=%2Fdownloads");return;}
if(admin){panel.appendChild(button("Download codes",issue));note(panel,"Generate a code for a confirmed user account.");}
else note(panel,"Select an available platform below to enter your four-digit download code.");
}
async function refresh(){var c=window.__IEA_SUPABASE_CLIENT,s=window.__IEA_SUPABASE_SESSION,t=s&&s.access_token;
if(!c||!t){if(token||session){client=c;session=null;token=null;admin=false;grants=[];removeEntry();render();}return;}
if(token===t)return;
token=t;client=c;session=s;admin=false;grants=[];removeEntry();render();
try{var r=await rpc("iea_download_status");if(token!==t)return;var status=r;admin=status.admin===true;grants=Array.isArray(r.platforms)?r.platforms:[];render();sidebar();}
catch(e){if(token===t&&panel){render();note(panel,"Unable to check download access. Please sign in again or retry.");}}
}
function removeEntry(){if(entry)entry.remove();entry=null;close();}
function sidebar(){var nav=document.querySelector('nav[aria-label="Screen Navigation"]');
if(!admin||!nav||!document.body.classList.contains("iea-mode-dashboard")){if(entry){entry.remove();entry=null;}return;}
if(entry&&entry.isConnected&&entry.parentNode===nav)return;
if(entry)entry.remove();
var settings=nav.querySelector('button[aria-label="Settings"]');
entry=button("Download codes",issue);entry.setAttribute("aria-label","Download codes");entry.title="Download codes";entry.dataset.testid="sidebar-download-codes-button";
entry.className=settings?settings.className:"group w-full h-10 px-3 rounded-[11px] flex items-center text-iea-textSecondary";
entry.textContent="";var icon=el("span","⌘");icon.setAttribute("aria-hidden","true");icon.style.marginRight="10px";entry.appendChild(icon);var label=el("span","Download codes");label.className="iea-sidebar-label";entry.appendChild(label);
if(settings)nav.insertBefore(entry,settings);else nav.appendChild(entry);
}
function watch(){var p=document.getElementById("iea-download-access-panel");if(p!==last){last=p;panel=p;render();}refresh();sidebar();}
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("[data-download-platform]");if(!a)return;e.preventDefault();promptCode(a.dataset.downloadPlatform);});
new MutationObserver(watch).observe(document.body,{childList:true,subtree:true});
window.addEventListener("storage",watch);watch();
})();
