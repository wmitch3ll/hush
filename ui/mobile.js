// The phone interface. Loaded by safe.js, after the encrypted storage is open.
const TA=window.__TAURI__, $=s=>document.querySelector(s);
const inv=(c,a)=>TA?TA.core.invoke(c,a||{}):Promise.reject("not in app");
const ANDROID=/Android/i.test(navigator.userAgent);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const hostOf=u=>{try{return new URL(u).hostname}catch{return""}};
const bare=u=>hostOf(u).replace(/^www\./,"");
const vibe=()=>{try{navigator.vibrate&&navigator.vibrate(8)}catch(e){}};
const SPK=`<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4zM16 8a5 5 0 0 1 0 8"/></svg>`,MUT=`<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4zM16 9l5 6M21 9l-5 6"/></svg>`;
// Hold a tab card, then drag it onto another card to reorder. Hold and let go without moving = the card's menu.
function liftCard(c,id,menu){vibe();c.style.transition="transform .12s";c.style.transform="scale(1.04)";c.style.zIndex="5";c.style.boxShadow="0 10px 30px #0006";
  let sx=null,sy=null,moved=false,over=null;
  const mv=e=>{const p=e.touches[0];if(sx==null){sx=p.clientX;sy=p.clientY}const dx=p.clientX-sx,dy=p.clientY-sy;if(Math.hypot(dx,dy)>14)moved=true;if(!moved)return;e.preventDefault();
    c.style.transition="none";c.style.transform=`translate(${dx}px,${dy}px) scale(1.04)`;c.style.pointerEvents="none";
    const o=document.elementFromPoint(p.clientX,p.clientY)?.closest(".card");document.querySelectorAll(".card.over").forEach(x=>x.classList.remove("over"));over=o&&o!==c?o:null;if(over)over.classList.add("over")};
  const up=()=>{document.removeEventListener("touchmove",mv,{capture:true});document.removeEventListener("touchend",up,true);document.removeEventListener("touchcancel",up,true);
    c.style.cssText="";document.querySelectorAll(".card.over").forEach(x=>x.classList.remove("over"));
    if(!moved){menu();return}if(over){const to=+over.dataset.id,a=tabs.findIndex(x=>x.id===id),m=tabs.splice(a,1)[0];tabs.splice(tabs.findIndex(x=>x.id===to),0,m);saveSession();vibe()}drawSwitcher()};
  document.addEventListener("touchmove",mv,{capture:true,passive:false});document.addEventListener("touchend",up,true);document.addEventListener("touchcancel",up,true)}
function toggleMute(t){if(!t||!t.native)return;t.muted=!t.muted;native("muteTab",{id:t.native,muted:t.muted});toast(t.muted?"Tab muted":"Tab unmuted");render();if(sheet==="switcher")drawSwitcher()}
const native=(cmd,args)=>inv("native_call",{cmd,args:args||{}});
// Site icons (sent by Android as tiny PNGs), kept on this phone in browser storage — a convenience, safe to lose.
let ICONS={};try{if(!localStorage.getItem("hush-icons-v2")){localStorage.removeItem("hush-icons");localStorage.setItem("hush-icons-v2","1")}ICONS=JSON.parse(localStorage.getItem("hush-icons")||"{}")}catch(e){}   // v2: older icons were sometimes filed under the wrong site
const icon=u=>ICONS[bare(u)]||"";
function saveIcon(host,data){host=host.replace(/^www\./,"");if(!host||ICONS[host]===data)return;ICONS[host]=data;const k=Object.keys(ICONS);if(k.length>300)delete ICONS[k[0]];
  try{localStorage.setItem("hush-icons",JSON.stringify(ICONS))}catch(e){}try{HX.favSet(host,data)}catch(e){}}
const WORDMARK=`<div class="wordmark">hush<i class=wm-dot>.</i></div>`;
let state={settings:{search:"duckduckgo",ui:{}},bookmarks:[],allow_sites:[],site_dark:{},session:[]}, allow=new Set();
// tabs: {id, native (label of the native WebView; null = not opened yet), url, title, priv, ws, canBack, canFwd}
let tabs=[], cur=null, nid=1, sheet=null, downloads=[], typing=false, finding=false;
let splitFocusNat=null,splitMix=false;
const T=()=>{if(splitSet.size&&splitFocusNat){const f=tabs.find(x=>x.native===splitFocusNat);if(f&&(f.id===cur||splitSet.has(f.id)))return f}return tabs.find(t=>t.id===cur)};

// ---------- preferences (stored in Rust as ui.<name>) ----------
const DEF={pdf_viewer:"true",toolbar:"on",video_quality:"1080",video_leave:"mini",fp:"on",fp_off:"",bg_play:"true",memory_saver:"10",bangs:"",focus_sites:"youtube.com,reddit.com,x.com,instagram.com,tiktok.com,facebook.com",focus_until:"0",color:"graphite",bar_pos:"top",theme:"system",text_zoom:"100",desktop:"false",pull_refresh:"true",force_dark:"false",history:"off",restore:"off",workspaces:"Personal",ws:"Personal"};
const pref=k=>state.settings.ui?.[k]??DEF[k];
async function setPref(k,v){state.settings.ui[k]=String(v);applyPrefs();try{await inv("set_setting",{key:"ui."+k,value:String(v)})}catch(e){}}
// Browser color: a hue/saturation tints every surface; light and dark variants are derived from it.
const COLORS={graphite:null,sand:[35,32],sage:[145,20],ocean:[205,48],rose:[345,42],plum:[275,30],ember:[18,62]};
function hexHS(hex){const n=parseInt(hex.slice(1),16),r=(n>>16&255)/255,g=(n>>8&255)/255,b=(n&255)/255,mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn,l=(mx+mn)/2;
  let h=0;if(d){h=mx===r?((g-b)/d)%6:mx===g?(b-r)/d+2:(r-g)/d+4;h=Math.round(h*60+360)%360}return[h,d?Math.round(d/(1-Math.abs(2*l-1))*100):0]}
function applyColor(){const c=pref("color"),v=/^#[0-9a-f]{6}$/i.test(c)?hexHS(c):COLORS[c],r=document.documentElement.style;
  const P=["--bg","--card","--line","--ink","--mute","--acc","--glow"];if(!v){P.forEach(p=>r.removeProperty(p));return}
  const [h,s]=v,dark=/dark|black/.test(pref("theme"))||(pref("theme")==="system"&&matchMedia("(prefers-color-scheme: dark)").matches),H=(l,k)=>`hsl(${h} ${Math.round(s*k)}% ${l}%)`;
  const t=dark?{"--bg":H(8,.35),"--card":H(12,.35),"--line":H(21,.3),"--ink":H(93,.25),"--mute":H(60,.15),"--acc":H(68,1),"--glow":`hsl(${h} ${s}% 68% / .22)`}
             :{"--bg":H(95,.5),"--card":H(99,.6),"--line":H(87,.35),"--ink":H(12,.45),"--mute":H(48,.15),"--acc":H(40,1),"--glow":`hsl(${h} ${s}% 40% / .18)`};
  for(const k in t)r.setProperty(k,t[k])}
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change",applyColor);
let torOnlyWas="";function applyPrefs(){const ts=pref("tor_sites")||"";if(ts!==torOnlyWas){torOnlyWas=ts;native("torOnly",{sites:ts}).catch(()=>{torOnlyWas=""})}

  const t=pref("theme");if(t==="system")document.documentElement.removeAttribute("data-theme");else document.documentElement.dataset.theme=t;
  applyColor();try{HX.applyLook()}catch(e){}
  document.body.classList.toggle("bottom",pref("bar_pos")==="bottom");document.body.classList.toggle("tools",pref("toolbar")!=="off");if(pref("toolbar")==="off")toolsHidden=false;
  inv("set_web_prefs",{textZoom:+pref("text_zoom"),desktop:pref("desktop")==="true",pullRefresh:pref("pull_refresh")==="true",bgPlay:pref("bg_play")==="true"}).catch(()=>{});
  requestAnimationFrame(insets);
}
// Native tab views sit between the bars. Android wants device pixels.
// Toolbar visibility follows scrolling (events from the native page: {dir:1 down / -1 up, y}).
let toolsHidden=false,toolsT=0;
function toolsShow(on){if(pref("toolbar")==="off"||(!on&&pref("tools_autohide")!=="true")||on===!toolsHidden)return;toolsHidden=!on;clearTimeout(toolsT);
  if(on){document.body.classList.remove("tools-hide");insets()}            // make room first, then slide in
  else{document.body.classList.add("tools-hide");toolsT=setTimeout(insets,190)}}   // slide out, then give the page the space
function insets(){
  // The page fills exactly the space between the bars: measure that area itself, so the address bar AND the
  // bottom button row (back / tabs / menu) are always left uncovered, whichever way round they sit.
  // The row may still be sliding (its margin animates), so count where it will END UP, not where it is mid-slide.
  const v=$("#view").getBoundingClientRect(), k=ANDROID?devicePixelRatio:1, tl=$("#tools");
  const slide=pref("toolbar")!=="off"&&!toolsHidden?-(parseFloat(getComputedStyle(tl).marginBottom)||0):0;
  let top=v.top, bot=innerHeight-v.bottom+slide;
  if(dock){const d=$("#"+dock).getBoundingClientRect();bot=Math.max(bot,innerHeight-d.top)}
  inv("set_chrome_inset",{px:Math.round(top*k),bottom:Math.round(Math.max(0,bot)*k)}).catch(()=>{});
}
// Folding/unfolding or rotating a phone or tablet changes the window size: bring the bars back and re-measure (Android reports the new size a moment late).
let relT=0;function relayout(){clearTimeout(relT);toolsShow(true);insets();relT=setTimeout(()=>{insets();setTimeout(insets,900)},300)}
addEventListener("resize",relayout);addEventListener("orientationchange",relayout);if(window.visualViewport)visualViewport.addEventListener("resize",relayout);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)relayout()});

// ---------- workspaces ----------
const wsList=()=>pref("workspaces").split("|").filter(Boolean);
const curWs=()=>wsList().includes(pref("ws"))?pref("ws"):wsList()[0];
const sepWs=w=>(pref("ws_sep")||"").split("|").includes(w);const spaceOf=w=>sepWs(w)?w:"";
const inWs=()=>tabs.filter(t=>t.ws===curWs());
async function switchWs(name,dir){await setPref("ws",name);const last=inWs().at(-1);if(last)cur=last.id;else newTab(false,true);
  render();if(sheet==="switcher")drawSwitcher(dir);toast(name)}

// ---------- tabs ----------
function newTab(priv,quiet,keepPlaying){if(!keepPlaying)maybeFloat(cur);const t={id:nid++,native:null,url:"",title:"",priv:!!priv,ws:curWs(),canBack:false,canFwd:false,last:Date.now()};tabs.push(t);cur=t.id;
  if(!quiet){show(null);render()}return t}
let prevTab=null;
function select(id,anim){const t=tabs.find(x=>x.id===id);if(!t)return;if(id!==cur)prevTab=cur;if(t.ws!==curWs())setPref("ws",t.ws);toolsShow(true);if(id!==cur)maybeFloat(cur);if(floating===t.native){floating=null;native("floatClose",{stop:false}).catch(()=>{})}if(bgMedia===id){bgMedia=null;native("media",{id:t.native,action:"release"}).catch(()=>{})}cur=id;t.last=Date.now();show(null);
  if(anim){const p=$("#pill");p.classList.add(anim);setTimeout(()=>p.classList.remove(anim),180)}
  if(t.url&&!t.native)openNative(t);render()}
// A link opened from a private tab stays private.
const privNow=()=>!!(T()&&T().priv);
function bgTab(u,priv){const keep=cur,t=newTab(priv,true,true);t.url=u;cur=keep;inv("open_tab",{input:u,private:priv,space:priv?"":spaceOf(t.ws)}).then(id=>{t.native=id;inv("switch_tab",{label:T().native||"none"});render();toast(priv?"Opened in a private background tab":"Opened in a background tab")}).catch(()=>{})}
async function openNative(t){try{const r=await inv("open_tab",{input:t.url,private:t.priv,space:spaceOf(t.ws)});t.native=typeof r==="string"?r:r;render()}catch(e){toast("Couldn’t open that page")}}
let touring=false,calling=false;   // a call fills the screen, so the page steps aside
function syncNative(){const t=T();inv("switch_tab",{label:(!sheet||dock)&&!typing&&!touring&&!calling&&t&&t.native?t.native:"none"}).catch(()=>{})}
// The page is a native view above this screen: anything drawn here over the page would be hidden behind it.
// While a page is in front, notices, new messages and download progress are native cards on top of it (TabsPlugin.card).
const overPage=()=>{const t=T();return (!sheet||!!dock)&&!typing&&!touring&&!calling&&!!(t&&t.native)&&!document.querySelector(".act.on")};
const cardH={};function card(o){cardH[o.id]=o;const {onTap,onAction,...x}=o;native("card",x).catch(()=>{})}
const cardHide=id=>{if(cardH[id]){delete cardH[id];native("card",{id,show:false}).catch(()=>{})}};
function welcome(){touring=true;show(null);syncNative();HUSH_WELCOME.show({engine:state.settings.search,setEngine:v=>inv("set_setting",{key:"search",value:v}).then(()=>loadState()).catch(()=>{}),
  importStuff:()=>openVault(true),tour:()=>setTimeout(startTour,50),done:()=>{touring=false;setPref("toured","1");syncNative()}})}
// Hands-on tour, offered from the welcome screen and settings (coach.js): you do each thing for real; the page itself is hidden while it runs.
async function tourVideos(){const U1="https://m.youtube.com/watch?v=dQw4w9WgXcQ",U2="https://m.youtube.com/watch?v=jNQXAC9IVRw";
  splitClose();await go(U1);const keep=cur,t=newTab(false,true,true);t.url=U2;cur=keep;
  t.native=await inv("open_tab",{input:U2,space:spaceOf(t.ws)});await inv("switch_tab",{label:T().native||"none"});render()}
