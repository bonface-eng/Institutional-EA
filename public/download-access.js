(function(){
"use strict";
var files={windows:"windows/InstitutionalEA-Setup.exe",android:"android/InstitutionalEA.apk",macos:"macos/InstitutionalEA.dmg",ios:"ios/InstitutionalEA.ipa"};
var names={windows:"Windows",android:"Android",macos:"macOS",ios:"iOS"};
var panel,client,session,status,selected,busy=false,last=null,revision=0;
function el(tag,t){var n=document.createElement(tag);if(t)n.textContent=t;return n;}
function btn(t,fn){var b=el("button",t);b.type="button";b.className="iea-btn iea-btn-primary";b.addEventListener("click",fn);return b;}
function select(){var s=el("select");s.setAttribute("aria-label","Download platform");Object.keys(files).forEach(function(k){var o=el("option",names[k]);o.value=k;s.appendChild(o);});return s;}
function msg(t){var n=el("p",t);n.setAttribute("role","status");panel.appendChild(n);}
async function rpc(n,a){var r=await window.__IEA_SUPABASE_CLIENT.rpc(n,a||{});if(r.error)throw Error();return r.data;}
async function start(){
 var rev=++revision;panel=document.getElementById("iea-download-access-panel");if(!panel)return;
 panel.replaceChildren(el("h2","Download access"));client=window.__IEA_SUPABASE_CLIENT;
 if(!client){msg("Sign in to your account to continue.");var a=el("a","Sign in");a.href="/sign-in";panel.appendChild(a);return;}
 try{var r=await client.auth.getSession();if(rev!==revision)return;session=r.data.session;
 if(!session){msg("Sign in or create an account, then enter your administrator-issued PIN.");var a=el("a","Sign in");a.href="/sign-in";panel.appendChild(a);var b=el("a"," Create account");b.href="/sign-up";panel.appendChild(b);return;}
 status=await rpc("iea_download_status");if(rev===revision)render();
 }catch(e){if(rev===revision)msg("Download access unavailable. Please try again later.");}
}
function render(){
 panel.replaceChildren(el("h2","Download access"));
 var s=select();if(selected)s.value=selected;panel.appendChild(s);
 var input=el("input");input.type="password";input.autocomplete="off";input.inputMode="numeric";input.placeholder="Administrator download PIN";input.setAttribute("aria-label","Download PIN");panel.appendChild(input);
 panel.appendChild(btn("Activate download access",async function(){
 if(busy)return;busy=true;
 try{var r=await rpc(input.value.trim().length===4?"iea_account_code_redeem":"iea_download_redeem",{p_pin:input.value.trim().toUpperCase(),p_platform:s.value});input.value="";
 if(!r.ok){msg(r.reason==="rate_limited"?"Too many attempts. Try again in 15 minutes.":"Invalid or expired PIN.");return;}
 selected=s.value;status=await rpc("iea_download_status");render();msg("Access activated for 24 hours.");
 }catch(e){msg("Unable to activate access.");}finally{busy=false;}
 }));
 (status.platforms||[]).forEach(function(k){if(!files[k])return;panel.appendChild(btn("Download for "+names[k],async function(){
 if(busy)return;busy=true;try{var r=await client.storage.from("iea-installers").createSignedUrl(files[k],60);
 if(r.error||!r.data||!r.data.signedUrl)throw Error();window.location.assign(r.data.signedUrl);
 }catch(e){msg("Installer unavailable. Contact the administrator.");}finally{busy=false;}
 }));});

}
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("[data-download-platform]");if(!a)return;e.preventDefault();selected=a.dataset.downloadPlatform;if(panel&&status&&session)render();if(panel)panel.scrollIntoView({behavior:"smooth"});});
function watch(){var p=document.getElementById("iea-download-access-panel");if(p!==last){last=p;status=null;session=null;revision++;if(p)start();}}
// Server-authorized sidebar entry. Never trust client-side role flags.
var adminToken=null,adminOK=false,checking=false,entry=null,dialog=null;
function closeCodes(){if(dialog){dialog.remove();dialog=null;}}
function openCodes(){
 if(!adminOK)return;
 closeCodes();
 var d=el("dialog");dialog=d;d.className="iea-card p-5";d.style.cssText="max-width:440px;width:90%;margin:auto;color:var(--iea-text-primary);background:var(--iea-bg);border:1px solid var(--iea-border);border-radius:16px;";
 var title=el("h2","Download codes");d.appendChild(title);
 d.appendChild(el("p","Issue a single-use four-digit PIN to a confirmed account. It expires in 24 hours."));
 var form=el("form"),label=el("label","Account email"),email=el("input");email.type="email";email.required=true;email.placeholder="user@example.com";email.className="iea-input";label.appendChild(email);form.appendChild(label);
 var platform=select();form.appendChild(platform);
 var submit=el("button","Generate PIN");submit.type="submit";submit.className="iea-btn iea-btn-primary";form.appendChild(submit);
 var out=el("p");out.setAttribute("role","status");form.appendChild(out);
 form.addEventListener("submit",async function(e){e.preventDefault();submit.disabled=true;out.textContent="Generating…";
 try{var r=await rpc("iea_account_code_create",{p_email:email.value.trim(),p_platform:platform.value});
 out.textContent="PIN: "+r.pin+" · "+names[r.platform]+" · Expires "+new Date(r.expires_at).toLocaleString()+". Share privately with this account.";
 }catch(err){out.textContent="Unable to issue code. Check the confirmed account email and your admin access.";}finally{submit.disabled=false;}});
 d.appendChild(form);d.appendChild(btn("Close",closeCodes));document.body.appendChild(d);d.addEventListener("close",closeCodes);d.showModal();
}
function sidebarCodes(){
 var c=window.__IEA_SUPABASE_CLIENT, sess=window.__IEA_SUPABASE_SESSION, token=sess&&sess.access_token;
 var nav=document.querySelector('nav[aria-label="Screen Navigation"]');
 if(!c||!token){adminToken=null;adminOK=false;if(entry)entry.remove();entry=null;closeCodes();return;}
 if(adminToken!==token){adminToken=token;adminOK=false;if(entry)entry.remove();entry=null;closeCodes();
 c.rpc("iea_download_status").then(function(r){if(adminToken!==token)return;adminOK=!r.error&&r.data&&r.data.admin===true;sidebarCodes();}).catch(function(){});return;}
 if(!adminOK||!nav||entry&&entry.isConnected)return;
 var account=nav.parentElement&&nav.parentElement.querySelector('button[aria-label="Account"]');
 entry=el("button");entry.type="button";entry.setAttribute("aria-label","Download codes");entry.title="Download codes";
 entry.className=account?account.className:"group w-full h-10 px-3 rounded-[11px] flex items-center text-iea-textSecondary";
 entry.style.cursor="pointer";var icon=el("span","⌘");icon.setAttribute("aria-hidden","true");icon.style.marginRight="10px";entry.appendChild(icon);var label=el("span","Download codes");label.className="iea-sidebar-label";entry.appendChild(label);
 entry.addEventListener("click",openCodes);
 if(account)account.insertAdjacentElement("afterend",entry);else nav.appendChild(entry);
}
new MutationObserver(function(){watch();sidebarCodes();}).observe(document.body,{childList:true,subtree:true});
watch();sidebarCodes();
})();
