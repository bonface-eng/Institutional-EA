(function(){
"use strict";
var files={windows:"windows/InstitutionalEA-Setup.exe",android:"android/InstitutionalEA.apk",macos:"macos/InstitutionalEA.dmg",ios:"ios/InstitutionalEA.ipa"};
var names={windows:"Windows",android:"Android",macos:"macOS",ios:"iOS"};
var panel,client,session,status,selected,busy=false,last=null,revision=0;
function el(tag,t){var n=document.createElement(tag);if(t)n.textContent=t;return n;}
function btn(t,fn){var b=el("button",t);b.type="button";b.className="iea-btn iea-btn-primary";b.addEventListener("click",fn);return b;}
function select(){var s=el("select");s.setAttribute("aria-label","Download platform");Object.keys(files).forEach(function(k){var o=el("option",names[k]);o.value=k;s.appendChild(o);});return s;}
function msg(t){var n=el("p",t);n.setAttribute("role","status");panel.appendChild(n);}
async function rpc(n,a){var r=await client.rpc(n,a||{});if(r.error)throw Error();return r.data;}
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
 var input=el("input");input.type="password";input.autocomplete="off";input.placeholder="Administrator download PIN";input.setAttribute("aria-label","Download PIN");panel.appendChild(input);
 panel.appendChild(btn("Activate download access",async function(){
 if(busy)return;busy=true;
 try{var r=await rpc("iea_download_redeem",{p_pin:input.value.trim().toUpperCase(),p_platform:s.value});input.value="";
 if(!r.ok){msg(r.reason==="rate_limited"?"Too many attempts. Try again in 15 minutes.":"Invalid or expired PIN.");return;}
 selected=s.value;status=await rpc("iea_download_status");render();msg("Access activated for 24 hours.");
 }catch(e){msg("Unable to activate access.");}finally{busy=false;}
 }));
 (status.platforms||[]).forEach(function(k){if(!files[k])return;panel.appendChild(btn("Download for "+names[k],async function(){
 if(busy)return;busy=true;try{var r=await client.storage.from("iea-installers").createSignedUrl(files[k],60);
 if(r.error||!r.data||!r.data.signedUrl)throw Error();window.location.assign(r.data.signedUrl);
 }catch(e){msg("Installer unavailable. Contact the administrator.");}finally{busy=false;}
 }));});
 if(status.admin===true){
 panel.appendChild(el("h3","Administrator · Download PINs"));
 panel.appendChild(el("p","Create a single-use PIN valid for 24 hours. Share it privately with the intended user."));
 var p=select();panel.appendChild(p);
 panel.appendChild(btn("Create download PIN",async function(){
 if(busy)return;busy=true;try{var r=await rpc("iea_download_create_pin",{p_platform:p.value});
 msg("PIN: "+r.pin+" · "+names[r.platform]+" · Expires "+new Date(r.expires_at).toLocaleString());
 }catch(e){msg("Unable to create PIN.");}finally{busy=false;}
 }));
 }
}
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("[data-download-platform]");if(!a)return;e.preventDefault();selected=a.dataset.downloadPlatform;if(panel&&status&&session)render();if(panel)panel.scrollIntoView({behavior:"smooth"});});
function watch(){var p=document.getElementById("iea-download-access-panel");if(p!==last){last=p;status=null;session=null;revision++;if(p)start();}}
// Account administration entry is only displayed after server-side authorization.
var accountLink=null, adminCheckedFor=null, adminAllowed=false;
async function accountAdminLink(){
 var path=window.location.pathname.replace(/\/$/,"");
 if(path!=="/account" && path!=="/settings") { if(accountLink){accountLink.remove();accountLink=null;} return; }
 var c=window.__IEA_SUPABASE_CLIENT;if(!c)return;
 var token=window.__IEA_SUPABASE_SESSION && window.__IEA_SUPABASE_SESSION.access_token;
 if(!token){if(accountLink){accountLink.remove();accountLink=null;}return;}
 if(adminCheckedFor!==token){
  adminCheckedFor=token;adminAllowed=false;
  if(accountLink){accountLink.remove();accountLink=null;}
  try{var r=await c.rpc("iea_download_status");if(adminCheckedFor!==token)return;adminAllowed=!r.error&&r.data&&r.data.admin===true;}catch(e){return;}
 }
 if(!adminAllowed || accountLink && accountLink.isConnected)return;
 var root=document.getElementById("root");if(!root)return;
 accountLink=document.createElement("a");accountLink.href="/downloads#download-access";accountLink.textContent="Admin: create download PINs";accountLink.className="iea-btn iea-btn-primary";root.prepend(accountLink);
}
new MutationObserver(function(){watch();accountAdminLink();}).observe(document.body,{childList:true,subtree:true});
watch();accountAdminLink();
})();