function startTour(){touring=true;show(null);syncNative();const u0=(T()||{}).url||"",tor0=torOn,menu=()=>{if(sheet!=="menu"){drawMenu();show("menu")}};
  const fin=()=>{touring=false;setPref("toured","1");show(null);syncNative()};
  HUSH_COACH.run([
    {title:"Hi, I’m Hush!",text:"I’ll show you around — about 3 minutes, and you’ll try everything yourself. Hush blocks ads and trackers, has Tor built in, splits the screen for up to 4 videos, and includes private messaging (Murmur), Echo and an offline assistant. Ready?",place:"center"},
    // 1. Browsing
    {sel:"#url",title:"Go to a site",text:"The address bar does both: type a site (espn.com) or a search. Shortcuts search one site directly — !yt YouTube, !w Wikipedia, !a Amazon, !r Reddit. Swipe the bar left/right to switch tabs.",doText:"Tap the bar, type a site and press Go",until:()=>{const u=(T()||{}).url||"";return u!==u0&&/^https?:/.test(u)}},
    {sel:"#shield",title:"Your shield",text:"Ads, trackers, cookie banners and popups are blocked on every site. The shield shows what was stopped here and has switches just for this site.",doText:"Tap the shield",until:()=>sheet==="site"},
    {sel:"#site",place:"bottom",title:"Per-site control",text:"If a site ever breaks, turn its protection off here — only for that site. You can also allow or block JavaScript, always open it in Tor, leave yourself a note, and check its connection. Tap Next when you’re ready.",before:()=>{if(sheet!=="site"){const b=$("#shield");b&&b.click()}}},
    // 2. Tabs
    {title:"Let’s try split screen",text:"Split screen shows several pages at once. I’ll open two YouTube videos for you so you can try it right now.",place:"center",before:()=>show(null),
     extra:b=>{const g=document.createElement("button");g.textContent="Open two videos";g.className="hc-on";g.onclick=async()=>{g.disabled=true;g.textContent="Opening…";try{await tourVideos()}catch(e){}b.querySelector("[data-a=next]").click()};
       const n=b.querySelector("[data-a=next]");n.classList.remove("hc-on");n.textContent="Skip this part";b.querySelector(".hc-row").insertBefore(g,n)}},
    {sel:"#tb-tabs",title:"Open your tabs",text:"Both videos are open as tabs now. All your tabs show as cards here — swipe one away to close it, and the chips at the top are workspaces (groups like Sports or Work).",doText:"Tap the tabs button",before:()=>show(null),until:()=>sheet==="switcher"},
    {sel:"#switcher",place:"top",title:"Add one to the split",text:"Press and hold the card that isn’t your current tab, then choose “Add to split screen”.",doText:"Hold a card › Add to split screen",before:()=>{if(sheet!=="switcher"){drawSwitcher();show("switcher")}},until:()=>splitSet.size>0},
    {title:"You’re splitting!",text:"Tap a half to give it the sound — it gets a blue ring and the other keeps playing quietly. Tap the picture with the ring to play or pause, and use the little bar for volume and seeking. Drag the line to resize; hold a half to swap them. In ⋯ › Split screen: Spotlight layout, keep the screen awake, and Scenes to save the setup.",place:"bottom",before:()=>show(null)},
    // 3. Privacy
    {sel:"#tb-menu",title:"The menu",text:"Tor, private tabs, Murmur, Echo, the assistant, split screen and settings all live here.",doText:"Tap the menu button",before:()=>show(null),until:()=>sheet==="menu"},
    {sel:"#m-tor",title:"Tor in one switch",text:"Tor bounces your connection through 3 relays so sites can’t see your IP address or location. Pages load a bit slower. Hush also hides your language, time zone and screen size, but a site can still tell that you use Hush.",doText:"Flip the Tor switch (or Skip)",before:menu,until:()=>torOn!==tor0},
    {sel:"#m-new",title:"Private tabs",text:"A private tab keeps nothing — no history, and its cookies are gone when you close it. Hold a tab › Self-destruct to have any tab close and wipe itself after a set time.",before:menu},
    {sel:"#url",title:"Commands — and the panic button",text:"Holding the address bar opens Commands: type what you want — “split”, “dark”, “sleep timer”, a friend’s name. “Panic” closes every private tab and locks Murmur in one tap.",doText:"Hold the address bar",before:()=>show(null),until:()=>sheet==="cmd"},
    // 4. Apps
    {sel:"#tb-ai",title:"Your AI assistant",text:"One tap, any time: summarize the page you’re on, ask about it, or ask anything. Name it whatever you like. Run it free on Groq (fast and smart) or fully private on your phone.",before:()=>show(null)},
    {sel:"#m-msg",title:"Murmur — private messages",text:"Chat, send photos and call other Hush users. End-to-end encrypted, always through Tor, no phone number. Add friends by QR code or a one-time invite; watch videos together in sync.",before:menu},
    {sel:"#m-echo",title:"Echo — your private social network",text:"Post to close friends or circles you choose, or go public. Your feed is tuned on your phone, not by someone else’s algorithm.",before:menu},
    {sel:"#m-set",title:"Settings & the guide",text:"Make Hush yours: looks, security level, bottom bar, background play. At the bottom, Settings › Help has the full guide to every feature and this walkthrough.",before:menu},
    {title:"You’re set ",text:"That’s the tour — the split screen is closed again so you can start fresh. Open the guide any time for more detail and examples.",place:"center",last:true,before:()=>{show(null);if(splitSet.size)splitClose()},
     extra:b=>{const g=document.createElement("button");g.textContent="Open the guide";g.onclick=()=>{HUSH_COACH_END();openGuide()};b.querySelector(".hc-row").insertBefore(g,b.querySelector("[data-a=back]"))}}
  ],{onEnd:fin});
  window.HUSH_COACH_END=()=>{document.getElementById("hc")?.remove();fin()}}
const closedStack=[];function reopenTab(){const b=closedStack.pop();if(!b)return toast("No recently closed tabs");if(b.ws!==curWs()&&wsList().includes(b.ws))setPref("ws",b.ws);newTab();go(b.url)}
async function closeTab(id){const t=tabs.find(x=>x.id===id);const back=t&&!t.priv&&!t.tor&&/^https?:/.test(t.url||"")?{url:t.url,ws:t.ws}:null;if(back){closedStack.push(back);if(closedStack.length>25)closedStack.shift()}if(t&&t.native&&floating===t.native){floating=null;native("floatClose",{stop:true}).catch(()=>{})}if(t&&t.native)inv("close_tab",{label:t.native}).catch(()=>{});
  splitSet.delete(id);tabs=tabs.filter(x=>x.id!==id);if(!inWs().length)newTab(false,true);else if(cur===id)cur=inWs().at(-1).id;splitSet.delete(cur);if(!splitSet.size){splitWith=null;native("splitTab",{id:""}).catch(()=>{})}render();saveSession();if(sheet==="switcher")drawSwitcher();
  if(back)toast("Tab closed",["Undo",reopenTab])}
function step(d){const w=inWs();if(w.length<2){toast(d>0?"No tab to the right":"No tab to the left");return}const i=w.findIndex(t=>t.id===cur),j=i+d;
  if(j<0||j>=w.length){toast(d>0?"Last tab":"First tab");return}vibe();select(w[j].id,d>0?"sl":"sr");toast(bare(w[j].url)||"New tab")}
function goHome(){const t=T();if(!t||!t.native)return;inv("close_tab",{label:t.native}).catch(()=>{});t.native=null;t.url="";t.title="";t.canBack=false;t.canFwd=false;show(null);syncNative();render();saveSession()}
function goBack(){const t=T();if(t&&t.native&&!t.canBack&&!splitSet.size)goHome();else inv("nav",{action:"back"})}
async function go(v){
  v=v.trim();if(!v)return;const t=T();typing=false;$("#url").blur();
  if(/^!h(ome|ush)?$/i.test(v)){$("#url").value="";newTab(!!t.priv,true);show(null);render();return}
  progress(true);
  try{ if(t.native) await inv("navigate",{input:v}); else { t.url=v; t.native=await inv("open_tab",{input:v,private:t.priv,space:spaceOf(t.ws)}); } }
  catch(e){progress(false);return toast("Couldn’t open that page")}
  render();
}
/** Phones show little of an address, so the start of "accounts.google.com.sign-in.example" would look like Google. Show the site's name, cut at the front if it must be. */
function shownUrl(u){if(pref("full_url")==="on")return u;const h=bare(u);if(!h||!/^https?:/.test(u))return u;const e=$("#url"),w=e.clientWidth;if(!w)return h;const c=shownUrl.c||(shownUrl.c=document.createElement("canvas").getContext("2d"));c.font=getComputedStyle(e).font;
  const pad=parseFloat(getComputedStyle(e).paddingLeft)+parseFloat(getComputedStyle(e).paddingRight)+4;if(c.measureText(h).width<=w-pad)return h;let k=1;while(k<h.length-4&&c.measureText("…"+h.slice(k)).width>w-pad)k++;return "…"+h.slice(k)}
function render(){curtain();
  const t=T(), h=t?hostOf(t.url):"", live=!!(t&&t.native);
  document.body.classList.toggle("priv",!!t?.priv);
  if(document.activeElement!==$("#url"))$("#url").value=live?shownUrl(t.url):"";
  $("#url").placeholder=t?.priv?"Private — nothing is saved":"Search or enter address";
  $("#shield").classList.toggle("off",allow.has(h));$("#shield").classList.toggle("priv",!!t?.priv);
  $("#tabs-btn span").textContent=inWs().length;$("#tb-tabs span").textContent=inWs().length;$("#tb-back").disabled=!live;$("#tb-fwd").disabled=!(live&&t.canFwd);
  const snd=$("#snd");snd.style.display=live&&(t.audio||t.muted)&&!typing?"grid":"none";snd.innerHTML=t?.muted?MUT:SPK;snd.setAttribute("aria-label",t?.muted?"Unmute this tab":"Mute this tab");
  npDraw();$("#tb-tabs").classList.toggle("playing",tabs.some(x=>x.id!==cur&&x.audio&&!x.muted));$("#tabs-btn").classList.toggle("playing",tabs.some(x=>x.id!==cur&&x.audio&&!x.muted));
  if(typing){renderSuggest();syncNative();return}
  const hk=live?"":cur+"|"+!!t?.priv+"|"+state.bookmarks.length;
  if(live){$("#view").innerHTML="";$("#view").dataset.h=""}else if($("#view").dataset.h!==hk){$("#view").dataset.h=hk;renderHome(t)}
  if(!live)loadStats();
  syncNative();
}
function progress(on){const b=$("#bar");b.classList.remove("done");if(on){b.classList.remove("on");void b.offsetWidth;b.classList.add("on")}else{b.classList.remove("on");b.classList.add("done")}}
let saveT;function saveSession(){if(pref("restore")!=="on")return;clearTimeout(saveT);saveT=setTimeout(()=>
  inv("session_save",{tabs:tabs.filter(t=>!t.priv&&!t.tor&&t.url.startsWith("https://")).map(t=>({url:t.url,ws:t.ws}))}).catch(()=>{}),800)}
const fmt=n=>n>=1e6?(n/1e6).toFixed(1)+"M":n>=1e4?Math.round(n/1e3)+"k":n.toLocaleString();
async function loadStats(){try{const s=await inv("get_stats"),el=$("#stats");if(el)el.innerHTML=s.total||1?HX.report(s.week||0):"Ads, trackers and cookie banners are blocked automatically."}catch(e){}}

// ---------- gestures: one helper for tap / long-press / swipes ----------
function gesture(el,h){let x0,y0,t0,lp,moved,fired;
  el.addEventListener("touchstart",e=>{const p=e.touches[0];x0=p.clientX;y0=p.clientY;t0=Date.now();moved=false;fired=false;
    if(h.long)lp=setTimeout(()=>{fired=true;vibe();h.long()},480)},{passive:true});
  el.addEventListener("touchmove",e=>{const p=e.touches[0],dx=p.clientX-x0,dy=p.clientY-y0;
    if(Math.abs(dx)>10||Math.abs(dy)>10){moved=true;clearTimeout(lp)}if(h.drag)h.drag(dx,dy,e)},{passive:true});
  el.addEventListener("touchend",e=>{clearTimeout(lp);const p=e.changedTouches[0],dx=p.clientX-x0,dy=p.clientY-y0,fast=Date.now()-t0<600;
    if(fired){e.preventDefault();return}
    if(moved&&fast&&Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.4){e.preventDefault();(dx<0?h.left:h.right)?.()}
    else if(moved&&fast&&Math.abs(dy)>45&&Math.abs(dy)>Math.abs(dx)*1.4){e.preventDefault();(dy<0?h.up:h.down)?.()}
    else if(moved&&h.dragEnd)h.dragEnd(dx,dy);
    else if(!moved&&h.tap){e.preventDefault();h.tap()}},{passive:false});
  if(h.tap)el.addEventListener("click",e=>{if(!("ontouchstart" in window))h.tap()});
}
// Address bar: ← → switch tabs · swipe toward the page = tab grid · hold = command sheet.
const toPage=()=>pref("bar_pos")==="bottom"?"up":"down";
gesture($("#top"),{left:()=>step(1),right:()=>step(-1),
  up:()=>toPage()==="up"&&openSwitcher(), down:()=>toPage()==="down"&&openSwitcher(),
  long:()=>{if(document.activeElement!==$("#url"))openCmd()}});
// Tabs button: tap = all tabs; tap twice quickly = jump back to the tab you were just on.
let tabsT=0;
gesture($("#tb-tabs"),{tap:()=>{if(tabsT){clearTimeout(tabsT);tabsT=0;if(prevTab&&tabs.some(x=>x.id===prevTab)){select(prevTab);toast("Back to your previous tab")}else openSwitcher();return}
    tabsT=setTimeout(()=>{tabsT=0;openSwitcher()},260)},long:()=>{if(T()?.native){vibe();inv("page_action",{action:"wheel"}).catch(()=>{})}}});
gesture($("#tb-back"),{tap:goBack,long:()=>{drawHistory();show("history")}});$("#tb-fwd").onclick=()=>inv("nav",{action:"fwd"});gesture($("#tb-new"),{tap:()=>newTab(),long:()=>actions("New tab",[["Paste and go",pasteGo],["Reopen closed tab",reopenTab],["New private tab",()=>newTab(true)],["New tab",()=>newTab()]])});
// Paste and go: open whatever link (or search) you just copied, in a new tab.
async function pasteGo(){let t="";try{t=((await native("clipText"))||{}).text||""}catch(e){}t=t.trim();
  if(!t)return toast("Nothing copied yet — copy a link first");newTab();go(t.slice(0,2000))}
$("#tb-menu").onclick=()=>{drawMenu();show("menu")};$("#msg-btn").onclick=$("#tb-msg").onclick=()=>openMsgs();
// One tap: your assistant. The button shows its initial.
$("#tb-ai").onclick=()=>{vibe&&vibe();openAssistant()};
const aiBtn=()=>{try{const n=HX.aiName();$("#tb-ai .tb-av").textContent=(n.trim()[0]||"A").toUpperCase();$("#tb-ai").setAttribute("aria-label",n)}catch(e){}};addEventListener("hush-ai-name",aiBtn);setTimeout(aiBtn,0);
gesture($("#tabs-btn"),{tap:()=>openSwitcher(),long:()=>{if(T()?.native){vibe();inv("page_action",{action:"wheel"}).catch(()=>{})}else actions("Tabs",[["New tab",()=>newTab()],["New private tab",()=>newTab(true)],["Close this tab",()=>closeTab(cur)]])}});
gesture($("#menu-btn"),{tap:()=>{drawMenu();show("menu")},long:()=>T()?.native&&findMode(true)});
gesture($("#shield"),{tap:()=>{if(T()?.native){drawSite();show("site")}},long:()=>quickShield()});
async function quickShield(){const t=T(),h=hostOf(t?.url);if(!h)return;await inv("toggle_shield",{host:h});allow.has(h)?allow.delete(h):allow.add(h);
  toast(allow.has(h)?"Shield off for "+bare(t.url):"Shield on");render();inv("nav",{action:"reload"})}
// Swipe a sheet's title down to close it.
function sheetGestures(el){gesture(el,{down:()=>show(null)})}

// ---------- typing: suggestions replace the page while the address bar is focused ----------
let sugItems=[];
$("#url").addEventListener("focus",e=>{const t=T(),v=t&&t.native?t.url:"";e.target.value=v;typing=true;syncNative();renderSuggest();if(v)setTimeout(()=>{if(e.target.value===v)e.target.select()},0)});
$("#url").addEventListener("blur",()=>setTimeout(()=>{if(document.activeElement!==$("#url")){typing=false;document.body.classList.remove("typing");render()}},120));
$("#url").addEventListener("focus",()=>document.body.classList.add("typing"));
$("#snd").onclick=()=>toggleMute(T());
$("#mic").onpointerdown=e=>{e.preventDefault();voice()};
async function voice(){try{const r=await native("voice");if(r&&r.text){$("#url").value=r.text;go(r.text)}}catch(e){toast(String(e).includes("available")?"Voice search isn’t available on this phone":"Didn’t catch that")}}
$("#url").addEventListener("input",()=>renderSuggest());
$("#url").addEventListener("keydown",e=>{if(e.key==="Enter")go(e.target.value)});
async function renderSuggest(){const q=$("#url").value.trim(),v=$("#view");
  if(!q){v.innerHTML=`<div class="sug">${inWs().filter(t=>t.id!==cur&&t.url).slice(-5).reverse().map(t=>`<button data-tab="${t.id}"><i>⇥</i><span>${esc(t.title||bare(t.url))}</span><small>Tab</small></button>`).join("")}</div>`;wireSug();return}
  const url=/^\S+\.\S+$/.test(q)||/^https?:/i.test(q);
  sugItems=[{go:q,icon:url?"→":"⌕",title:url?q:"Search for “"+q+"”"}];
  tabs.filter(t=>t.id!==cur&&t.url.toLowerCase().includes(q.toLowerCase())).slice(0,2).forEach(t=>sugItems.push({tab:t.id,icon:"⇥",title:t.title||bare(t.url),note:"Tab"}));
  try{(await inv("suggest",{q})).forEach(x=>sugItems.push({go:x.url,icon:x.kind==="bookmark"?"★":"↺",title:x.title||bare(x.url),note:x.kind==="bookmark"?"Bookmark":"History"}))}catch(e){}
  if($("#url").value.trim()!==q||!typing)return;
  v.innerHTML=`<div class="sug">${sugItems.map((s,i)=>`<button data-i="${i}" class="${i?"":"sel"}"><i>${esc(s.icon)}</i><span>${esc(s.title)}</span><small>${esc(s.note||"")}</small></button>`).join("")}</div>`;wireSug()}
function wireSug(){$("#view").querySelectorAll("[data-i]").forEach(b=>b.onpointerdown=e=>{e.preventDefault();const s=sugItems[b.dataset.i];s.tab?select(s.tab):go(s.go)});
  $("#view").querySelectorAll("[data-tab]").forEach(b=>b.onpointerdown=e=>{e.preventDefault();typing=false;$("#url").blur();select(+b.dataset.tab)})}

// ---------- find in page (native: counts come back as a `find` event) ----------
function findMode(on){finding=on;$("#pill").classList.toggle("finding",on);if(on){$("#findq").value="";$("#findn").textContent="";$("#findq").focus()}
  else{inv("page_action",{action:"find-clear"}).catch(()=>{});$("#findq").blur()}}
const findGo=back=>{const q=$("#findq").value;if(q)inv("page_action",{action:back?"find-back":"find",arg:q})};
let findT;$("#findq").addEventListener("input",()=>{clearTimeout(findT);findT=setTimeout(()=>findGo(false),250)});
$("#findq").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();findGo(false)}});
$("#findup").onclick=()=>findGo(true);$("#finddn").onclick=()=>findGo(false);$("#findx").onclick=()=>findMode(false);
$("#reload").onclick=()=>{const t=T();if(t&&t.native){progress(true);inv("nav",{action:"reload"})}};

// ---------- events from the Android plugin (window.__hushEvent) ----------
window.__hushEvent=(name,d)=>{
  // Groq's key page handed over a new key (harden.js): connect the assistant, close that tab, open the assistant.
  if(name==="groqKey"){if(!confirm('Connect the assistant with the Groq key from this page?'))return;toast("Checking your key through Tor…");HX.ai.connectGroq(d.key).then(()=>{const t=tabs.find(x=>x.native===d.id);if(t&&inWs().length>1)closeTab(t.id);toast("✓ "+HX.aiName()+" is ready — powered by Groq");openAssistant()}).catch(e=>toast(String(e&&e.message||e)));return}
  if(name==="card"){const c=cardH[d.id];if(!c)return;const f=d.a==="action"?c.onAction:c.onTap;cardHide(d.id);if(f)f();return}
  if(name==="guardLost"){if(torOn&&confirm("Tor mode’s extra protection was switched off, probably by another VPN. Until it’s back, a hostile site could find out your real address.\n\nTurn it back on?"))native("guardAsk").then(g=>g.ok?native("guardOn"):{ok:false}).then(r=>toast(r.ok?"Protection is back on":"Protection is still off — turn Tor mode off to be safe"));return}
  if(name==="torNeeded"){const t=tabs.find(x=>x.native===d.id);if(t)t.url=d.url;torFor(d.url);return}
  if(name==="splitFocus"){splitFocusNat=d.id||null;render();return}
  if(name==="splitMenu"){const t=tabs.find(x=>x.native===d.id);if(!t)return;splitMix=!!d.mix;
    actions(bare(t.url)||"This pane",[["Swap places",()=>native("splitSwap")],
      [splitMix?"Mix audio from all panes: on (tap to turn off)":"Mix audio from all panes: off (tap to turn on)",()=>{splitMix=!splitMix;native("splitMix",{on:splitMix});toast(splitMix?"All panes play sound":"Only the highlighted pane has sound")}],
      ...(d.n===2?[["Give this pane more room",()=>native("splitRatio",{id:d.id,delta:0.1,even:false})],["Give this pane less room",()=>native("splitRatio",{id:d.id,delta:-0.1,even:false})],["Even split",()=>native("splitRatio",{id:d.id,delta:0,even:true})]]:[]),
      ["Close this pane",()=>closeTab(t.id)]])}
  if(name==="floatEnded"){if(floating===d.id)floating=null;return}if(name==="favicon"){if(typeof d.data==="string"&&d.data.startsWith("data:image/png;base64,")&&d.data.length<20000)saveIcon(d.host||"",d.data);return}if(name==="blocked"){HX.siteHit(d.host,+d.n||0);return}
  if(name==="popupBlocked"){HX.bump("pop");toast("Blocked a popup ad — you stayed on the page");return}
  if(name==="linkTab"){const u=d.url;if(!/^https?:/.test(u))return;const s=tabs.find(x=>x.native===d.id);bgTab(u,!!(s&&s.priv));return}
  if(name==="tabUrl"){const t=tabs.find(x=>x.native===d.id);if(!t)return;t.url=d.url;t.title=d.title||t.title;t.canBack=d.canBack;t.canFwd=d.canFwd;
    if(d.state==="finished"&&torOn)HX.bump("tor");
    if(d.state==="finished"&&t.id===cur){const n=HX.tabNote.get(d.url);if(n)toast(""+n.slice(0,90))}
    if(d.state==="finished"){if(!t.priv&&!torOn&&d.url.startsWith("http"))inv("history_add",{url:d.url,title:t.title||bare(d.url)}).catch(()=>{});if(!t.priv&&!torOn&&t.id===cur)HXBR.seen(d.url,brainA());if(t.id===cur&&!t.priv&&!torOn)try{HM.api.togetherNav(d.url)}catch(e){}saveSession()}
    if(torOn&&d.state==="started"&&d.url!==t.preTor)t.tor=true;   // opened inside Tor: never reload it outside
    if(d.state==="started"&&!torOn&&/^https?:/.test(d.url)&&listHas("tor_sites",bare(d.url)))torFor(d.url);
    if(t.id===cur){progress(d.state==="started");toolsShow(true);render();requestAnimationFrame(insets)}}
  else if(name==="pdf"){if(pref("pdf_viewer")==="false")native("downloadUrl",{url:d.url,ua:d.ua}).catch(()=>{});else openPdf(d)}
  else if(name==="update"){const t=$("#a-updt");if(t)t.textContent=d.state==="failed"?"The download didn’t finish — tap to try again":"Ready — confirm on the install screen";if(d.state==="failed")toast("Update download failed")}
  else if(name==="download"){HX.dl.event(d);if(d.state==="done")vibe();if(sheet==="downloads")drawDownloads()}
  else if(name==="tabAudio"){const t=tabs.find(x=>x.native===d.id);if(t&&t.audio!==!!d.audio){t.audio=!!d.audio;render();if(sheet==="switcher")drawSwitcher()}}
  else if(name==="listen"){listenSt=d.state;if(d.state==="empty")toast("Nothing to read on this page");else if(d.state==="unavailable")toast("No voice is installed — check Android text-to-speech settings");
    else if(d.state==="done")listenSt="";if(sheet==="menu")drawMenu()}
  else if(name==="peek"){if(d.state==="expanded"){const t={id:nid++,native:d.id,url:d.url,title:"",priv:!!d.priv,ws:curWs(),canBack:false,canFwd:false,last:Date.now()};tabs.push(t);cur=t.id;render();saveSession();toast("Opened as a tab")}}
  else if(name==="pick"){toast("Removed — it stays hidden on "+bare("https://"+d.host));inv("add_custom_filter",{filter:d.host+"##"+d.sel}).then(loadState).catch(()=>{})}
  else if(name==="screenshot"){if(typeof d.data!=="string"||!d.data.startsWith("data:image/png;base64,"))return;show("xs");$("#xs").innerHTML="";const t=T();
    HX.markup(d.data,{name:"Hush "+(t?bare(t.url):""),save:async x=>{await native("saveImage",{data:x});setTimeout(()=>show(null),0);return "Photos › Pictures/Hush"}});
    const obs=new MutationObserver(()=>{if(!document.querySelector(".hx-shot")){obs.disconnect();if(sheet==="xs")show(null)}});obs.observe(document.body,{childList:true})}
  else if(name==="scroll"){const t=T();if(!t||t.native!==d.id||sheet)return;if(d.y<40||d.dir<0)toolsShow(true);else if(d.dir>0)toolsShow(false)}
  else if(name==="bubble"){if(d.a==="open"){const k=bubbleKey;native("bubble",{show:false}).catch(()=>{});openMsgs(k)}}
  else if(name==="gesture"){HX.gesture(d)}
  else if(name==="float"){if(d.a==="open"){floating=null;const t=tabs.find(x=>x.native===d.id);if(t)select(t.id)}else if(d.a==="close")floating=null;
    else if(d.a==="moved")setPref("float_pos",[d.x,d.y,d.w].map(Math.round).join(","))}
  else if(name==="watchPick"){if(T()&&T().priv)return toast("Private tabs aren’t remembered, so nothing can be watched there");HX.watchAdd({url:d.url,sel:d.sel,text:d.text,tor:torOn});toast("Watching “"+String(d.text||"").slice(0,40)+"”");openWatch()}
  else if(name==="thumb"){const t=tabs.find(x=>x.native===d.id);if(t&&!t.priv&&typeof d.data==="string"&&d.data.startsWith("data:image/jpeg;base64,")){t.thumb=d.data;if(sheet==="switcher")drawSwitcher()}}
  else if(name==="find"){$("#findn").textContent=d.count?d.index+"/"+d.count:"0"}
  else if(name==="longpress"){if(!d.url)return;const u=d.url;
    actions(d.kind==="image"?"Image":u,[
      ...(d.kind==="image"?[]:[["Peek — preview without leaving",()=>native("peek",{url:u}).catch(e=>toast(String(e)))]]),
      ["Open in new tab",()=>{const t=newTab(privNow(),true);t.url=u;openNative(t);render();toast("Opened in new tab")}],
      ...(d.kind==="image"||!T()?.native?[]:[["⬒ Open in split screen (new tab beside this one)",()=>openInSplit(u)]]),
      ["Open in background",()=>bgTab(u,privNow())],
      ["Open in private tab",()=>{const t=newTab(true,true);t.url=u;openNative(t);render()}],
      ["Copy link",()=>copy(u)],["Show QR code",()=>qrSheet(u)]])}
  else if(name==="icon"){/* the app's own guess can belong to the previous page: icons now come from the page itself ("favicon") */}
  else if(name==="openUrl"){handleIncoming()}
  else if(name==="permission"){const ask=d.ask||0,t0=Date.now(),say=(allow,remember)=>{if(Date.now()-t0<500)allow=remember=false;/* a tap meant for the page underneath */permAsk=null;native("permissionReply",{allow,remember,ask})};const no=()=>say(false,false);const what=(d.kinds||[]).map(k=>({camera:"camera",microphone:"microphone",location:"location"}[k]||k)).join(" & ");
    actions(bare("https://"+d.host)+" wants to use your "+what,[["Allow",()=>say(true,true)],
      ["Allow this time",()=>say(true,false)],["Block",()=>say(false,true)]]);permAsk=no;
    $("#scrim").onclick=closeActions}
  else if(name==="back"){if(document.querySelector(".act.on"))closeActions();else if(finding)findMode(false);else if(sheet)show(null);else if(typing)$("#url").blur();
    else if(T()&&T().native&&!splitSet.size)goHome();else if(inWs().length>1)closeTab(cur)}
};

// ---------- action sheet (long-press menus) ----------
function actions(title,list){if(permAsk)permAsk();const a=$("#act");
  a.innerHTML=`<div class="grab"></div><p>${esc(title)}</p>`+list.map((x,i)=>`<button data-a="${i}">${esc(x[0])}</button>`).join("");
  a.querySelectorAll("[data-a]").forEach(b=>b.onclick=()=>{closeActions();list[b.dataset.a][1]()});
  a.classList.add("on");$("#scrim").classList.add("on");inv("switch_tab",{label:"none"}).catch(()=>{})}
let permAsk=null;   // an open "wants to use your camera" question: closing it any way but a button means no
function closeActions(){if(permAsk){const f=permAsk;setTimeout(()=>{if(permAsk===f)f()},0)}$("#act").classList.remove("on");$("#scrim").classList.remove("on");syncNative()}
$("#scrim").onclick=closeActions;gesture($("#act"),{down:closeActions});
async function copy(t){try{await navigator.clipboard.writeText(t);toast("Copied")}catch(e){toast("Couldn’t copy")}}
function qrSheet(u){const el=$("#site");el.innerHTML=head("Scan to open")+`<div class="qr">${hushQR.svg(u)}</div><p style="text-align:center;color:var(--mute);font-size:13px;word-break:break-all">${esc(u)}</p>`;wire(el);show("site")}

// ---------- sheets ----------
// ---------- start page, Listen, Boosts, Peek, screenshots, auto-archive (shared code in extras.js) ----------
let listenSt="",lRate=1,torOn=false,floating=null;
function torInfo(){$("#xs").innerHTML=head("What is Tor?")+'<div style="padding:0 6px 24px">'+HX.TOR_INFO+'</div>';wire($("#xs"));show("xs")}
// Hush Messenger (full-screen sheet). Stays connected through Tor in the background once set up.
HUSH_KEEP.init({get:n=>native('secretGet',{name:n}).then(r=>r&&typeof r.value==='string'?r.value:null),set:(n,v)=>native('secretSet',{name:n,value:v}),del:n=>native('secretDel',{name:n})}).then(r=>{if(r)location.reload()});
const HM=HushMsg({torOn:()=>torOn,ai:{ready:()=>HX.ai.status()==="ready",ask:(p,on)=>HX.ai.ask(p,on,200)},haptic:vibe,inv,secret:{get:n=>native('secretGet',{name:n}).then(r=>r&&typeof r.value==='string'?r.value:null),set:(n,v)=>native('secretSet',{name:n,value:v}),del:n=>native('secretDel',{name:n})},biometric:()=>native('biometric'),invRaw:(c,d,h)=>window.__TAURI__.core.invoke(c,d,{headers:h}),listen:(e,f)=>window.__TAURI__.event.listen(e,f),toast,mobile:true,open:u=>{show(null);newTab(false,true);go(u)},
  page:()=>{const t=T();return t&&t.native&&!t.priv&&/^https?:/.test(t.url)?{url:t.url}:null},
  badge:n=>{for(const b of [$("#msg-btn"),$("#tb-msg")]){b.classList.toggle("msgdot",n>0);b.dataset.n=n>99?"99+":n}},banner:m=>{if(sheet==="msgs")return;msgBanner(m)},calling:on=>{calling=on;syncNative()},notify:m=>native("notify",{key:m.key,title:m.title,text:m.text,count:m.count||1}).catch(()=>{}),clearNotif:k=>native("clearNotif",{key:k}).catch(()=>{}),live:on=>{native("msgLive",{on}).catch(()=>{});if(on&&!pref("notif_asked")){setPref("notif_asked","1");native("notifPerm").catch(()=>{})}},qr:s=>{try{return hushQR.svg(s)}catch(e){return ""}},close:()=>{HM.close();show(null)},
  onIncoming:(key,txt,color)=>{if(sheet==="msgs")return;bubbleKey=key;native("bubble",{show:true,text:txt,color}).catch(()=>{})},
  saveImage:d=>native("saveImage",{data:d}).then(()=>toast("Saved to Photos")).catch(e=>toast(String(e))),
  media:(a,v)=>inv("page_action",{action:"media-"+a,arg:v==null?undefined:String(v)}).catch(()=>{}),
  scrollGet:async()=>parseFloat(await inv("page_query",{q:"scroll"})),scroll:f=>inv("page_action",{action:"scroll-frac",arg:String(f)}).catch(()=>{}),
  togetherBar:(st,cb)=>{togSt=st?[st,cb]:null;$("#tog").style.display=st?"grid":"none"}});
var togSt=null;$("#tog").onclick=()=>{if(!togSt)return;const [st,cb]=togSt;actions(st.title,st.items.map(([l,a])=>[l,()=>cb(a)]))};
function noteDraw(){let n=0;try{const t=T();if(t&&t.native&&!t.priv&&/^https?:/.test(t.url))n=EC.notesFor(t.url).length}catch(e){}$("#mnote").style.display=n?"grid":"none";$("#mnote b").textContent=n||""}
$("#mnote").onclick=()=>{show("echos");EC.openPage($("#echos"))};
var bubbleKey=null;var splitWith=null;
// The Hush guide (guide.js): "Try it" opens the real feature.
function openGuide(){$("#xs").innerHTML='<div id="guidex" style="padding:14px 10px"></div>';show("xs");
  HUSH_GUIDE.open($("#guidex"),{mobile:true,done:()=>show(null),act:a=>{const go={cmd:()=>openCmd(),tabs:()=>{drawSwitcher();show("switcher")},site:()=>{drawSite();show("site")},
    settings:()=>{drawSettings();show("settings")},split:()=>splitMenu(),msgs:()=>openMsgs(),echo:()=>openEcho(),reading:()=>{drawReading();show("reading")},
    gest:()=>{drawSettings();show("settings")},tor:()=>{show(null);drawMenu();show("menu");toast("Tor mode is a switch in this menu")},assistant:()=>openAssistant()}[a];
    try{show(null);go&&go()}catch(e){toast("Open it from the menu")}}})}
// Split screen (2–4 tabs): tap a pane for its sound + highlight; videos fill their pane with full controls.
const splitSet=new Set();
function splitMode(){native("splitMode",{mode:pref("split_mode")==="spot"?"spot":"grid",awake:pref("split_awake")!=="false"}).catch(()=>{})}
async function splitToggle(id){const t=tabs.find(x=>x.id===id);if(!t||!t.native)return;if(floating===t.native)floating=null;
  try{const r=await native("splitTab",{id:t.native});if(splitSet.has(id))splitSet.delete(id);else splitSet.add(id);splitWith=splitSet.size?[...splitSet][0]:null;splitMode();show(null);
    toast(splitSet.size?`Split screen · ${(r&&r.count)||splitSet.size+1} tabs — tap one for its sound`:"Split screen closed")}catch(e){toast(String(e&&e.message||e))}}
// Open a link as a new tab AND put it beside the page you're on (split screen) in one step. The page you're watching keeps playing.
async function openInSplit(u){if(splitSet.size>=3)return toast("Split screen holds up to 4 tabs");
  const pv=privNow(),keep=cur,t=newTab(pv,true,true);t.url=u;cur=keep;
  try{t.native=await inv("open_tab",{input:u,private:pv,space:pv?"":spaceOf(t.ws)});await inv("switch_tab",{label:T().native||"none"});
    await native("splitTab",{id:t.native});splitSet.add(t.id);splitWith=[...splitSet][0];splitMode();render();toast("Split screen · tap a half for its sound")}
  catch(e){toast(String(e&&e.message||e))}}
function splitClose(){splitSet.clear();splitWith=null;native("splitTab",{id:""}).catch(()=>{});show(null)}
const scenes=()=>{try{return JSON.parse(pref("scenes")||"[]")}catch(e){return[]}};
// Scenes: save the tabs in the split (their pages) and bring the whole set back later in one tap.
async function sceneSave(){const ids=[cur,...splitSet].filter(Boolean),urls=ids.map(i=>tabs.find(x=>x.id===i)?.url).filter(u=>/^https?:/.test(u||""));
  if(urls.length<2)return toast("Open a split screen first");const name=(prompt("Name this scene",urls.map(u=>hostOf(u).replace(/^www\./,"")).join(" + "))||"").trim().slice(0,40);if(!name)return;
  const l=scenes().filter(x=>x.name!==name);l.unshift({name,urls,mode:pref("split_mode")||"grid"});await setPref("scenes",JSON.stringify(l.slice(0,12)));toast("Scene saved")}
async function sceneOpen(sc){splitClose();if(sc.mode)await setPref("split_mode",sc.mode);
  const [first,...rest]=sc.urls;go(first);for(const u of rest.slice(0,3)){const keep=cur,t=newTab(false,true,true);t.url=u;cur=keep;
    try{t.native=await inv("open_tab",{input:u,space:spaceOf(t.ws)});await inv("switch_tab",{label:T().native||"none"});await native("splitTab",{id:t.native});splitSet.add(t.id)}catch(e){}}
  splitMode();render();toast("Scene: "+sc.name)}
function splitMenu(){const sc=scenes(),on=splitSet.size>0,spot=pref("split_mode")==="spot",aw=pref("split_awake")!=="false";
  actions("Split screen",[...(on?[["✕ Close split screen",splitClose]]:[]),
    [spot?"▦ Layout: Spotlight — switch to Grid":"▦ Layout: Grid — switch to Spotlight",async()=>{await setPref("split_mode",spot?"grid":"spot");splitMode();toast(spot?"Grid":"Spotlight — the tab you tap gets the big spot")}],
    [aw?"Keep screen awake: on":"Keep screen awake: off",async()=>{await setPref("split_awake",aw?"false":"true");splitMode()}],
    ...(on?[["＋ Save as a scene",sceneSave]]:[["Add tabs: hold a tab in the tab list › Add to split screen",()=>{show("switcher")}]]),
    ...sc.map(x=>["▶ "+x.name,()=>sceneOpen(x)]),
    ...(sc.length?[["Delete a scene",async()=>{const n=prompt("Scene name to delete:\n"+sc.map(x=>x.name).join("\n"));if(n)await setPref("scenes",JSON.stringify(sc.filter(x=>x.name!==n.trim())))}]]:[])])}

// ---------- Murmur banner: a message shows at the top of the app; tap opens the chat, swipe up (or wait) to dismiss ----------
let bnT=0,bnKey=null,bnN=0;
function msgBanner(m){if(overPage()){vibe();card({id:"msg",title:m.name,text:m.text,ini:m.ini||"?",color:/^#/.test(m.color||"")?m.color:"#2A9D8F",top:true,ms:6500,onTap:()=>openMsgs(m.key)});return}
  const el=$("#msgbn");bnN=(bnKey===m.key&&el.classList.contains("on"))?bnN+1:1;bnKey=m.key;
  el.innerHTML=`<i style="background:${m.color}">${esc(m.ini||"?")}</i><div><b>${esc(m.name)}</b><span>${esc(m.text)}</span></div>${bnN>1?`<em>+${bnN-1}</em>`:""}`;
  el.classList.add("on");vibe();clearTimeout(bnT);bnT=setTimeout(()=>el.classList.remove("on"),6500)}
{const el=$("#msgbn");let y0=null;
 el.addEventListener("pointerdown",e=>{y0=e.clientY});
 el.addEventListener("pointermove",e=>{if(y0!=null&&y0-e.clientY>24){y0=null;el.classList.remove("on")}});
 el.addEventListener("pointerup",e=>{if(y0!=null&&Math.abs(e.clientY-y0)<10){el.classList.remove("on");openMsgs(bnKey)}y0=null})}

function openMsgs(chat){HUSH_WELCOME.used("msg");native("bubble",{show:false}).catch(()=>{});show("msgs");HM.open($("#msgs"),typeof chat==="string"?chat:null)}
const EC=HushEcho({haptic:vibe,M:HM.api,toast,mobile:true,page:()=>{const t=T();return t&&t.native&&!t.priv&&/^https?:/.test(t.url)?{url:t.url}:null},open:u=>{show(null);newTab(false,true);go(u)},close:()=>{EC.close();show(null)},openMurmur:pk=>{EC.close();openMsgs(pk||null)},badge:n=>{}});
// Problem reports: add what happened to the videos (mini player / tab / split panes) — events only, no addresses.
const withMedia=o=>native("mediaLog").then(m=>{for(const k in m||{}){const v=String(m[k]||"").replace(/^"|"$/g,"");if(v)o["Video log ("+k+")"]=v}return o}).catch(()=>o);
// One-handed mode: the whole browser (address bar and page) slides down so everything is within thumb reach.
function setReach(on){document.body.classList.toggle("reach",on);setTimeout(insets,30);setTimeout(insets,260);vibe();
  if(on&&!pref("reach_hint")){setPref("reach_hint","1");toast("Tap the top, or swipe up on the bottom bar, to bring it back")}}
$("#reachveil").onclick=()=>setReach(false);
(()=>{const tl=$("#tools");let y0=0,x0=0,t0=0;tl.addEventListener("touchstart",e=>{y0=e.touches[0].clientY;x0=e.touches[0].clientX;t0=Date.now()},{passive:true});
  tl.addEventListener("touchend",e=>{const t=e.changedTouches[0],dy=t.clientY-y0,dx=Math.abs(t.clientX-x0),on=document.body.classList.contains("reach");
    if(Date.now()-t0<600&&dx<50){if(dy>56&&!on)setReach(true);else if(dy<-56&&on)setReach(false)}},{passive:true})})();
function drawPrivacy(){const el=$("#privacy");el.innerHTML=head("Privacy report")+'<div id="pvb"></div>';wire(el);
  HX.privacyReport($("#pvb"),{perms:()=>native("allSitePerms").then(r=>(r&&r.list)||[]),resetPerm:h=>native("resetSitePerms",{host:h})})}
function openEcho(){HUSH_WELCOME.used("echo");show("echos");EC.open($("#echos"))}
// Side panel: Murmur, Echo or your Notes in the bottom half while the page stays usable above it.
function openDock(kind){const id=kind==="echo"?"echos":"msgs";if(dock&&dock!==id){$("#"+dock).classList.remove("dock");dock=null}
  show(id);dock=id;$("#"+id).classList.add("dock");
  if(kind==="echo")EC.open($("#echos"));else{HM.open($("#msgs"));if(kind==="notes")setTimeout(()=>HM.api.openChat("self"),250)}
  syncNative();setTimeout(insets,40);setTimeout(insets,260)}
function dockPick(){actions("Side panel — beside the page",[["Murmur · messages",()=>openDock("murmur")],["Echo · your feed",()=>openDock("echo")],["Notes · notes to yourself",()=>openDock("notes")]])}
setTimeout(()=>{EC.boot();setInterval(noteDraw,4000)},3000);setTimeout(()=>HX.ai.start(),6000);
setTimeout(()=>HM.boot(),2000);
// Floating video: leave a tab that's playing and it keeps going in a small player you can drag and resize.
// Leaving a tab that's playing: Ask / Mini player / Keep playing / Stop (Settings › When you leave a playing video).
var bgMedia=null,bgPaused=false;
function miniPlayer(t){const [x,y,w]=(pref("float_pos")||"").split(",").map(Number);floating=t.native;
  native("media",{id:t.native,action:"release"}).catch(()=>{});if(bgMedia===t.id)bgMedia=null;npDraw();
  native("floatTab",{id:t.native,...(w>0?{x,y,w}:{})}).catch(()=>{floating=null})}
function mediaChoice(t,c){if(!t||!t.native)return;if(c==="mini")miniPlayer(t);
  else if(c==="pause"){native("media",{id:t.native,action:"pause"}).catch(()=>{});if(bgMedia===t.id)bgMedia=null}
  else{bgMedia=t.id;bgPaused=false;native("media",{id:t.native,action:"keep"}).catch(()=>{})}npDraw()}
function maybeFloat(fromId){const t=tabs.find(x=>x.id===fromId);if(!t||!t.native||!t.audio||t.muted||floating===t.native)return;
  const mode=pref("float_video")==="off"?"background":pref("video_leave");
  if(mode!=="ask")return mediaChoice(t,mode);
  bgMedia=t.id;native("media",{id:t.native,action:"keep"}).catch(()=>{});npDraw();   // nothing stops while you decide
  HX.mediaPrompt($("#top"),bare(t.url),(c,remember,quiet)=>{if(remember){setPref("video_leave",c);toast("Saved — change it in Settings")}if(!quiet)mediaChoice(t,c)})}
function npDraw(){const t=tabs.find(x=>x.id===bgMedia);$("#np").style.display=t&&t.id!==cur?"grid":"none";$("#np").classList.toggle("on",!!t&&!bgPaused)}
gesture($("#np"),{tap:()=>{const t=tabs.find(x=>x.id===bgMedia);if(!t)return;actions("♪ "+bare(t.url),[
  [bgPaused?"Play":"Pause",()=>{bgPaused=!bgPaused;native("media",{id:t.native,action:bgPaused?"pause":"play"}).then(()=>{if(bgPaused)native("media",{id:t.native,action:"keep"})});npDraw()}],
  ["Mini player",()=>miniPlayer(t)],["Go to this tab",()=>select(t.id)],["Stop",()=>{native("media",{id:t.native,action:"pause"});bgMedia=null;npDraw()}]])}});
// First time: say plainly what Tor mode does to sign-ins on this phone (cookies are cleared so sites can't connect the two).
const torAsk=()=>pref("tor_ok")==="1"?Promise.resolve(true):new Promise(r=>{let done=false;const fin=v=>{if(!done){done=true;$("#scrim").onclick=closeActions;r(v)}};
  actions("Tor mode hides your address from every site. Websites see you as signed out while it’s on. On some older phones you’ll need to sign in again afterwards too. Android will ask about a VPN: Hush uses it only to block anything that would go around Tor. It connects to no server, and another VPN is paused meanwhile.",[["Turn on Tor mode",()=>{setPref("tor_ok","1");fin(true)}],["Not now",()=>fin(false)]]);$("#scrim").onclick=()=>{closeActions();fin(false)}});
let torBusy=false;
// A site on your "Always use Tor" list: nothing was requested yet. Turn Tor on, then open it.
async function torFor(url){if(torBusy||torOn)return;torBusy=true;try{const id=cur;await setTor(true);if(torOn)toast("Opened through Tor — you set this site to always use Tor");else{const t=tabs.find(x=>x.id===id);if(t&&t.native){inv("close_tab",{label:t.native}).catch(()=>{});t.native=null;t.url="";t.title="";syncNative();render()}toast("Not opened — this site only opens through Tor")}}finally{torBusy=false}}
async function setTor(on){show(null);if(on&&!await torAsk())return;try{
  if(on){const g=await native("guardAsk").catch(()=>({ok:false}));if(!g.ok&&!confirm("Without this permission a hostile site could still find out your real address or internet provider while Tor mode is on.\n\nTurn on Tor mode anyway?"))return;
    toast("Connecting to Tor… the first time can take ~20 s");const port=await inv("tor_start");let r=null;await HUSH_KEEP.around(async()=>r=await native("torMode",{on:true,port}));tabs.forEach(t=>t.preTor=t.url);toast(r&&r.guarded?"Tor mode on — everything Hush sends goes through Tor":"Tor mode on, without Android’s extra protection")}
  else{let n=0;for(const t of tabs.filter(x=>x.tor)){n++;if(t.native)await inv("close_tab",{label:t.native}).catch(()=>{});splitSet.delete(t.id);Object.assign(t,{native:null,url:"",title:"",thumb:null,tor:false,canBack:false,canFwd:false})}
    await HUSH_KEEP.around(()=>native("torMode",{on:false}));toast(n?"Tor mode off — pages you opened in Tor were closed":"Tor mode off")}
  torOn=on;document.body.classList.toggle("tor",on);render()}catch(e){toast(String(e))}}
const HX=HushX({alert:(t,x)=>{if(document.visibilityState==="hidden")native("notify",{key:"hush-scores",title:t,text:x,count:1}).catch(()=>{});else toast(t+": "+x)},askNotify:()=>native("notifPerm").catch(()=>{}),dlOpen:d=>/\.pdf$/i.test(d.name||"")&&d.url&&/^https:/.test(d.url)&&pref("pdf_viewer")!=="false"?openPdf({url:d.url,name:d.name}):native("downloadOpen",{id:d.id}).catch(e=>toast(String(e&&e.message||e))),dlCancel:d=>native("downloadCancel",{id:d.id}).catch(()=>{}),inv,pref,setPref,toast,open:u=>{show(null);go(u)},state:()=>state,reload:()=>loadState(),mobile:true,torOn:()=>torOn,act:id=>runAction(id),
  watchPick:()=>{if(!T()?.native)return toast("Open the page you want to watch first");show(null);setTimeout(()=>native("pick",{mode:"watch"}),200);toast("Tap the price or text to watch")},
  zap:()=>{show(null);setTimeout(()=>native("pick"),200);toast("Tap the thing to remove")}});
function renderHome(t){const v=$("#view");HX.home(v,{priv:!!t?.priv,icon,long:true,
  top:`${WORDMARK}<p class="hx-mute" style="margin-top:-10px">${t?.priv?"private tab — nothing here gets saved.":"nothing here but you."}</p>${pref("sp_stats")!=="off"?'<p class="stats" id="stats"></p>':""}`,
  bottom:`<p class="hint hx-mute">Swipe the address bar ← → to switch tabs · hold a link to peek · hold a shortcut to edit</p>`,after:loadStats})}
setInterval(()=>HX.archiveSweep(tabs,cur,id=>closeTab(id)),5*60000);
setInterval(()=>{HX.destructSweep(tabs,id=>closeTab(id));if(sheet==="switcher")drawSwitcher()},20000);
HX.syncTabsSource(()=>tabs.filter(t=>!t.priv&&!t.tor).map(t=>({u:t.url,n:t.title})));HX.syncInit(HM);
HXVA.init({tab:()=>{const t=T();return overPage()&&t&&/^https?:/.test(t.url)?{id:t.native,url:t.url}:null},query:()=>inv("page_query",{q:"forms"}),fill:(it,h)=>inv("page_action",{action:"fill",arg:JSON.stringify({u:it.user,p:it.pass,h})}),
  show:c=>card(c),hide:id=>cardHide(id),open:()=>openVault(),toast,murmur:HM.api});HX.dl.drop({pos:{top:"calc(env(safe-area-inset-top,0px) + 8px)"},suppress:()=>sheet==="downloads",onAll:()=>{drawDownloads();show("downloads")},over:c=>{if(!c){cardHide("dl");return false}if(!overPage())return false;card({id:"dl",top:true,title:c.title,text:c.text,progress:c.progress==null?-2:c.progress,action:c.action,ms:c.ms||0,onTap:c.onTap,onAction:c.onAction});return true}});setInterval(()=>HX.watchSweep(),5*60000);setTimeout(()=>HX.watchSweep(),20000);
function openWatch(){$("#xs").innerHTML=head("Change watch")+'<div id="wx" style="padding:0 4px 20px"></div>';wire($("#xs"));HX.watchPanel($("#wx"),u=>{newTab(false,true);go(u)});show("xs")}
async function panic(){show(null);try{HM.api.lockNow();EC.close()}catch(e){}
  const gone=tabs.filter(t=>t.priv).map(t=>t.id);for(const id of gone)await closeTab(id).catch(()=>{});if(torOn)inv("tor_new_identity").catch(()=>{});
  native("bubble",{show:false}).catch(()=>{});toast("Panic: private tabs closed, Murmur locked")}
function runAction(id){const t=T();const A={memory:()=>openMemory(),gameday:()=>openGameDay(),privacy:()=>openPolicy(),summarize:()=>openAssistant("sum"),vault:()=>openVault(),panic,back:()=>inv("nav",{action:"back"}),forward:()=>inv("nav",{action:"fwd"}),reload:()=>inv("nav",{action:"reload"}),newtab:()=>newTab(),closetab:()=>closeTab(cur),
  reopen:()=>reopenTab(),nexttab:()=>step(1),prevtab:()=>step(-1),top:()=>inv("page_action",{action:"scroll-top"}),bottom:()=>inv("page_action",{action:"scroll-bottom"}),find:()=>findMode(true),
  reader:()=>inv("page_action",{action:"reader"}),listen:()=>{native("listen",{action:listenSt?"stop":"start",rate:lRate});listenSt=listenSt?"":"playing"},screenshot:()=>native("screenshot").catch(e=>toast(String(e))),
  tor:()=>setTor(!torOn),newid:()=>inv("tor_new_identity").then(()=>inv("nav",{action:"reload"})).catch(e=>toast(String(e))),bookmark:()=>t&&inv("bookmark_add",{title:t.title||bare(t.url),url:t.url}).then(loadState),
  copylink:()=>t&&copy(t.url),dark:async()=>{await setPref("force_dark",pref("force_dark")==="true"?"false":"true");applyDarkNow()},alltabs:()=>openSwitcher(),home:()=>newTab(false,true),
  private:()=>newTab(true),mute:()=>toggleMute(t),boosts:()=>{if(!T()?.native)return toast("Open a website first");drawMenu();$("#m-boost")?.click()},destruct:()=>{if(!t)return;actions("Self-destruct this tab",HX.DESTRUCT.map(([l,m])=>[l,()=>{t.destruct=m?Date.now()+m*60000:0;toast(m?"Closes in "+l:"Off")}]))}};
  (A[id]||(()=>{}))()}
// No screenshots or recent-apps picture of Murmur, Echo and the Vault; no recent-apps picture of private and Tor pages.
let vaultUp=false,curtainWas="";function curtain(){let on=vaultUp;try{on=on||(JSON.parse(localStorage.getItem("hush.msg.prefs")||"{}").curtain!==false&&(sheet==="msgs"||sheet==="echos"))}catch(e){}
  const hide=torOn||tabs.some(t=>t.priv&&(t.id===cur||sheet==="switcher")),k=on+"|"+hide;if(k===curtainWas)return;curtainWas=k;native("secure",{on,hide}).catch(()=>{curtainWas=""})}
let dock=null;
function show(id){if(dock&&id!==dock){$("#"+dock).classList.remove("dock");dock=null;setTimeout(insets,30)}sheet=id;curtain();["switcher","menu","settings","downloads","site","history","cmd","reading","focus","about","xs","msgs","echos","privacy"].forEach(s=>$("#"+s).classList.toggle("on",s===id));
  if(id!=="cmd"&&document.activeElement?.id==="cmdq")document.activeElement.blur();syncNative()}
const head=title=>`<div class="grab"></div><h2>${title}<button class="btn sm" data-done>Done</button></h2>`;
const wire=el=>{HX.a11y(el);el.querySelectorAll("[data-done]").forEach(b=>b.onclick=()=>show(null));const h=el.querySelector("h2");if(h)sheetGestures(h)};
const item=(label,sub,right="")=>`<div class="item"><div>${label}${sub?`<small>${sub}</small>`:""}</div>${right}</div>`;
const seg=(k,opts)=>`<div class="seg">${opts.map(([v,l])=>`<button data-k="${k}" data-v="${v}" class="${pref(k)===v?"on":""}">${l}</button>`).join("")}</div>`;

function openSwitcher(){drawSwitcher();show("switcher")}
function drawSwitcher(dir){const el=$("#switcher"),list=inWs();
  el.innerHTML=head("Tabs")+`<div class="chips">${wsList().map(w=>`<button data-ws="${esc(w)}" class="${w===curWs()?"on":""}">${esc(w)} · ${tabs.filter(t=>t.ws===w).length}</button>`).join("")}<button data-ws-new>＋ Workspace</button></div>
    ${tabs.length>=4?`<input class="txt" id="sw-q" placeholder="Search all tabs" autocomplete="off" autocapitalize="off" spellcheck="false" style="margin:0"><div id="sw-other"></div>`:""}
    <div class="row"><button class="btn acc" id="sw-new">＋ New tab</button><button class="btn" id="sw-priv">◌ Private tab</button></div>
    <div class="cards" id="cards">${list.map(t=>`<div class="card ${t.id===cur?"cur":""} ${t.priv?"priv":""}" data-id="${t.id}">${t.priv?`<span class="tag">private</span>`:""}${t.destruct?`<span class="tag" style="left:auto;right:44px">${HX.destructLabel(t)}</span>`:""}<button class="x" data-x="${t.id}" aria-label="Close tab">✕</button>${t.audio||t.muted?`<button class="snd" data-snd="${t.id}" aria-label="${t.muted?"Unmute":"Mute"} tab">${t.muted?MUT:SPK}</button>`:""}
      <div class="shot" ${t.thumb?`style="background-image:url('${esc(t.thumb)}')"`:""}>${t.thumb?"":(t.url?esc((bare(t.url)||"?")[0].toUpperCase()):"hush.")}</div>
      <div class="meta"><b>${esc(t.title||bare(t.url)||"New tab")}</b><small>${t.url?esc(bare(t.url)):"Start page"}</small></div></div>`).join("")}</div>
    <p class="hint" style="text-align:center">Swipe a card sideways to close it · hold a card for more · hold a workspace for its own sign-ins</p>`;
  wire(el);$("#sw-new").onclick=()=>newTab();$("#sw-priv").onclick=()=>newTab(true);
  const sq=$("#sw-q");if(sq){const hit=(t,s)=>!s||((t.title||"")+" "+(t.url||"")).toLowerCase().includes(s);
    sq.oninput=()=>{const s=sq.value.trim().toLowerCase();el.querySelectorAll(".card").forEach(c=>{const t=tabs.find(x=>x.id===+c.dataset.id);c.style.display=t&&hit(t,s)?"":"none"});
      const more=s?tabs.filter(t=>t.ws!==curWs()&&hit(t,s)):[];
      $("#sw-other").innerHTML=more.length?`<p class="hint" style="margin:6px 2px 2px">In other workspaces</p>`+more.map(t=>`<button class="item" data-go="${t.id}"><div>${esc(t.title||bare(t.url)||"New tab")}<small>${esc(t.ws)} · ${esc(bare(t.url))}</small></div></button>`).join(""):"";
      $("#sw-other").querySelectorAll("[data-go]").forEach(b=>b.onclick=()=>select(+b.dataset.go))};
    sq.onkeydown=e=>{if(e.key==="Enter"){const c=[...el.querySelectorAll(".card")].find(x=>x.style.display!=="none");if(c)select(+c.dataset.id);else{const o=$("#sw-other [data-go]");if(o)o.click()}}}}
  el.querySelectorAll("[data-ws]").forEach(b=>gesture(b,{tap:()=>switchWs(b.dataset.ws),long:()=>{const w=b.dataset.ws;actions(w,[[sepWs(w)?"Own sign-ins: on — turn off":"Give this workspace its own sign-ins",async()=>{const l=(pref("ws_sep")||"").split("|").filter(Boolean);await setPref("ws_sep",(l.includes(w)?l.filter(x=>x!==w):[...l,w]).join("|"));toast(sepWs(w)?"New tabs in "+w+" keep their own logins":"New tabs in "+w+" share logins")}]])}}));
  el.querySelector("[data-ws-new]").onclick=()=>{const n=prompt("New workspace name");if(n&&n.trim()){const name=n.trim().replace(/\|/g,"").slice(0,24);
    if(!wsList().includes(name))setPref("workspaces",[...wsList(),name].join("|")).then(()=>switchWs(name))}};
  el.querySelectorAll(".card").forEach(c=>{const id=+c.dataset.id;
    gesture(c,{tap:()=>select(id),
      drag:(dx,dy)=>{if(Math.abs(dx)>Math.abs(dy)){c.style.transform=`translateX(${dx}px)`;c.style.opacity=String(1-Math.min(.8,Math.abs(dx)/220))}},
      dragEnd:dx=>{if(Math.abs(dx)>90){c.style.transform=`translateX(${dx>0?400:-400}px)`;c.style.opacity="0";vibe();setTimeout(()=>closeTab(id),160)}else{c.style.transform="";c.style.opacity=""}},
      left:()=>{c.style.transform="translateX(-400px)";c.style.opacity="0";vibe();setTimeout(()=>closeTab(id),160)},
      right:()=>{c.style.transform="translateX(400px)";c.style.opacity="0";vibe();setTimeout(()=>closeTab(id),160)},
      long:()=>liftCard(c,id,()=>{const t=tabs.find(x=>x.id===id);actions(t.title||bare(t.url)||"New tab",[
        ...(id!==cur&&t.native&&T()?.native?[[splitSet.has(id)?"⬒ Take out of split screen":"⬒ Add to split screen (up to 4)",()=>splitToggle(id)]]:[]),
        ...(t.destruct?[["Cancel self-destruct",()=>{t.destruct=0;drawSwitcher()}]]:HX.DESTRUCT.filter(d=>d[1]).map(([l,m])=>["Self-destruct in "+l,()=>{t.destruct=Date.now()+m*60000;toast("Closes in "+l);drawSwitcher()}])),
        ...wsList().filter(w=>w!==t.ws).map(w=>["Move to "+w,()=>{t.ws=w;saveSession();drawSwitcher()}]),
        ...(t.native?[[t.muted?"Unmute tab":"Mute tab",()=>toggleMute(t)]]:[]),
        ...(id!==cur?[["Sleep tab now (frees memory)",()=>{native("discardBackground",{minutes:0,id:String(id)}).then(()=>toast("Tab asleep — it reloads when you open it")).catch(()=>{})}]]:[]),
        [t.awake?"Allow this tab to sleep":"Keep this tab awake",()=>{t.awake=!t.awake;saveSession();toast(t.awake?"This tab won’t be put to sleep":"This tab can sleep again")}],["Copy link",()=>copy(t.url)],["Close tab",()=>closeTab(id)],["Close other tabs",()=>inWs().filter(x=>x.id!==id).forEach(x=>closeTab(x.id))]])})})});
  el.querySelectorAll("[data-x]").forEach(b=>{const shut=e=>{e.stopPropagation();e.preventDefault();const c=b.closest(".card");if(c){c.style.transition="transform .16s,opacity .16s";c.style.transform="scale(.9)";c.style.opacity="0"}vibe();setTimeout(()=>closeTab(+b.dataset.x),140)};
    b.ontouchstart=e=>e.stopPropagation();b.ontouchend=shut;b.onclick=shut});
  el.querySelectorAll("[data-snd]").forEach(b=>{b.onclick=e=>{e.stopPropagation();toggleMute(tabs.find(x=>x.id===+b.dataset.snd))};b.ontouchstart=e=>e.stopPropagation();b.ontouchend=e=>{e.stopPropagation();e.preventDefault();toggleMute(tabs.find(x=>x.id===+b.dataset.snd))}});
  // Swipe the empty area / header sideways to change workspace.
  const ws=wsList(),i=ws.indexOf(curWs());
  gesture(el.querySelector(".chips"),{left:()=>i<ws.length-1&&switchWs(ws[i+1]),right:()=>i>0&&switchWs(ws[i-1])});
}
function drawMenu(){const el=$("#menu"),t=T(),live=!!(t&&t.native),no={dis:!live},sh=id=>()=>show(id),page=(a,arg)=>()=>{show(null);inv("page_action",{action:a,arg}).catch(e=>toast(String(e)))};
  const marked=live&&state.bookmarks.some(b=>b.url===t.url&&b.folder!=="reading"),shut=f=>()=>{show(null);f()};
  el.innerHTML=head("Menu")+'<div id="mbox"></div>';
  const boost=()=>{const h=hostOf(t.url).replace(/^www\./,"");$("#xs").innerHTML=head("Boosts · "+esc(h))+'<div id="bx" style="padding:0 4px 20px"></div>';wire($("#xs"));HX.boost($("#bx"),h,()=>inv("nav",{action:"reload"}).catch(()=>{}));show("xs")};
  const listen=a=>()=>native("listen",{action:a});
  HX.menu($("#mbox"),[
    ["",[["set","Settings","",()=>{drawSettings();show("settings")},{id:"m-set"}],["cmd","Commands","Find anything",openCmd,{id:"m-cmd"}]]],
    listenSt?["Reading aloud",[["back","Previous","",listen("prev")],["listen",listenSt==="paused"?"Resume":"Pause","",listen(listenSt==="paused"?"resume":"pause")],["fwd","Next","",listen("next")],["boost","Speed "+lRate+"×","",()=>{const R=[1,1.25,1.5,1.75,2,0.75];lRate=R[(R.indexOf(lRate)+1)%R.length];native("listen",{action:"rate",rate:lRate});drawMenu()}]]]:null,
    live&&["This page",[
      live?["fwd","Forward","",shut(()=>inv("nav",{action:"fwd"})),{dis:!t.canFwd,id:"m-fwd"}]:null,
      ["star",marked?"Bookmarked":"Bookmark","",async()=>{try{if(marked)await inv("bookmark_remove",{url:t.url,reading:false});else await inv("bookmark_add",{title:t.title||bare(t.url),url:t.url});await loadState();show(null);toast(marked?"Bookmark removed":"Bookmarked")}catch(e){toast("Couldn’t save")}},{dis:!live,on:marked,id:"m-bm"}],
      ["later","Read later","",async()=>{await inv("bookmark_add",{title:t.title||bare(t.url),url:t.url,folder:"reading"});await loadState();show(null);toast("Added to reading list")},no],
      ["find","Find","",shut(()=>findMode(true)),no],["reader","Reader","",page("reader"),no],
      ["listen",listenSt?"Stop reading":"Read aloud","",()=>{if(listenSt){native("listen",{action:"stop"});listenSt=""}else{native("listen",{action:"start",rate:lRate});listenSt="playing"}show(null);if(listenSt)toast("Reading aloud — controls in the menu")},no],
      ["ai","Summarize","",()=>openAssistant("sum"),no],
      ["shot","Screenshot","",shut(()=>setTimeout(()=>native("screenshot").catch(e=>toast(String(e))),250)),no],
      ["page","Whole page","Long screenshot",shut(()=>{toast("Capturing the whole page…");setTimeout(()=>native("screenshot",{full:true}).catch(e=>toast(String(e))),250)}),no],
      ["pdf","Save as PDF","",shut(()=>native("printPage")),no],["pip","Pop-out video","",shut(()=>native("pip")),no],["boost","Boosts","Restyle this site",boost,{dis:!live,id:"m-boost"}],["qr","QR code","",()=>qrSheet(t.url),no],
      ["dev","Send to computer","",()=>{show(null);if(t.priv)return toast("Open a normal (non-private) page first");HX.syncSendTab(t.url,t.title)},no]]],
    ["Private",[["tor",torOn?"Tor mode is on":"Tor mode",torOn?"Tap to turn off":"Hide your address",()=>setTor(!torOn),{on:torOn,id:"m-tor"}],torOn?["id","New identity","Fresh Tor circuit",async()=>{try{await inv("tor_new_identity");inv("nav",{action:"reload"});show(null);toast("New identity — fresh Tor circuits")}catch(e){toast(String(e))}}]:null,
      ["priv","Private tab","Leaves nothing",()=>newTab(true),{id:"m-new"}],live&&["check","Privacy check","Grade this site",()=>openPolicy()],["shield","Privacy report","Blocked this week",()=>{drawPrivacy();show("privacy")}],["focus","Focus mode",focusLeft()>0?Math.ceil(focusLeft()/60)+" min left":"Pause distractions",()=>{drawFocus();show("focus")}],["block","Panic","Close & lock",()=>panic()],["guide","What is Tor?","",()=>torInfo()]]],
    ["Your stuff",[["vault","Vault","Passwords",()=>openVault()],["dl","Downloads","",()=>{drawDownloads();show("downloads")},{n:HX.dl.active()}],["hist","History",pref("history")==="on"?"":"Off",()=>{drawHistory();show("history")}],["later","Reading list",state.bookmarks.filter(b=>b.folder==="reading").length+" saved",()=>{drawReading();show("reading")}],
      ["brain","Memory","Search what you’ve read",()=>openMemory()],["dev","On my computer","Tabs open there",()=>openDevices()],
      ["arch","Archived tabs",+pref("archive")?"":"Off",()=>{$("#xs").innerHTML=head("Archived tabs")+'<div id="arx" style="padding:0 4px 20px"></div>';wire($("#xs"));HX.archivePanel($("#arx"),u=>{newTab(false,true);go(u)});show("xs")}],["watch","Change watch","Price & text alerts",()=>openWatch()]]],
    ["Hush",[["msg","Murmur","Messages & calls",()=>openMsgs(),{n:HM.unread(),id:"m-msg"}],["echo","Echo","Friends’ posts",openEcho,{n:EC.unread(),id:"m-echo"}],["ai",HX.aiName(),"Your assistant",()=>openAssistant()],["game","Game day","Scores & picks",()=>openGameDay()]]],
    ["Layout",[["split","Split screen",splitSet.size?(splitSet.size+1)+" tabs open":"Up to 4 tabs",()=>splitMenu(),{id:"m-split"}],["dock","Side panel","Chat under the page",()=>dockPick()],["hand","One-handed","Slide everything down",shut(()=>setTimeout(()=>setReach(true),120))]]],
    ["Help",[["guide","Guide","Every feature",()=>openGuide()],["report","Report a problem","",()=>openReport()],["about","About & updates","",()=>{drawAbout();show("about")}]]]]);
  wire(el)}

const siteKey=h=>{const p=h.split(".");return p.length>2?p.slice(-2).join("."):h};
const listHas=(k,h)=>(pref(k)||"").split(",").filter(Boolean).some(x=>h.replace(/^www\./,"")===x||h.endsWith("."+x));
async function toggleList(k,site){const l=(pref(k)||"").split(",").filter(Boolean);await setPref(k,(l.includes(site)?l.filter(x=>x!==site):[...l,site]).join(","))}
const fpOff=h=>pref("fp_off").split(",").filter(Boolean).some(x=>h===x||h.endsWith("."+x));
function siteDark(h){const v=state.site_dark?.[h];return v===true?"on":v===false?"off":"auto"}
function applyDarkNow(){const t=T();if(!t?.native)return;const sd=siteDark(hostOf(t.url)),on=sd==="auto"?pref("force_dark")==="true":sd==="on";
  inv("page_action",{action:on?"dark-on":"dark-off"}).catch(()=>{})}
function drawSite(){const el=$("#site"),t=T(),h=hostOf(t.url),off=allow.has(h),sd=siteDark(h);
  el.innerHTML=head(esc(bare(t.url)))+`
   ${item("Shield",off?"Off — ads and trackers allowed here":"On — ads, trackers & cookie banners blocked",`<button class="sw ${off?"":"on"}" id="st-shield"></button>`)}
   ${item("Dark mode here","Auto follows Settings",`<div class="seg">${[["auto","Auto"],["on","On"],["off","Off"]].map(([v,l])=>`<button data-d="${v}" class="${sd===v?"on":""}">${l}</button>`).join("")}</div>`)}
   ${t.priv?item("Private tab","Separate cookies & storage · nothing saved"):""}
   ${item("Always use Tor here",listHas("tor_sites",h)?"On — Tor mode turns on when you open this site":"Hide your IP from this site every time",`<button class="sw ${listHas("tor_sites",h)?"on":""}" id="st-tor"></button>`)}
   ${pref("sec_level")?item("JavaScript here",listHas("js_allow",h)?"Allowed — you trust this site":"Blocked by your security level",`<button class="sw ${listHas("js_allow",h)?"on":""}" id="st-js"></button>`):""}
   <div class="item" style="flex-direction:column;align-items:stretch;gap:8px"><div style="width:100%">Your note on this page<small>Only you see it — it’s here whenever you come back</small></div><textarea class="txt" id="st-note" rows="2" style="width:100%">${esc(HX.tabNote.get(t.url))}</textarea></div>
   ${item("Connection",torOn?"Through Tor — the site can’t see your IP":/^https:/.test(t.url)?"Encrypted (HTTPS)":"Not encrypted")}
   ${pref("fp")!=="off"?item("Fingerprint protection",fpOff(h)?"Off on this site":"On — randomized device details",`<button class="sw ${fpOff(h)?"":"on"}" id="st-fp"></button>`):""}
   <div id="st-perms"></div>
   <div class="row"><button class="btn" id="st-read">Reader view</button><button class="btn" id="st-find">Find</button><button class="btn" id="st-copy">Copy link</button></div>
   <h3>Open on another device</h3><div class="qr">${(()=>{try{return hushQR.svg(t.url)}catch(e){return""}})()}</div>
   <p class="hint" style="text-align:center;margin-top:4px">Tip: hold the shield to switch it on/off instantly</p>`;
  wire(el);
  $("#st-shield").onclick=async()=>{await quickShield();drawSite()};
  $("#st-note").oninput=e=>HX.tabNote.set(t.url,e.target.value);
  $("#st-tor").onclick=async()=>{await toggleList("tor_sites",siteKey(h));drawSite();if(listHas("tor_sites",h)&&!torOn){setTor(true);toast("Tor mode on for this site")}};
  if($("#st-js"))$("#st-js").onclick=async()=>{await toggleList("js_allow",siteKey(h));inv("nav",{action:"reload"}).catch(()=>{});drawSite()};
  if($("#st-fp"))$("#st-fp").onclick=async()=>{const site=siteKey(h),list=pref("fp_off").split(",").filter(Boolean);
    await setPref("fp_off",(fpOff(h)?list.filter(x=>x!==site):[...list,site]).join(","));toast("Open the page in a new tab to apply");drawSite()};
  native("sitePerms",{host:h}).then(p=>{const k=Object.keys(p||{});if(!k.length)return;$("#st-perms").innerHTML=item("Permissions",k.map(x=>x+": "+(p[x]?"allowed":"blocked")).join(" · "),'<button class="btn sm" id="st-preset">Reset</button>');
    $("#st-preset").onclick=async()=>{await native("resetSitePerms",{host:h});drawSite();toast("Permissions reset")}}).catch(()=>{});
  el.querySelectorAll("[data-d]").forEach(b=>b.onclick=async()=>{const v=b.dataset.d;await inv("site_dark",{host:h,value:v==="auto"?null:v==="on"});
    if(v==="auto")delete state.site_dark[h];else state.site_dark[h]=v==="on";applyDarkNow();drawSite()});
  $("#st-read").onclick=()=>{show(null);inv("page_action",{action:"reader"})};$("#st-find").onclick=()=>{show(null);findMode(true)};$("#st-copy").onclick=()=>copy(t.url)}

// Report a problem: an encrypted Murmur message to the developer (needs your free Hush ID; set up in 10 seconds).
function openReport(){const x=$("#xs");x.innerHTML="";x.style.padding="0";const d=document.createElement("div");d.style.cssText="flex:1;min-height:0;overflow:auto;padding-top:env(safe-area-inset-top,0px)";x.append(d);
  const obs=new MutationObserver(()=>{if(!x.classList.contains("on")){x.style.padding="";obs.disconnect()}});obs.observe(x,{attributes:true,attributeFilter:["class"]});
  HX.reportForm(d,{close:()=>show(null),site:()=>{const t=T();return t&&/^https?:/.test(t.url)&&!t.priv?hostOf(t.url):null},
    info:()=>withMedia({"Hush":"build "+(window.__hushBuild||"?")+" (Android)",Device:navigator.userAgent.replace(/^.*?\(|\).*$/g,"").slice(0,80),Screen:innerWidth+"×"+innerHeight+" @"+devicePixelRatio+"x",Tor:torOn?"on":"off","Split screen":splitSet.size?(splitSet.size+1)+" tabs, "+(pref("split_mode")||"grid"):"off",Tabs:tabs.length,"Background play":pref("bg_play")!=="false"?"on":"off"}),
    send:async t=>{const dev=HM.api.parseId(HX.devId());if(!dev){toast("Reporting isn’t set up in this build yet");return false}
      if(!(await HM.api.ready())){toast("First, make your free Hush ID — it takes 10 seconds");openMsgs();return "setup"}return HM.api.sendTo(dev,t)}});show("xs")}
function openAssistant(run){HUSH_WELCOME.used("ai");const x=$("#xs");x.innerHTML="";x.style.padding="0";const d=document.createElement("div");d.style.cssText="flex:1;min-height:0;display:flex;flex-direction:column;padding-top:env(safe-area-inset-top,0px)";x.append(d);
  const restore=()=>{x.style.padding=""};const obs=new MutationObserver(()=>{if(!x.classList.contains("on")){restore();obs.disconnect()}});obs.observe(x,{attributes:true,attributeFilter:["class"]});
  HX.assistant(d,{pageText:()=>native("pageText").then(r=>r&&r.text||""),pageInfo:()=>{const t=T();return t&&/^https?:/.test(t.url)&&!t.priv?{host:hostOf(t.url).replace(/^www\./,"")}:null},close:()=>show(null),run});show("xs")}
async function openPdf(d){const x=$("#xs");x.innerHTML="";x.style.padding="0";const box=document.createElement("div");box.style.cssText="flex:1;min-height:0;position:relative;padding-top:env(safe-area-inset-top,0px)";x.append(box);
  const obs=new MutationObserver(()=>{if(!x.classList.contains("on")){x.style.padding="";obs.disconnect();v&&v.close&&v.close()}});obs.observe(x,{attributes:true,attributeFilter:["class"]});let v=null;
  const inner=document.createElement("div");inner.style.cssText="position:absolute;inset:env(safe-area-inset-top,0px) 0 0 0";box.append(inner);show("xs");toast("Opening PDF…");
  try{const buf=await inv("pdf_fetch",{url:d.url,ua:d.ua||"",cookie:d.cookie||""});
    v=await HXPDF.open(inner,{data:buf,name:d.name||"Document.pdf",close:()=>show(null),toast,save:()=>native("downloadUrl",{url:d.url,ua:d.ua||""}).then(()=>toast("Saving to Downloads")).catch(e=>toast(String(e&&e.message||e))),
      summarize:t=>{window.__pdfText=t;show(null);openAssistant("sumdoc")}})}
  catch(e){show(null);toast("Couldn’t open it here — saving instead");native("downloadUrl",{url:d.url,ua:d.ua||""}).catch(()=>{})}}
function openPolicy(){const t=T();if(!t||!/^https?:/.test(t.url))return toast("Open a website first");const x=$("#xs");x.innerHTML="";x.style.padding="0";const d=document.createElement("div");d.style.cssText="flex:1;min-height:0;overflow:auto;padding:calc(env(safe-area-inset-top,0px) + 14px) 14px 28px";x.append(d);
  const obs=new MutationObserver(()=>{if(!x.classList.contains("on")){x.style.padding="";obs.disconnect()}});obs.observe(x,{attributes:true,attributeFilter:["class"]});
  HXPA.open(d,{host:hostOf(t.url).replace(/^www\./,""),close:()=>show(null),open:u=>{show(null);newTab();go(u)},ask:HX.ai.on()&&HX.ai.status()==="ready"?(pr,on)=>HX.ai.ask(pr,on,260):null,
    getPolicy:async()=>{const q=JSON.parse(await inv("page_query",{q:"policy"})||"{}");if(q.self)return{url:q.url,text:await inv("page_query",{q:"text"})};if(!q.url)return null;
      if(torOn)return{err:"Privacy checks read the policy straight from the site, so they are off in Tor mode. Open the policy page here and run the check on it."};return{url:q.url,text:await inv("fetch_text",{url:q.url})}}});show("xs")}
function openGameDay(){const x=$("#xs");x.innerHTML="";x.style.padding="0";const d=document.createElement("div");d.style.cssText="flex:1;min-height:0;overflow:auto;padding:calc(env(safe-area-inset-top,0px) + 14px) 14px 28px";x.append(d);let h=null;
  const obs=new MutationObserver(()=>{if(!x.classList.contains("on")){x.style.padding="";obs.disconnect();h&&h.stop()}});obs.observe(x,{attributes:true,attributeFilter:["class"]});
  h=HXGD.open(d,{inv,pref,setPref,toast,open:u=>{show(null);newTab();go(u)},close:()=>show(null)});show("xs")}
const brainA=()=>({on:()=>pref("brain")==="on",blocked:()=>String(pref("brain_skip")||"").split(",").map(s=>s.trim().toLowerCase()).filter(Boolean),current:()=>{const t=T();return t?{url:t.url,priv:t.priv,tor:!!torOn}:null},
  read:async()=>{const f=JSON.parse(await inv("page_query",{q:"forms"})||"{}");const x=await inv("page_query",{q:"text"});const i=x.indexOf("\n\n");return{hasPassword:!!f.has,title:i>0?x.slice(0,i):"",text:i>0?x.slice(i+2):x}}});
function openDevices(){const x=$("#xs");x.innerHTML="";x.style.padding="0";const d=document.createElement("div");d.style.cssText="flex:1;min-height:0;overflow:auto;padding:calc(env(safe-area-inset-top,0px) + 14px) 14px 28px";x.append(d);
  const o=HX.otherDevices(),e=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  d.innerHTML=head("On my "+(o?o.name:"computer"))+(o?`<p style="color:var(--mute);margin:0 0 12px">Updated ${new Date(o.at).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})}</p>`+o.tabs.map(t=>`<div data-u="${e(t.u)}" style="padding:12px 2px;border-bottom:1px solid var(--line)"><b style="display:block;font-weight:600">${e(t.n||hostOf(t.u))}</b><small style="color:var(--mute)">${e(hostOf(t.u))}</small></div>`).join(""):`<p style="color:var(--mute)">Nothing yet. Link your computer in Murmur (Your Hush ID → Link another device) and its open tabs show up here.</p>`);
  d.querySelectorAll("[data-u]").forEach(n=>n.onclick=()=>{show(null);newTab(false,true);go(n.dataset.u)});wire(d);const ob=new MutationObserver(()=>{if(!x.classList.contains("on")){x.style.padding="";ob.disconnect()}});ob.observe(x,{attributes:true,attributeFilter:["class"]});show("xs")}
function openMemory(){const x=$("#xs");x.innerHTML="";x.style.padding="0";const d=document.createElement("div");d.style.cssText="flex:1;min-height:0;overflow:auto;padding:calc(env(safe-area-inset-top,0px) + 14px) 14px 28px";x.append(d);
  const obs=new MutationObserver(()=>{if(!x.classList.contains("on")){x.style.padding="";obs.disconnect()}});obs.observe(x,{attributes:true,attributeFilter:["class"]});
  HXBR.open(d,{pref,setPref,toast,open:u=>{show(null);newTab();go(u)},close:()=>show(null),aiName:HX.aiName(),ask:HX.ai.on()&&HX.ai.status()==="ready"?(pr,on)=>HX.ai.ask(pr,on,300):null});show("xs")}
function openVault(imp){const x=$("#xs");x.innerHTML="";x.style.padding="0";const d=document.createElement("div");d.style.cssText="flex:1;min-height:0;overflow:auto;padding:calc(env(safe-area-inset-top,0px) + 14px) 14px 28px";x.append(d);
  vaultUp=true;curtain();const obs=new MutationObserver(()=>{if(!x.classList.contains("on")){x.style.padding="";obs.disconnect();vaultUp=false;curtain()}});obs.observe(x,{attributes:true,attributeFilter:["class"]});
  const t=T(),h=t&&/^https?:/.test(t.url)&&!t.priv?hostOf(t.url).replace(/^www\./,""):"";
  HXVUI.open(d,{host:h,readForm:h?()=>inv("page_query",{q:"forms"}):null,fill:(it,h)=>inv("page_action",{action:"fill",arg:JSON.stringify({u:it.user,p:it.pass,h})}),copy:s=>inv('copy_secret',{text:s}).catch(()=>navigator.clipboard.writeText(s).catch(()=>{})),toast,
    range:p=>inv("pwned_range",{prefix:p}),openUrl:u=>{show(null);newTab();go(u)},close:()=>show(null),bookmarks:async items=>{const n=await inv("import_bookmarks",{items});await loadState();return n},
    bio:{on:()=>pref("vault_bio")==="on",enable:async pw=>{await native("bioSave",{value:pw});await setPref("vault_bio","on")},disable:async()=>{await setPref("vault_bio","off");await native("bioDel").catch(()=>{})},
      unlock:()=>native("bioLoad")}});
  show("xs");if(imp)setTimeout(()=>d.querySelector("[data-v=import]")?.click(),500)}
function openCmd(){vibe();const el=$("#cmd");
  const ACT=[["New tab",()=>newTab()],["New private tab",()=>newTab(true)],["Find in page",()=>{show(null);findMode(true)}],["Reader view",()=>{show(null);inv("page_action",{action:"reader"})}],
    ["Dark mode for websites: "+(pref("force_dark")==="true"?"on → off":"off → on"),async()=>{await setPref("force_dark",pref("force_dark")==="true"?"false":"true");applyDarkNow();show(null)}],
    ["Address bar to "+(pref("bar_pos")==="top"?"bottom":"top"),()=>{setPref("bar_pos",pref("bar_pos")==="top"?"bottom":"top");show(null)}],
    ["Site settings & QR",()=>{if(T()?.native){drawSite();show("site")}}],["All tabs",openSwitcher],["History",()=>{drawHistory();show("history")}],
    ["Privacy check: what does this site do with my data?",()=>openPolicy()],["Vault: passwords & logins",()=>openVault()],["Import from another browser",()=>openVault(true)],["Tabs on my computer",()=>openDevices()],["Downloads",()=>{drawDownloads();show("downloads")}],["Settings",()=>{drawSettings();show("settings")}],
    ["Audio only (hide video)",()=>{const t=T();if(!t||!t.native)return toast("Open a page with a video first");show(null);inv("page_action",{action:"audio-only"}).catch(()=>{});toast("Audio only toggled — tap the screen to bring the video back")}],["Send page to my computer",()=>{const t=T();if(!t||!t.native||t.priv)return toast("Open a normal (non-private) page first");show(null);HX.syncSendTab(t.url,t.title)}],["Reading list",()=>{drawReading();show("reading")}],["Focus mode",()=>{drawFocus();show("focus")}],["Voice search",()=>{show(null);voice()}],
    ["Save page as PDF",()=>{show(null);native("printPage")}],["Pop-out video (picture-in-picture)",()=>{show(null);native("pip")}],["About & updates",()=>{drawAbout();show("about")}],["Close tab",()=>{show(null);closeTab(cur)}],[HX.aiName()+" — AI assistant on this phone",()=>openAssistant()],["⬒ Split screen…",()=>splitMenu()],["Hush guide",()=>openGuide()],["Report a problem",()=>openReport()],["Sleep timer for this video",()=>{show(null);actions("Pause the video in…",[[15,"15 min"],[30,"30 min"],[60,"1 hour"],[0,"Off"]].map(([n,l])=>[l,()=>{clearTimeout(window.__sleepT);if(!n)return toast("Sleep timer off");window.__sleepT=setTimeout(()=>{inv("page_action",{action:"media-pause"}).catch(()=>{});toast("Paused")},n*60000);toast("Pausing in "+l)}]))}],["Send this page to a friend",()=>{const t=T();if(!t||!/^https?:/.test(t.url))return toast("Open a page first");const l=(()=>{try{return HM.api.chatList()}catch(e){return[]}})();if(!l.length){openMsgs();return toast("Add a friend in Murmur first")}actions("Send to…",l.slice(0,20).map(c=>[c.name,()=>{HM.api.sendTo(c.key,t.url);toast("Sent privately through Tor")}]))}],["Panic: close private tabs, lock Murmur",()=>panic()],
    ...wsList().filter(w=>w!==curWs()).map(w=>["Workspace: "+w,()=>{show(null);switchWs(w)}])];
  el.innerHTML=head("Commands")+`<input class="txt" id="cmdq" placeholder="Type a command, tab or site" autocapitalize="off" spellcheck="false"><div class="sug" id="cmdr" style="padding:0"></div>`;
  wire(el);show("cmd");const q=$("#cmdq");setTimeout(()=>q.focus(),60);
  let items=[];const paint=async()=>{const s=q.value.trim().toLowerCase(),m=x=>!s||x.toLowerCase().includes(s);
    items=ACT.filter(a=>m(a[0])).map(a=>({title:a[0],icon:"›",run:a[1]}));
    if(s)try{HM.api.chatList().filter(c=>m(c.name)).slice(0,5).forEach(c=>items.push({title:c.name,note:"Murmur chat",icon:"",run:()=>openMsgs(c.key)}))}catch(e){}
    tabs.filter(t=>t.url&&m(t.url+" "+t.title)).forEach(t=>items.push({title:t.title||bare(t.url),note:t.ws!==curWs()?t.ws:"Tab",icon:"⇥",run:()=>select(t.id)}));
    if(s){try{(await inv("suggest",{q:s})).forEach(x=>items.push({title:x.title||bare(x.url),note:x.kind==="bookmark"?"Bookmark":"History",icon:x.kind==="bookmark"?"★":"↺",run:()=>{show(null);go(x.url)}}))}catch(e){}
      items.push({title:"Search for “"+q.value.trim()+"”",icon:"⌕",run:()=>{show(null);go(q.value)}})}
    if(q.value.trim().toLowerCase()!==s)return;
    $("#cmdr").innerHTML=items.slice(0,14).map((x,i)=>`<button data-i="${i}"><i>${esc(x.icon)}</i><span>${esc(x.title)}</span><small>${esc(x.note||"")}</small></button>`).join("");
    $("#cmdr").querySelectorAll("[data-i]").forEach(b=>b.onclick=()=>items[b.dataset.i].run())};
  q.oninput=paint;q.onkeydown=e=>{if(e.key==="Enter"&&items[0])items[0].run()};paint()}

async function drawHistory(){const el=$("#history"),on=pref("history")==="on",list=on?await inv("history_list",{limit:300}).catch(()=>[]):[];
  el.innerHTML=head("History")+item("Remember history","Off by default · only on this phone · private tabs never",`<button class="sw ${on?"on":""}" id="h-on"></button>`)+
   (on?`<input class="txt" id="h-q" placeholder="Search history"><div id="h-list"></div><button class="btn" id="h-clear" style="flex:none">Clear all history</button>`:"");
  wire(el);$("#h-on").onclick=async()=>{await setPref("history",on?"off":"on");drawHistory()};
  if(!on)return;const paint=s=>{let day="";$("#h-list").innerHTML=list.filter(h=>!s||(h.url+h.title).toLowerCase().includes(s)).slice(0,200).map(h=>{
      const d=new Date(h.t*1000).toLocaleDateString(undefined,{weekday:"long",month:"short",day:"numeric"});return(d!==day?`<h3>${esc(day=d)}</h3>`:"")+
      `<button class="item" data-u="${esc(h.url)}" style="margin-bottom:6px"><div>${esc(h.title||bare(h.url))}<small>${esc(bare(h.url))}</small></div></button>`}).join("")||`<div class="empty">Nothing yet.</div>`;
    $("#h-list").querySelectorAll("[data-u]").forEach(b=>b.onclick=()=>{show(null);go(b.dataset.u)})};
  paint("");$("#h-q").oninput=e=>paint(e.target.value.toLowerCase());
  $("#h-clear").onclick=async()=>{if(confirm("Clear all history?")){await inv("history_clear");drawHistory()}}}
function drawDownloads(){const el=$("#downloads");
  el.innerHTML=head("Downloads")+'<div id="dlbox" style="padding:4px 6px 24px"></div>';
  HX.dl.list($("#dlbox"),{title:false,footer:"Open Android’s Downloads app",onFooter:()=>native("downloadsApp").catch(()=>{})});wire(el)}
function drawSettings(){const el=$("#settings"),s=state.settings,sw=(k,on)=>`<button class="sw ${on?"on":""}" data-sw="${k}"></button>`;
  el.innerHTML=head("Settings")+`<input class="txt" id="s-q" placeholder="Search settings" style="margin:0 0 6px"><h3>Layout</h3>
   ${item("Address bar","Swipe it ← → to switch tabs",seg("bar_pos",[["top","Top"],["bottom","Bottom"]]))}
   ${item("Keep messages arriving","Lets Hush run in the background so Murmur messages and score alerts aren’t delayed",`<button class="btn" id="s-batt">Check</button>`)}
   ${item("Open PDFs in Hush","A built-in viewer with search, dark pages and summaries",seg("pdf_viewer",[["true","On"],["false","Off"]]))}
   ${item("Theme","True black saves battery",seg("theme",[["system","Auto"],["light","Light"],["dark","Dark"],["black","Black"]]))}
   <div class="item" style="flex-direction:column;align-items:stretch;gap:8px"><div style="width:100%">Browser color</div><div class="swatches">${Object.entries(COLORS).map(([k,v])=>
     `<button data-color="${k}" class="${pref("color")===k?"on":""}" aria-label="${k}" style="background:${v?`hsl(${v[0]} ${v[1]}% 55%)`:"#555"}"></button>`).join("")}
     <label class="btn sm" style="position:relative;overflow:hidden">Custom<input type="color" id="s-color" value="${/^#/.test(pref("color"))?pref("color"):"#3b82f6"}" style="position:absolute;inset:0;opacity:0"></label></div></div>
   ${item("Look","A complete theme",'<span></span>')}<div id="s-look" style="padding:0 4px 10px"></div>
   <h3>Pages</h3>
   ${item("Dark mode for websites","Darkens light sites · change per site from the shield",sw("force_dark",pref("force_dark")==="true"))}
   ${item("Text size","",seg("text_zoom",[["85","S"],["100","M"],["115","L"],["130","XL"]]))}
   ${item("Pull down to refresh","",sw("pull_refresh",pref("pull_refresh")==="true"))}
   ${item("Desktop site","Ask sites for their full desktop layout",sw("desktop",pref("desktop")==="true"))}
   ${item("Background play","Videos keep playing when you switch apps or lock the screen",sw("bg_play",pref("bg_play")==="true"))}
   ${item("Memory saver","Unused tabs sleep and reload when you return",seg("memory_saver",[["0","Off"],["10","10 min"],["30","30 min"],["120","2 h"]]))}
   <h3>Tabs & history</h3>
   ${item("Reopen tabs on start","Private tabs never",sw("restore",pref("restore")==="on"))}
   ${item("Remember history","Off by default · only on this phone",sw("history",pref("history")==="on"))}
   ${item("Workspaces",esc(wsList().join(" · ")),`<button class="btn sm" id="s-ws">Edit</button>`)}
   <h3>Search</h3>
   ${item("Search engine","",`<select id="s-engine">${[["duckduckgo","DuckDuckGo"],["brave","Brave"],["startpage","Startpage"],["ecosia","Ecosia"],["custom","Custom…"]].map(([v,l])=>`<option value="${v}" ${s.search===v?"selected":""}>${l}</option>`).join("")}</select>`)}
   <button class="item" id="s-bangs"><div>Search shortcuts<small>type !w for Wikipedia, !yt YouTube, !a Amazon, !gh GitHub, !r Reddit, !m maps, !i images… ${pref("bangs")?"· yours: "+esc(pref("bangs").split("|").map(x=>"!"+x.split("=")[0]).join(" ")):"· tap to add your own"}</small></div></button>
   ${s.search==="custom"?`<input class="txt" id="s-custom" placeholder="https://example.com/search?q=%s" value="${esc(s.custom_search)}">`:""}
   <h3>Privacy</h3>
   ${item("Fingerprint protection","Each site sees slightly different device details, which makes you harder to follow between sites",`<button class="sw ${pref("fp")!=="off"?"on":""}" id="s-fp"></button>`)}
   <button class="item" id="s-lists"><div>Update filter lists<small>ads, trackers and cookie banners</small></div></button>
   <button class="item" id="s-clear"><div>Clear browsing data<small>cookies · cache · site storage</small></div></button>
   ${allow.size?[...allow].map(h=>item(esc(h),"Shield off on this site",`<button class="btn sm" data-allow="${esc(h)}">Turn on</button>`)).join(""):item("Shield exceptions","None — the shield is on everywhere")}
   <h3>Your data</h3>
   <button class="item" id="s-export"><div>Export<small>copy settings, bookmarks and filters as text</small></div></button>
   <textarea id="s-json" rows="3" placeholder="Paste an export here to import it"></textarea>
   <button class="btn" id="s-import">Import</button>
   <h3>Gestures & tools</h3>
   ${item("Two-finger gestures & quick wheel","Swipe a page with two fingers · two-finger hold or hold the tabs button for your wheel",'<button class="btn sm" id="s-gest">Customize</button>')}
   ${item("Clean links","Removes tracking tags from links you open and copy",sw("clean_links",pref("clean_links")!=="off"))}
   ${item("Video controls","Speed, ±10 s, loop and pop-out on any video",sw("video_bar",pref("video_bar")!=="off"))}
   ${item("Bottom toolbar","Back, forward, new tab, tabs and menu",sw("toolbar",pref("toolbar")!=="off"))}${pref("toolbar")!=="off"?item("Hide toolbar while scrolling","Slides away as you scroll down, back when you scroll up",sw("tools_autohide",pref("tools_autohide")==="true")):""}
   ${item("YouTube quality","Videos start at this quality",seg("video_quality",[["1080","1080p"],["720","720p"],["auto","Auto"]]))}
   <div class="item" style="flex-direction:column;align-items:stretch;gap:8px"><div style="width:100%">Warn about dangerous sites<small>Checked on this phone against a list of phishing and malware sites. Hush never sends the address anywhere; the list is refreshed once a day from GitHub. Outside Tor mode, Android’s own check may send Google a short piece of a suspicious address’s fingerprint.</small></div>${seg("danger",[["on","On"],["off","Off"]])}</div>
   <div class="item" style="flex-direction:column;align-items:stretch;gap:8px"><div style="width:100%">Security level<small>Standard: everything works · Safer: no JavaScript on unencrypted pages · Safest: JavaScript only on sites you allow</small></div>${seg("sec_level",HX.SEC)}</div>
   <div class="item" style="flex-direction:column;align-items:stretch;gap:8px"><div style="width:100%">When you leave a playing video<small>Ask each time · a mini player you can drag and resize · keep playing in the background · or stop</small></div>${seg("video_leave",HX.LEAVE)}</div>
   ${item("Change watch","Get told when a price or text changes",'<button class="btn sm" id="s-watch">Open</button>')}
   <h3>Gestures</h3>
   <div class="item" style="display:block;line-height:1.9;font-size:13px">Address bar: swipe ← → switch tabs · swipe ${toPage()} all tabs · hold for commands<br>
    Tab cards: swipe sideways to close · hold to move or copy · Workspaces: swipe the chips<br>Shield: tap for site settings · hold to toggle · Links: hold for options<br>
    Tabs button: hold for new / private tab · Menu: hold to find in page · Pull down a page to refresh · Swipe a sheet’s title down to close it</div>
   <h3>Help</h3><button class="item" id="s-guide"><div>Hush guide &amp; tutorial<small>Every feature, what it’s good for, and how to use it — step by step</small></div><span style="color:var(--mute)">›</span></button>
   <button class="item" id="s-report"><div>Report a problem<small>Goes straight to the developer — encrypted, through Tor</small></div><span style="color:var(--mute)">›</span></button>
   <button class="item" id="s-tour"><div>Replay the welcome walkthrough<small>Hands-on: try each main feature yourself (2 minutes)</small></div><span style="color:var(--mute)">›</span></button>
   <p style="color:var(--mute);font-size:12px;text-align:center;margin-top:14px">No accounts, no tracking. What Hush connects to is listed under About.</p>`;
  wire(el);
  el.querySelectorAll(".seg button").forEach(b=>b.onclick=async()=>{await setPref(b.dataset.k,b.dataset.v);drawSettings();render()});
  el.querySelectorAll("[data-color]").forEach(b=>b.onclick=async()=>{await setPref("color",b.dataset.color);drawSettings()});
  $("#s-color").oninput=e=>{state.settings.ui.color=e.target.value;applyColor()};$("#s-color").onchange=async e=>{await setPref("color",e.target.value);drawSettings()};
  el.querySelectorAll("[data-sw]").forEach(b=>b.onclick=async()=>{const k=b.dataset.sw,on=b.classList.contains("on"),bin=["force_dark","pull_refresh","desktop","bg_play","tools_autohide"].includes(k);
    await setPref(k,bin?String(!on):(on?"off":"on"));if(k==="force_dark")applyDarkNow();if(k==="restore")saveSession();drawSettings()});
  HX.settingsSearch(el,$("#s-q"),".item");
  $("#s-guide").onclick=()=>openGuide();$("#s-report").onclick=()=>openReport();$("#s-tour").onclick=()=>startTour();
  HX.lookPicker($("#s-look"),()=>{applyPrefs();drawSettings()});
  $("#s-gest").onclick=()=>{$("#xs").innerHTML=head("Gestures & quick wheel")+'<div id="gx" style="padding:0 4px 20px"></div>';wire($("#xs"));HX.gesturePanel($("#gx"));show("xs")};
  $("#s-watch").onclick=openWatch;
  $("#s-ws").onclick=()=>{const n=prompt("Workspaces, separated by commas",wsList().join(", "));if(n===null)return;
    const list=[...new Set(n.split(",").map(x=>x.trim().replace(/\|/g,"").slice(0,24)).filter(Boolean))];if(!list.length)return;
    tabs.forEach(t=>{if(!list.includes(t.ws))t.ws=list[0]});setPref("workspaces",list.join("|")).then(()=>{drawSettings();render()})};
  $("#s-engine").onchange=async e=>{s.search=e.target.value;await inv("set_setting",{key:"search",value:s.search});drawSettings()};
  const cs=$("#s-custom");if(cs)cs.onchange=async()=>{const v=cs.value.trim();if(!v.startsWith("https://")||!v.includes("%s"))return toast("Must start with https:// and contain %s");
    s.custom_search=v;await inv("set_setting",{key:"custom_search",value:v});toast("Saved")};
  $("#s-lists").onclick=async()=>{toast("Updating…");try{toast(await inv("update_lists"))}catch(e){toast("Update failed")}};
  $("#s-clear").onclick=clearData;
  $("#s-fp").onclick=async()=>{await setPref("fp",pref("fp")==="off"?"on":"off");toast("Applies to tabs you open from now on");drawSettings()};
  $("#s-bangs").onclick=async()=>{const v=prompt("Your shortcuts, one per line as  key=https://site.com/search?q=%s",pref("bangs").split("|").join("\n"));if(v===null)return;
    const list=v.split(/\n|\|/).map(x=>x.trim()).filter(x=>/^[a-z0-9]{1,12}=https:\/\/\S+$/i.test(x));await setPref("bangs",list.join("|"));drawSettings();toast(list.length+" shortcuts saved")};
  el.querySelectorAll("[data-allow]").forEach(b=>b.onclick=async()=>{await inv("toggle_shield",{host:b.dataset.allow});allow.delete(b.dataset.allow);drawSettings();render()});
  $("#s-export").onclick=async()=>{try{const j=await inv("export_data");try{await navigator.clipboard.writeText(j);toast("Copied")}catch(e){$("#s-json").value=j;toast("Select the text above to copy it")}}catch(e){toast("Export failed")}};
  $("#s-batt").onclick=async()=>{try{const r=await native("batteryState");if(r&&r.ok)return toast("Already set — Hush can run in the background");await native("batteryExempt")}catch(e){toast(String(e&&e.message||e))}};
  $("#s-import").onclick=async()=>{try{await inv("import_data",{json:$("#s-json").value});await loadState();drawSettings();toast("Imported")}catch(e){toast("Not a Hush export")}};
}
function clearData(){if(confirm("Clear cookies, cache and site data for every site?")){show(null);HUSH_KEEP.around(()=>inv("clear_data")).then(()=>toast("Browsing data cleared — Murmur, Vault and notes are kept")).catch(()=>toast("Couldn’t clear everything — try again"))}}

function toast(m,act){if(overPage()){card({id:"toast",text:String(m),action:act?String(act[0]):"",ms:act?5000:2400,onAction:act&&act[1]});return}
  const e=$("#toast");e.textContent=m;e.style.pointerEvents="";
  // Optional action, e.g. ["Undo", fn] — the toast stays a little longer and the button is tappable.
  if(act){const b=document.createElement("button");b.textContent=act[0];b.style.cssText="all:unset;margin-left:12px;font-weight:700;color:var(--acc2,#7cc7ff);cursor:pointer;pointer-events:auto";b.onclick=ev=>{ev.stopPropagation();e.classList.remove("on");act[1]()};e.append(b);e.style.pointerEvents="auto"}
  e.classList.add("on");clearTimeout(toast.t);toast.t=setTimeout(()=>{e.classList.remove("on");e.style.pointerEvents=""},act?5000:1800)}
// ---------- links from other apps, shares, widget, tile, hush: imports ----------
// Any website can open a hush: link, so it may only change how things look, never security, Tor or where searches go.
const IMPORT_OK=["search","theme","color","look","force_dark","video_bar","gestures","sp_clock","sp_notes","sp_bg","full_url","zoom","archive"];
async function handleIncoming(){let u="";try{u=(await native("takeIntent")).url||""}catch(e){}if(!u)return;
  if(u==="hush:chat:hush-scores"||u==="hush:chat:call")return;if(u.startsWith("hush:chat:")){const k=u.slice(10);if(/^[0-9a-f]{64}(,[0-9a-f]{64})*$/.test(k)||k==="self")openMsgs(k);else openMsgs();return}if(u==="hush:private")return newTab(true);if(u==="hush:search")return newTab();if(u==="hush:voice"){newTab(false,true);render();return voice()}
  if(/^hush:(\/\/)?add/i.test(u)){const pk=await HM.addFromLink(u);if(pk){openMsgs(pk);toast("Contact added — say hi")}else if(pk===false){openMsgs();toast("Set up Murmur first, then scan again")}return}
  if(u.startsWith("hush://import")||u.startsWith("hush:import")){try{const raw=u.split("#")[1]||"",j=JSON.parse(decodeURIComponent(escape(atob(raw.replace(/-/g,"+").replace(/_/g,"/")))));
    const items=(j.b||[]).map(x=>({title:String(x[0]||""),url:String(x[1]||""),folder:String(x[2]||"")})).filter(x=>/^https?:\/\//.test(x.url));
    const tl=(j.t||[]).filter(x=>typeof x==="string"&&/^https:\/\//.test(x)).slice(0,60),st=j.s&&typeof j.s==="object"?j.s:{},sk=Object.keys(st).filter(k=>IMPORT_OK.includes(k)&&typeof st[k]==="string"&&!(k==="search"&&!/^(duckduckgo|brave|startpage|ecosia)$/.test(st[k])));
    const parts=[items.length?items.length+" bookmarks":"",tl.length?tl.length+" open tabs":"",sk.length?"your settings":""].filter(Boolean);
    if(parts.length&&confirm("Add "+parts.join(", ")+"?\n\nOnly continue if you just scanned this from your own computer.")){if(items.length)await inv("import_bookmarks",{items});
      for(const k of sk)await inv("set_setting",{key:k==="search"?"search":"ui."+k,value:st[k].slice(0,200)}).catch(()=>{});
      await loadState();applyPrefs();for(const u of tl){const t=newTab(false,true);t.url=u}saveSession();render();toast("Synced "+parts.join(", "))}}catch(e){toast("That link couldn’t be read")}return}
  const t=T();if(t&&!t.native)go(u);else{newTab(false,true);go(u)}}
// Memory saver: tabs you haven't looked at for a while give back their memory (they reload when you return).
setInterval(()=>{const m=+pref("memory_saver");if(m>0)native("discardBackground",{minutes:m,keep:tabs.filter(t=>t.awake).map(t=>String(t.id)).join(",")}).catch(()=>{})},60000);

function drawReading(){const el=$("#reading"),list=state.bookmarks.filter(b=>b.folder==="reading");
  el.innerHTML=head("Reading list")+(list.length?list.map((b,i)=>`<div class="item"><div style="flex:1" data-open="${esc(b.url)}">${esc(b.title||bare(b.url))}<small>${esc(bare(b.url))}</small></div><button class="btn sm" data-done-r="${esc(b.url)}">Done</button></div>`).join("")
    :`<div class="empty">Nothing saved yet.<br>Menu → “Read later” adds the page you’re on.</div>`)+`<p class="hint" style="text-align:center">Tip: Menu → “Save as PDF” keeps a page for offline reading.</p>`;
  wire(el);el.querySelectorAll("[data-open]").forEach(b=>b.onclick=()=>{show(null);const t=T();if(t&&t.native){newTab(false,true)}go(b.dataset.open)});
  el.querySelectorAll("[data-done-r]").forEach(b=>b.onclick=async()=>{await inv("bookmark_remove",{url:b.dataset.doneR,reading:true});await loadState();drawReading()})}

function focusLeft(){return Math.max(0,+pref("focus_until")-Date.now()/1000)}
function drawFocus(){const el=$("#focus"),left=focusLeft(),sites=pref("focus_sites").split(",").map(x=>x.trim()).filter(Boolean);
  el.innerHTML=head("Focus mode")+(left>0?`<div class="item"><div>Focus is on<small>${Math.ceil(left/60)} minutes left · ${sites.length} sites paused</small></div><button class="btn sm" id="f-end">End</button></div>`
    :`<p style="color:var(--mute);margin:0 4px 6px">Pause distracting sites for a while. They show a calm “hush.” page instead.</p>
      <div class="chips">${[25,50,90,180].map(m=>`<button data-min="${m}">${m<60?m+" min":m/60+" h"}</button>`).join("")}</div>`)+
    `<h3>Paused sites</h3>${sites.map(s=>item(esc(s),"",`<button class="btn sm" data-rm="${esc(s)}">Remove</button>`)).join("")}
     <div class="row"><input class="txt" id="f-add" placeholder="Add a site, e.g. news.com" autocapitalize="off"><button class="btn sm" id="f-addb">Add</button></div>`;
  wire(el);
  el.querySelectorAll("[data-min]").forEach(b=>b.onclick=async()=>{await setPref("focus_until",String(Math.floor(Date.now()/1000)+ +b.dataset.min*60));toast("Focus on for "+b.textContent);drawFocus()});
  if($("#f-end"))$("#f-end").onclick=async()=>{await setPref("focus_until","0");drawFocus()};
  el.querySelectorAll("[data-rm]").forEach(b=>b.onclick=async()=>{await setPref("focus_sites",sites.filter(x=>x!==b.dataset.rm).join(","));drawFocus()});
  $("#f-addb").onclick=async()=>{const v=bare("https://"+$("#f-add").value.trim().replace(/^https?:\/\//,""));if(v&&!sites.includes(v)){await setPref("focus_sites",[...sites,v].join(","));drawFocus()}}}

async function drawAbout(){const el=$("#about");let info={build:"?"};try{info=await inv("app_info")}catch(e){}
  el.innerHTML=head("About Hush")+`<div style="text-align:center;margin:8px 0 4px"><div class="wordmark" style="font:300 44px ui-serif,'Times New Roman',Georgia,serif">hush<i class=wm-dot>.</i></div>
    <small style="color:var(--mute)">Test build ${esc(info.build)} · Android</small></div>
   <button class="item" id="a-upd"><div>Check for updates<small id="a-updt">Looks for a newer test build on GitHub</small></div></button>
   <button class="item" id="a-def"><div>Make Hush your default browser<small id="a-deft">Links from other apps open here</small></div></button>
   <h3>Privacy policy</h3>
   <div class="item" style="display:block;font-size:13px;line-height:1.6">${HX.privacyHTML()}</div>
   <h3>Open-source licenses</h3>
   <div class="item" style="display:block;font-size:12.5px;line-height:1.7">Hush is free software under the <b>GNU GPL v3</b>.<br>
    uBlock Origin scriptlets & filter lists — GPL v3, © Raymond Hill & contributors<br>adblock-rust — MPL 2.0, © Brave Software<br>
    EasyList, EasyPrivacy — GPL v3 / CC BY-SA 3.0, © The EasyList authors<br>Fanboy’s Cookie List — © Fanboy & contributors<br>
    Tauri, wry, tao — MIT / Apache 2.0<br>AndroidX libraries — Apache 2.0<br>QR code generator based on Project Nayuki’s algorithm — MIT</div>`;
  wire(el);
  $("#a-upd").onclick=async()=>{$("#a-updt").textContent="Checking…";try{const u=await inv("check_update");
      if(u.newer&&u.apk){$("#a-updt").textContent=`Build ${u.latest} is ready — tap to update now`;$("#a-upd").onclick=async()=>{$("#a-updt").textContent="Downloading… the install screen opens when it’s done";try{await native("installApk",{url:u.apk,sha:u.apk_sha||""})}catch(e){$("#a-updt").textContent=String(e).includes("needs-permission")?"Allow Hush to install apps on the screen that just opened, then come back and tap again":"Couldn’t start the update — tap to try again"}}}
      else if(u.newer){$("#a-updt").textContent=`Build ${u.latest} is still being built — try again in a few minutes`}
      else $("#a-updt").textContent="You’re on the newest build ("+u.latest+")"}
    catch(e){if(torOn){$("#a-updt").textContent="Turn Tor mode off to check for updates";return}if(String(e).includes("private")){$("#a-updt").textContent="Your GitHub repo is private — tap to open the releases page";$("#a-upd").onclick=()=>{show(null);newTab(false,true);go("https://github.com/wmitch3ll/hush/releases")}}
      else $("#a-updt").textContent="Couldn’t check right now"}};
  $("#a-def").onclick=()=>native("askDefault");
  native("isDefault").then(r=>{if(r&&r.default)$("#a-deft").textContent="Hush is your default browser ✓"}).catch(()=>{})}

async function loadState(first){try{state=await inv("get_state");if(state.locked&&!window.__lockAsked){window.__lockAsked=1;if(confirm('Hush can’t unlock your settings, bookmarks and history: this device’s secure store didn’t give it the key. They are still here, encrypted, and nothing is being overwritten. Restarting the device often fixes it.\n\nOK = delete them and start fresh. Cancel = keep them and carry on without them for now.')){await inv('store_fresh');state=await inv('get_state')}}state.settings.ui=state.settings.ui||{};state.site_dark=state.site_dark||{};allow=new Set(state.allow_sites||[])}catch(e){}
  applyPrefs();
  if(first&&pref("restore")==="on"&&state.session?.length){tabs=[];state.session.forEach(s=>tabs.push({id:nid++,native:null,url:s.url,title:"",priv:false,ws:wsList().includes(s.ws)?s.ws:curWs(),canBack:false,canFwd:false}));
    const last=inWs().at(-1);if(last){cur=last.id;openNative(last)}else newTab(false,true);toast("Restored "+state.session.length+" tabs")}
  render()}
newTab(false,true);render();loadState(true).then(()=>{handleIncoming();if(!state.settings.ui?.toured)setTimeout(welcome,300)});

setTimeout(()=>{try{splitMode()}catch(e){}},1500);

inv('app_info').then(r=>{window.__hushBuild=r&&r.build}).catch(()=>{});
