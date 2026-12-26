// The desktop interface. Loaded by safe.js, after the encrypted storage is open.
const T=window.__TAURI__, inv=(c,a)=>T.core.invoke(c,a), $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// tabs: [{id, url}] — url comes from Rust 'tab-url' events, never from what was typed.
let tabs=[], cur=null, allow=new Set(), counts={}, newPending=false, toastT, state={settings:{ui:{}},bookmarks:[]};
let panel=null, revealed=false, overBar=false, hideT=null, downloads=[];
const tab=id=>tabs.find(t=>t.id==id), hostOf=u=>{try{return new URL(u).hostname}catch{return''}};

// ---------- preferences (stored in Rust as ui.<name>) ----------
const DEF={video_quality:'1080',video_leave:'ask',tabs_pos:'left',tabs_mode:'auto',hide_delay:'3',bar_pos:'top',density:'normal',theme:'system',tab_style:'auto',
  zoom:'100',previews:'large',fp:'on',fp_off:'',bangs:'',memory_saver:'30',focus_sites:'youtube.com,reddit.com,x.com,instagram.com,tiktok.com,facebook.com',focus_until:'0',color:'graphite',force_dark:'false',history:'off',restore:'off',ws_colors:'',sessions:'',workspaces:'Personal',ws:'Personal'};
const pref=k=>state.settings.ui?.[k]??DEF[k];
async function setPref(k,v){state.settings.ui[k]=String(v);layout(true);try{await inv('set_setting',{key:'ui.'+k,value:String(v)})}catch(e){toast(String(e))}}

// ---------- layout: places bars, tells Rust where the page goes ----------
// Browser color: a hue/saturation tints every surface; light and dark variants are derived from it.
const COLORS={graphite:null,sand:[35,32],sage:[145,20],ocean:[205,48],rose:[345,42],plum:[275,30],ember:[18,62]};
function hexHS(hex){const n=parseInt(hex.slice(1),16),r=(n>>16&255)/255,g=(n>>8&255)/255,b=(n&255)/255,mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn,l=(mx+mn)/2;
  let h=0;if(d){h=mx===r?((g-b)/d)%6:mx===g?(b-r)/d+2:(r-g)/d+4;h=Math.round(h*60+360)%360}return[h,d?Math.round(d/(1-Math.abs(2*l-1))*100):0]}
var applyColor=function(){const c=pref('color'),v=/^#[0-9a-f]{6}$/i.test(c)?hexHS(c):COLORS[c],r=document.documentElement.style;
  const P=['--bg','--card','--line','--ink','--mute','--acc','--glow'];if(!v){P.forEach(p=>r.removeProperty(p));return}
  const [h,s]=v,dark=/dark|black/.test(pref('theme'))||(pref('theme')=='system'&&matchMedia('(prefers-color-scheme: dark)').matches),H=(l,k)=>`hsl(${h} ${Math.round(s*k)}% ${l}%)`;
  const t=dark?{'--bg':H(8,.35),'--card':H(12,.35),'--line':H(21,.3),'--ink':H(93,.25),'--mute':H(60,.15),'--acc':H(68,1),'--glow':`hsl(${h} ${s}% 68% / .22)`}
             :{'--bg':H(95,.5),'--card':H(99,.6),'--line':H(87,.35),'--ink':H(12,.45),'--mute':H(48,.15),'--acc':H(40,1),'--glow':`hsl(${h} ${s}% 40% / .18)`};
  for(const k in t)r.setProperty(k,t[k])}
const _applyColor=applyColor;applyColor=function(){_applyColor();try{if(HX.applyLook())railState()}catch(e){}};
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change',applyColor);
// Layout. The address bar spans the window; the tab bar is a separate view ("rail.html") that slides OVER the page
// when auto-hide is on (the page never resizes), or sits beside the page when pinned.
const EDGE=6;
// Legacy tabs: classic browser tabs in a row across the very top (above the address bar), always shown.
const legacyTabs=()=>pref('legacy_tabs')=='on', tabsPos=()=>legacyTabs()?'top':pref('tabs_pos'), tabsPinned=()=>legacyTabs()||pref('tabs_mode')!='auto', LEG=40;
const railSize=()=>{const tp=tabsPos(),vert=tp=='left'||tp=='right',big=pref('previews')!='small'&&pref('previews')!='off';
  if(legacyTabs())return LEG;
  return vert?(pref('previews')=='off'?168:big?212:184):(pref('previews')=='off'?56:big?132:104)};
let railOff=1, railAnim=null;   // 0 = fully shown, 1 = hidden (only the hover edge left)
function layout(now){
  applyColor();
  const c=pref('density')=='compact', B=c?44:52;
  const tp=tabsPos(), bp=pref('bar_pos'), pinned=tabsPinned();
  document.documentElement.dataset.theme=pref('theme')=='system'?'':pref('theme');
  document.body.classList.toggle('compact',c);
  const ins={top:0,right:0,bottom:0,left:0}, A=$('#addr'), P=$('#page'), L=$('#load');
  A.className=bp;
  const px=o=>Object.entries(o).map(([k,v])=>`${k}:${typeof v=='number'?v+'px':v}`).join(';');
  ins[bp]=B;
  if(pinned)ins[tp]+=railSize();          // pinned: the page makes room once and stays that size
  // Hush Hub dock: Murmur / Echo / notes beside the page — the page makes room instead of being covered.
  const D=$('#dock'), dw=Math.max(300,Math.min(640,+pref('dock_w')||380));
  if(dockTab){const r=ins.right;ins.right+=dw;D.style.cssText=px({top:ins.top,bottom:ins.bottom,right:r,width:dw})}
  A.style.cssText=legacyTabs()&&bp=='top'?px({top:LEG,height:B,left:0,right:0}):px({[bp]:0,height:B,left:0,right:0});
  P.style.cssText=px({top:ins.top,right:ins.right,bottom:ins.bottom,left:ins.left});
  L.style.cssText=px({left:0,right:0,[bp=='top'?'top':'bottom']:B-1+(legacyTabs()&&bp=='top'?LEG:0)});
  $('#toast').style.cssText=px({right:ins.right+12,top:ins.top+8});
  layout.ins=ins;
  inv('set_layout',ins).catch(()=>{});
  placeRail();railState();
}
// Where the tab bar goes, given how far it's slid out (railOff 0..1).
function placeRail(){
  const tp=tabsPos(), bp=pref('bar_pos'), vert=tp=='left'||tp=='right', pinned=tabsPinned();
  const B=pref('density')=='compact'?44:52, W=innerWidth, H=innerHeight, size=railSize();
  const off=pinned?0:railOff, hidden=Math.round((size-EDGE)*off);
  let x,y,w,h;
  if(vert){ y=bp=='top'?B:0; h=H-B; w=size; x=tp=='left'?-hidden:W-size+hidden; }
  else    { x=0; w=W; h=size; y=tp=='top'?(bp=='top'?B:0)-hidden:(bp=='bottom'?H-B-size:H-size)+hidden; }
  if(legacyTabs()){x=0;y=0;w=W;h=LEG}
  inv('set_rail',{x,y,w,h,visible:true}).catch(()=>{});
}
function slideRail(target){
  if(tabsPinned()){railOff=0;placeRail();return}
  cancelAnimationFrame(railAnim);const from=railOff,t0=performance.now(),dur=matchMedia('(prefers-reduced-motion: reduce)').matches?1:170;
  const ease=k=>k<.5?4*k*k*k:1-Math.pow(-2*k+2,3)/2;
  const step=now=>{const k=Math.min(1,(now-t0)/dur);railOff=from+(target-from)*ease(k);placeRail();if(k<1)railAnim=requestAnimationFrame(step);else railState()};
  railAnim=requestAnimationFrame(step);
}
function reveal(on){
  if(tabsPinned())return;
  clearTimeout(hideT);
  if(on&&!revealed){revealed=true;railState();slideRail(0);if(cur&&tab(cur)&&!panel)inv('capture_tab',{tab:cur}).catch(()=>{})}
  if(!on&&revealed){revealed=false;railState();setTimeout(()=>{if(!revealed)slideRail(1)},90)}
}
function scheduleHide(){clearTimeout(hideT);if(tabsPinned())return;
  hideT=setTimeout(()=>{if(!overBar)reveal(false)},Math.max(.5,+pref('hide_delay'))*1000)}
const peek=()=>{reveal(true);if(!overBar)scheduleHide()};   // briefly show the tabs after a tab action
// Everything the tab bar needs to draw itself (it has no state of its own).
function railState(){if(!T.event.emitTo)return;
  const cs=getComputedStyle(document.documentElement),vars={};for(const k of ['--bg','--card','--line','--ink','--mute','--acc','--glow'])vars[k]=cs.getPropertyValue(k).trim();
  const dark=matchMedia('(prefers-color-scheme: dark)').matches?pref('theme')!='light':/dark|black/.test(pref('theme'));
  T.event.emitTo('rail','rail-state',{tabs:(typeof inWs=='function'?inWs():tabs).map(t=>({id:t.id,url:t.url,title:t.title||'',priv:t.priv,ess:!!t.ess,tor:!!t.tor,destruct:HX.destructLabel(t),sleeping:!!t.sleeping,muted:!!t.muted,awake:!!t.awake})),
    cur,split,pos:tabsPos(),ws:typeof curWs=='function'?curWs():'Personal',wsList:typeof wsList=='function'?wsList():[],wsColor:typeof wsColor=='function'?wsColor(curWs()):'',collapsed:!tabsPinned()&&!revealed&&railOff>.5,
    pinned:tabsPinned(),legacy:legacyTabs(),previews:pref('previews'),vars,dark}).catch(()=>{})}
// Clicks and hovers from the tab bar.
T.event.listen('rail-action',async({payload:a})=>{const t=a.id&&tab(a.id);
  switch(a.type){
    case 'ready':railState();break;
    case 'hover':overBar=true;reveal(true);break;
    case 'leave':overBar=false;scheduleHide();break;
    case 'select':select(a.id);break;
    case 'split':toggleSplit(a.id);break;
    case 'close':closeTab(a.id);break;
    case 'new':newTab(false);break;
    case 'newpriv':newTab(true);break;
    case 'ws':openPanel('ws');break;
    case 'mute':if(t){t.muted=!t.muted;inv('set_muted',{tab:t.id,muted:t.muted});railState()}break;
    case 'destruct':if(t){t.destruct=a.min?Date.now()+a.min*60000:0;toast(a.min?'This tab closes in '+a.min+' min':'Self-destruct off');railState()}break;
    case 'dup':if(t)openTab(t.url,{priv:t.priv,tor:t.tor});break;
    case 'sleep':if(t&&!t.sleeping){if(t.id==cur){const o=inWs().filter(x=>x.id!=t.id&&!x.sleeping).at(-1);if(o)select(o.id)}if(t.id==split)toggleSplit(t.id);t.sleeping=true;await inv('close_tab',{label:t.id}).catch(()=>{});draw();toast('Tab asleep — it reloads when you open it')}break;
    case 'awake':if(t){t.awake=!t.awake;saveSession();railState();toast(t.awake?'This tab won’t be put to sleep':'This tab can sleep again')}break;
    case 'ess':if(t){t.ess=!t.ess;saveSession();draw();toast(t.ess?'★ In Essentials — shows in every workspace':'Removed from Essentials')}break;
    case 'others':for(const o of inWs().filter(x=>x.id!=a.id))await closeTab(o.id,true);break;
    case 'move':if(t){t.ws=a.ws;if(cur==t.id){cur=inWs().at(-1)?.id??null;if(cur)inv('switch_tab',{label:cur})}draw();sync();saveSession()}break;
    case 'reorder':{const i=tabs.findIndex(x=>x.id==a.from);if(i<0||!tab(a.to))break;const m=tabs.splice(i,1)[0];tabs.splice(tabs.findIndex(x=>x.id==a.to),0,m);draw();saveSession()}break;
  }});
T.event.listen('tab-title',({payload:p})=>{const t=tab(p.tab);if(t){t.title=p.title}});
addEventListener('resize',()=>layout(true));

// ---------- workspaces ----------
const wsList=()=>pref('workspaces').split('|').filter(Boolean);
const curWs=()=>wsList().includes(pref('ws'))?pref('ws'):wsList()[0];
// Spaces with their own sign-ins: tabs in these workspaces keep separate cookies and logins.
const sepWs=w=>(pref('ws_sep')||'').split('|').includes(w);const spaceOf=w=>sepWs(w)?w:'';
const inWs=()=>{const l=tabs.filter(t=>t.ws==curWs()||t.ess);return [...l.filter(t=>t.ess),...l.filter(t=>!t.ess)]};   // Essentials (★) show in every workspace, first
async function switchWs(name){await setPref('ws',name);const last=inWs().at(-1);if(last)select(last.id);else{cur=null;draw();sync()}
  $('#ws').textContent=name[0].toUpperCase();toast('Workspace: '+name);peek()}
async function addWs(name){name=name.trim().replace(/\|/g,'').slice(0,24);if(!name||wsList().includes(name))return;
  await setPref('workspaces',[...wsList(),name].join('|'));await switchWs(name)}
// Workspace colors (a dot in the tab bar and the workspace list) and saved sessions (a set of tabs to reopen later).
const WS_COLORS=['','#6b8afd','#3fb68b','#e7a33e','#e5534b','#b072e8','#3db9d3'];
function wsColorMap(){try{return JSON.parse(pref('ws_colors')||'{}')}catch(e){return{}}}
function wsColor(n){return wsColorMap()[n]||''}
async function setWsColor(n,c){const m=wsColorMap();if(c)m[n]=c;else delete m[n];await setPref('ws_colors',JSON.stringify(m));railState();if(panel=='ws')openPanel('ws')}
function sessions(){try{return JSON.parse(pref('sessions')||'[]')}catch(e){return[]}}
async function saveSessionAs(name){const urls=inWs().filter(t=>!t.priv&&/^https?:/.test(t.url||'')).map(t=>t.url);if(!urls.length)return toast('No tabs to save here');
  const l=sessions().filter(s=>s.name!=name);l.unshift({name:(name||curWs()+' · '+new Date().toLocaleDateString()).slice(0,40),urls,at:Date.now()});
  await setPref('sessions',JSON.stringify(l.slice(0,20)));toast('Saved '+urls.length+' tab'+(urls.length>1?'s':'')+' as a session');if(panel=='ws')openPanel('ws')}
async function openSession(i){const s=sessions()[i];if(!s)return;for(const u of s.urls)await openTab(u);toast('Reopened '+s.name)}
async function dropSession(i){const l=sessions();l.splice(i,1);await setPref('sessions',JSON.stringify(l));if(panel=='ws')openPanel('ws')}
async function removeWs(name){if(wsList().length<2)return toast('Keep at least one workspace');
  for(const t of tabs.filter(t=>t.ws==name))await closeTab(t.id,true);
  await setPref('workspaces',wsList().filter(w=>w!=name).join('|'));if(pref('ws')==name)await switchWs(wsList()[0])}

// ---------- tabs ----------
let split=null, findOn=false, statsT=null, peeking=false;
let touring=false;
let calling=false;   // a call fills the window, so the page steps aside
const overPage=()=>{const t=tab(cur);return !panel&&!touring&&!calling&&!peeking&&!!t&&t.ws==curWs()};
function sync(){const t=tab(cur);inv('show_content',{visible:!panel&&!touring&&!calling&&!!t&&t.ws==curWs()}).catch(()=>{});if(!overPage()&&POP.length)popClear()}
// Pop-ups over the page. The page is a native view above this one, so notices, download progress and new messages
// are shown in their own small view (pop.html) on top of it. Without a page in front, the normal in-window ones are used.
const POP=[];
function popDraw(){const ins=layout.ins||{top:52,right:0},w=Math.min(380,innerWidth-24),h=POP.reduce((a,c)=>a+c.h+8,0);
  if(!POP.length)return inv('set_pop',{x:0,y:0,w:1,h:1,visible:false}).catch(()=>{});
  const cs=getComputedStyle(document.documentElement),vars={};for(const k of ['--bg','--card','--line','--ink','--mute','--acc'])vars[k]=cs.getPropertyValue(k).trim();
  popDraw.last={cards:POP.map(({id,title,text,action,ini,color,progress,h})=>({id,title,text,action,ini,color,progress,h})),vars};
  inv('set_pop',{x:innerWidth-ins.right-w-12,y:ins.top+8,w,h:h-8,visible:true}).catch(()=>{});T.event.emitTo&&T.event.emitTo('pop','pop-state',popDraw.last).catch(()=>{})}
function pop(c){const i=POP.findIndex(x=>x.id==c.id);if(i>=0)clearTimeout(POP[i].t);
  c.h=c.progress!=null?76:c.title?64:String(c.text||'').length>(c.action?38:52)?58:42;if(i>=0)POP[i]=c;else POP.unshift(c);POP.length=Math.min(POP.length,4);
  if(c.ms)c.t=setTimeout(()=>popHide(c.id),c.ms);popDraw()}
function popHide(id){const i=POP.findIndex(x=>x.id==id);if(i<0)return;clearTimeout(POP[i].t);POP.splice(i,1);popDraw()}
function popClear(){POP.forEach(c=>clearTimeout(c.t));POP.length=0;popDraw()}
T.event.listen('pop-action',({payload:a})=>{if(a.a=='ready'){if(popDraw.last&&POP.length)T.event.emitTo('pop','pop-state',popDraw.last).catch(()=>{});return}
  const c=POP.find(x=>x.id==a.id);if(!c)return;if(a.a=='action'&&c.onAction){popHide(c.id);c.onAction()}else if(a.a=='close'||!c.onTap){popHide(c.id);c.onClose&&c.onClose()}else{popHide(c.id);c.onTap()}});
function welcome(){touring=true;closePanel(true);sync();HUSH_WELCOME.show({engine:state.settings.search,setEngine:v=>inv('set_setting',{key:'search',value:v}).then(()=>loadState()).catch(()=>{}),
  importStuff:()=>{openPanel('vault');setTimeout(()=>document.querySelector('#vxh [data-v=import]')?.click(),400)},tour:()=>setTimeout(startTour,50),done:()=>{touring=false;setPref('toured','1');sync();draw()}})}
// Hands-on tour, offered from the welcome screen and settings (coach.js): you do each thing for real; the page is hidden while it runs.
function startTour(){touring=true;closePanel(true);sync();const u0=(tab(cur)||{}).url||'',tor0=tabs.filter(t=>t.tor).length;
  const fin=()=>{touring=false;setPref('toured','1');closePanel(true);sync();draw()};
  HUSH_COACH.run([
    {title:'Hi, I’m Hush!',text:'I’ll show you around — about 3 minutes, and you’ll try everything yourself. Hush blocks ads and trackers, has Tor built in, splits the window for several videos, and includes private messaging (Murmur), Echo and an offline assistant. Ready?',place:'center'},
    // 1. Browsing
    {sel:'#bar',title:'Go to a site',text:'The address bar does both: type a site (espn.com) or a search. Shortcuts search one site directly — !yt YouTube, !w Wikipedia, !a Amazon, !r Reddit. Ctrl+L jumps here.',doText:'Click the bar, type a site and press Enter',until:()=>{const u=(tab(cur)||{}).url||'';return u!==u0&&/^https?:/.test(u)}},
    {sel:'#shield',title:'Your shield',text:'Ads, trackers, cookie banners and popups are blocked on every site — the number shows how many on this page. If a site ever breaks, click the shield to turn protection off just there.'},
    // 2. Tabs
    {sel:'#new',title:'Open a second tab',text:'Ctrl+T (or this button) opens a new tab. You’ll need two for the next part — split screen.',doText:'Open a new tab and go to any site (or Skip)',until:()=>tabs.filter(t=>t.ws==curWs()&&/^https?:/.test(t.url||'')).length>1},
    {title:'Your tabs & workspaces',text:(legacyTabs()?'Your tabs run across the top like a classic browser.':'Your tabs slide in from the edge of the window with page previews — or turn on Legacy tabs in Settings for classic tabs across the top.')+' Drag to reorder, middle-click to close, right-click for mute, Essentials, self-destruct and more. Workspaces group tabs (Sports, Work…) and can have their own sign-ins.',place:'center'},
    {title:'Split screen',text:'Watch up to 4 tabs at once — two games, or a stream next to stats. Shift-click another tab in your tab bar to split with it; shift-click more to add up to 4.',doText:'Shift-click a second tab (or Skip)',place:'center',until:()=>!!split},
    {title:'Using split screen',text:'Click a pane to give it the sound — it gets a blue ring and the others keep playing muted. Videos fill their pane with full controls, and fullscreen stays inside the pane. In Ctrl+K: Split layout switches to Spotlight (the clicked pane goes big), and “Save split as a scene” reopens the same setup in one go.',place:'center'},
    // 3. Privacy
    {sel:'#onion',title:'Tor in one click',text:'The onion opens the page in a Tor tab: your IP address and location are hidden, and Tor tabs never touch your normal sign-ins. Pages load a bit slower.',doText:'Click the onion (or Skip)',until:()=>tabs.filter(t=>t.tor).length>tor0},
    {title:'Private tabs & panic',text:'Ctrl+Shift+N opens a private tab that keeps nothing. Right-click any tab › Self-destruct to have it close and wipe itself later. Ctrl+Shift+X is the panic button: every private and Tor tab closes, Murmur and Echo lock, and Tor gets a new identity.',place:'center'},
    {title:'Commands: the fast way',text:'Ctrl+K finds anything — tabs, bookmarks, friends, settings and actions like “split layout”, “scene”, “reader”, “sleep timer” or “assistant”.',doText:'Press Ctrl+K',place:'center',until:()=>panel==='pal'},
    // 4. Apps
    {sel:'#aib',title:'Your AI assistant',text:'One click (or Ctrl+Shift+A) opens it beside the page: summarize what you’re reading, ask about it, or ask anything. Name it whatever you like. Run it free on Groq (fast and smart) or fully private on this computer.',before:()=>closePanel(true)},
    {sel:'#msgb',title:'Murmur — private messages',text:'Chat, send photos and call other Hush users. End-to-end encrypted, always through Tor, no phone number. Add friends by QR code or a one-time invite; watch videos together in sync.'},
    {sel:'#echob',title:'Echo — your private social network',text:'Post to close friends or circles you choose, or go public. Your feed is tuned on your computer, not by someone else’s algorithm.'},
    {sel:'#gear',title:'Settings & the guide',text:'Make Hush yours: looks, Legacy tabs, security level, split layout. At the bottom, Settings › Help has the full guide to every feature and this walkthrough.'},
    {title:'You’re set ',text:'That’s the tour. Open the guide any time for more detail and examples.',place:'center',last:true,
     extra:b=>{const g=document.createElement('button');g.textContent='Open the guide';g.onclick=()=>{document.getElementById('hc')?.remove();fin();openPanel('guide')};b.querySelector('.hc-row').insertBefore(g,b.querySelector('[data-a=back]'))}}
  ],{onEnd:fin})}
// Out of screenshots, screen sharing and Recall while something private is on screen (Settings › Hide private screens).
let shieldWas=false;function shield(){const p=pref('shield')||'on';let on=p=='all';if(p=='on'){let cv=true;try{cv=JSON.parse(localStorage.getItem('hush.msg.prefs')||'{}').curtain!==false}catch(e){}
  on=panel=='vault'||cv&&(dockTab=='murmur'||dockTab=='echo'||dockTab=='notes')||[cur,split,...splitMore].some(i=>{const t=i&&tab(i);return t&&(t.priv||t.tor)})}
  if(on!==shieldWas){shieldWas=on;inv('shield',{on}).catch(()=>{})}}
setInterval(shield,700);
function draw(){shield();
  const box=$('#tabs');box.textContent='';const horiz=tabsPos()=='top'||tabsPos()=='bottom';
  inWs().forEach((t,i)=>{const d=document.createElement('div');const h=hostOf(t.url).replace(/^www\./,'');
    if(t.sleeping)d.style.opacity='.45';
    d.className='tab'+(t.id==cur?' on':'')+(t.priv?' priv':'')+(t.id==split?' split':'');
    d.title=(t.priv?'Private · ':'')+(h||'Loading…')+'\nShift-click: split view · Middle-click: close · Drag: reorder';
    if(horiz){d.innerHTML='<span></span>';d.firstChild.textContent=(t.priv?'◌ ':'')+(h||'Loading…')}else d.textContent=t.priv?'◌':(h?h[0]:i+1);
    d.setAttribute('role','tab');d.setAttribute('aria-selected',t.id==cur);d.draggable=true;
    d.onclick=e=>e.shiftKey?toggleSplit(t.id):select(t.id);d.onauxclick=e=>{e.preventDefault();if(e.button==1)closeTab(t.id)};
    d.oncontextmenu=e=>{e.preventDefault();toggleSplit(t.id)};
    d.ondragstart=e=>{e.dataTransfer.setData('text/hush-tab',t.id);d.classList.add('drag')};d.ondragend=()=>d.classList.remove('drag');
    d.ondragover=e=>{e.preventDefault();d.classList.add('over')};d.ondragleave=()=>d.classList.remove('over');
    d.ondrop=e=>{e.preventDefault();d.classList.remove('over');const from=e.dataTransfer.getData('text/hush-tab');if(!from||from==t.id)return;
      const a=tabs.findIndex(x=>x.id==from),moved=tabs.splice(a,1)[0];tabs.splice(tabs.findIndex(x=>x.id==t.id),0,moved);draw();saveSession()};
    box.append(d)});
  $('#ws').textContent=curWs()[0].toUpperCase();$('#ws').title='Workspace: '+curWs()+' — click to switch';
  const t=tab(cur), live=t&&t.ws==curWs(), h=live?hostOf(t.url):'';document.body.classList.toggle('tor',!!(live&&t.tor&&!panel));
  // Domain-only address bar (Settings › Show full address to turn off): the site's name is what matters — look-alike tricks stand out.
  if(document.activeElement!==$('#bar')) $('#bar').value=panel||!live?'':(pref('full_url')!='off'||!/^https:/.test(t.url)?t.url:(t.tor?'':'')+hostOf(t.url).replace(/^www\./,''));
  applyToolbar();
  const showHome=!live&&!panel;if(showHome&&$('#home').hidden!==false||showHome&&!$('#home').firstChild)renderHome();$('#home').hidden=!showHome;$('#home').style.display=showHome?'block':'none';
  $('#panel').hidden=!panel;
  for(const id of ['back','fwd','reload','pick','star','read','listen','boostb','snap']) $('#'+id).disabled=!live||!!panel;
  $('#lock').style.visibility=live&&!panel&&t.url.startsWith('https:')?'visible':'hidden';
  const off=allow.has(h);$('#shield').classList.toggle('off',off);$('#shield').disabled=!h||!!panel;
  $('#shield').title=(off?'Shield off':'Shield on')+(h?' for '+h:'')+' — click for site settings';
  const n=counts[cur]||0;$('#cnt').textContent=n>99?'99+':n;$('#cnt').style.display=n&&live&&state.settings.counter!==false?'grid':'none';
  let a=0;try{a=HX.dl.active()}catch(e){}$('#dlcnt').textContent=a;$('#dlcnt').style.display=a?'grid':'none';
  if($('#home').style.display!='none')loadStats();
  railState();
}
async function openTab(v,o={}){if(o.tor&&!await torReady())return null;   // never fall back to a normal connection
  closePanel(true);newPending=false;if(!o.background&&!o.quiet)maybeFloat(cur,null);
  const id=await inv('open_tab',{input:v,private:!!(o.priv||o.tor),tor:!!o.tor,space:spaceOf(o.ws||curWs())});tabs.push({id,url:'',priv:!!(o.priv||o.tor),tor:!!o.tor,ws:o.ws||curWs(),zoom:+pref('zoom')/100,last:Date.now()});
  if(pref('zoom')!='100')inv('set_zoom',{factor:+pref('zoom')/100,tab:id}).catch(()=>{});
  if(!o.background){cur=id}draw();layout();sync();if(!o.quiet)peek();return id}
async function wake(t){const id=await inv('open_tab',{input:t.url,private:t.priv,tor:!!t.tor,space:spaceOf(t.ws)});const old=t.id;t.id=id;t.sleeping=false;if(cur==old)cur=id;return id}
function select(id){closePanel(true);const t=tab(id);if(!t)return;maybeFloat(cur,id);t.last=Date.now();if(t.sleeping){wake(t).then(nid=>{cur=nid;draw();sync()});return}if(t.ws!=curWs()){state.settings.ui.ws=t.ws;inv('set_setting',{key:'ui.ws',value:t.ws})}
  cur=id;if(bgMedia==id){bgMedia=null}npDraw();if(split==id||splitMore.includes(id)){split=null;splitMore=[];inv('set_split',{label:null})}inv('switch_tab',{label:id});draw();sync()}
const closedStack=[];
async function closeTab(id,quiet){if(bgMedia==id){bgMedia=null;npDraw()}if(floating==id){floating=null;await inv('float_close',{stop:true}).catch(()=>{})}{const c=tab(id);if(c&&c.url&&!c.priv){closedStack.push({url:c.url,ws:c.ws});if(closedStack.length>25)closedStack.shift();if(!quiet&&/^https?:/.test(c.url))setTimeout(()=>toast('Tab closed',['Undo · Ctrl+Shift+T',()=>shortcut('shift+t')]),0)}}const next=await inv('close_tab',{label:id});tabs=tabs.filter(t=>t.id!=id);delete counts[id];if(split==id){split=null;splitMore=[]}splitMore=splitMore.filter(x=>x!=id);
  const t=tab(next);cur=t&&t.ws==curWs()?next:(inWs().at(-1)?.id??null);if(cur&&cur!=next)inv('switch_tab',{label:cur});
  draw();layout();sync();saveSession();if(!quiet&&tabs.length)peek()}
function cycle(d){const w=inWs();if(w.length<2)return;const i=w.findIndex(t=>t.id==cur);select(w[(i+d+w.length)%w.length].id);peek()}
// Split view: up to 4 tabs. The first pick sits beside the current tab; the 3rd and 4th go underneath (2×2 grid).
let splitMore=[];
// Split layout + keep awake + Scenes (saved sets of split tabs, reopened in one go).
function splitModeSync(){inv('set_split_mode',{mode:pref('split_mode')=='spot'?'spot':'grid',awake:pref('split_awake')!='false'}).catch(()=>{})}
const scenes=()=>{try{return JSON.parse(pref('scenes')||'[]')}catch(e){return[]}};
async function sceneSave(){const urls=[cur,split,...splitMore].filter(Boolean).map(tab).filter(t=>t&&!t.priv&&!t.tor).map(t=>t.url).filter(u=>/^https?:/.test(u||''));if(urls.length<2)return toast(tab(cur)?.priv||tab(split)?.priv?'Private and Tor tabs aren’t saved in scenes':'Open a split view first');
  const name=(prompt('Name this scene',urls.map(u=>hostOf(u).replace(/^www\./,'')).join(' + '))||'').trim().slice(0,40);if(!name)return;
  const l=scenes().filter(x=>x.name!=name);l.unshift({name,urls,mode:pref('split_mode')||'grid'});await setPref('scenes',JSON.stringify(l.slice(0,12)));toast('Scene saved')}
async function sceneOpen(sc){if(split){split=null;splitMore=[];await inv('set_split',{label:null})}if(sc.mode)await setPref('split_mode',sc.mode);
  const ids=[];for(const u of sc.urls.slice(0,4))ids.push(await openTab(u,{background:ids.length>0,quiet:true}));
  cur=ids[0];await inv('switch_tab',{label:cur});if(ids[1]){split=ids[1];await inv('set_split',{label:split});splitMore=ids.slice(2);if(splitMore.length)await inv('set_split_more',{labels:splitMore})}
  splitModeSync();draw();sync();toast('Scene: '+sc.name)}
function toggleSplit(id){if(id==cur)return toast('Pick a different tab to split with');
  if(split&&split!=id){if(splitMore.includes(id))splitMore=splitMore.filter(x=>x!=id);else if(splitMore.length<2)splitMore.push(id);else return toast('Split view holds up to 4 tabs');
    inv('set_split_more',{labels:splitMore});toast(splitMore.length+2+' tabs side by side');draw();return}
  split=split==id?null:id;if(!split)splitMore=[];inv('set_split',{label:split});toast(split?'Split view — shift-click more tabs to add (up to 4), or this one again to close':'Split view closed');draw()}
function go(v){v=v.trim();if(!v)return;if(/^!h(ome|ush)?$/i.test(v)){closePanel(true);newTab(false);return}closePanel(true);if(newPending||!tab(cur)||tab(cur).ws!=curWs()){openTab(v,{priv:newPending=='priv'})}else inv('navigate',{input:v});newPending=false;$('#bar').blur()}
function newTab(priv){newPending=priv?'priv':true;$('#bar').value='';$('#bar').placeholder=priv?'New private tab — nothing is saved':'New tab — search or enter address';$('#bar').focus()}
let saveT;function saveSession(){if(pref('restore')!='on')return;clearTimeout(saveT);saveT=setTimeout(()=>
  inv('session_save',{tabs:tabs.filter(t=>!t.priv&&t.url.startsWith('https://')).map(t=>({url:t.url,ws:t.ess?'★'+t.ws:t.ws}))}).catch(()=>{}),800)}

// ---------- address bar + suggestions ----------
let sugSel=0, sugItems=[];
$('#bar').addEventListener('focus',()=>{const t=tab(cur);if(t&&/^https?:/.test(t.url)&&!panel&&!peeking){$('#bar').value=t.url;setTimeout(()=>$('#bar').select(),0)}});
$('#bar').addEventListener('keydown',e=>{
  if(panel=='suggest'&&(e.key=='ArrowDown'||e.key=='ArrowUp')){e.preventDefault();sugSel=(sugSel+(e.key=='ArrowDown'?1:-1)+sugItems.length)%sugItems.length;renderSuggest(true);return}
  if(e.key=='Enter'){const it=panel=='suggest'&&sugItems[sugSel];it?runItem(it):go(e.target.value)}
  if(e.key=='Escape'){newPending=false;closePanel();e.target.blur();draw()}});
$('#bar').addEventListener('input',e=>{const v=e.target.value.trim();if(!v){if(panel=='suggest')closePanel();return}openPanel('suggest')});
$('#bar').addEventListener('focus',e=>e.target.select());
$('#bar').addEventListener('blur',()=>setTimeout(()=>{if(!newPending)$('#bar').placeholder='Search or enter address';if(panel=='suggest'&&document.activeElement!==$('#bar'))closePanel();draw()},150));
async function renderSuggest(keep){
  const q=$('#bar').value.trim();if(!q)return;
  if(!keep){const looksUrl=/^\S+\.\S+$/.test(q)||/^https?:/.test(q);
    sugItems=[{kind:'go',title:looksUrl?'Go to '+q:'Search for “'+q+'”',url:q,icon:looksUrl?'→':'⌕'}];
    const lq=q.toLowerCase();tabs.filter(t=>(t.url+' '+(t.title||'')).toLowerCase().includes(lq)).slice(0,3).forEach(t=>sugItems.push({kind:'tab',title:t.title||hostOf(t.url),url:t.url,id:t.id,icon:'⇥',note:'Switch to tab'}));
    try{(await inv('suggest',{q})).forEach(x=>sugItems.push({kind:'url',title:x.title||hostOf(x.url),url:x.url,icon:x.kind=='bookmark'?'★':'↺',note:x.kind=='bookmark'?'Bookmark':'History'}))}catch(e){}
    sugSel=0;if($('#bar').value.trim()!==q||panel!='suggest')return}
  $('#panel').innerHTML=`<div class=res>${sugItems.map((x,i)=>`<button data-i=${i} class="${i==sugSel?'sel':''}"><i>${esc(x.icon||'•')}</i><span>${esc(x.title)}</span><small>${esc(x.note||'')}</small></button>`).join('')}</div>`;
  $('#panel').querySelectorAll('[data-i]').forEach(b=>b.onmousedown=e=>{e.preventDefault();runItem(sugItems[b.dataset.i])});
}
function runItem(x){if(x.kind=='go')go(x.url);else if(x.kind=='tab')select(x.id);else if(x.kind=='url')go(x.url);else if(x.run)x.run()}

// ---------- buttons ----------
$('#new').onclick=()=>newTab(false);$('#new').oncontextmenu=e=>{e.preventDefault();newTab(true)};$('#new').title='New tab (Ctrl+T) · Right-click: private tab (Ctrl+Shift+N)';
$('#ws').onclick=()=>openPanel('ws');
$('#back').onclick=()=>inv('nav',{action:'back'});$('#fwd').onclick=()=>inv('nav',{action:'fwd'});$('#reload').onclick=()=>inv('nav',{action:'reload'});
$('#shield').onclick=e=>{e.preventDefault();if(hostOf(tab(cur)?.url))panel=='site'?closePanel():openPanel('site')};
$('#read').onclick=()=>inv('page_action',{action:'reader'});
$('#pick').onclick=()=>{inv('start_picker');toast('Click an element to block it · Esc to cancel')};
$('#star').onclick=async()=>{const t=tab(cur);if(!t)return;try{await inv('bookmark_add',{title:t.title||hostOf(t.url),url:t.url});toast('Bookmarked');loadState()}catch(e){toast(String(e))}};
$('#dls').onclick=()=>panel=='downloads'?closePanel():openPanel('downloads');
$('#gear').onclick=()=>panel=='settings'?closePanel():openPanel('settings');
// Mouse wheel / two-finger swipe over the tab bar flips through tabs.
// (Scrolling the tab bar now scrolls its list; flip tabs with Ctrl+Tab or Ctrl+1–9.)

// ---------- find in page ----------
function findMode(on){findOn=on;$('#pill').classList.toggle('finding',on);if(on){$('#findq').value='';$('#findn').textContent='';$('#findq').focus()}else{inv('page_action',{action:'find-clear'}).catch(()=>{});draw()}}
$('#findq').addEventListener('keydown',e=>{if(e.key=='Escape'){e.preventDefault();findMode(false)}
  else if(e.key=='Enter'){const q=e.target.value;if(q)inv('page_action',{action:e.shiftKey?'find-back':'find',arg:q});$('#findn').textContent=e.shiftKey?'↑':'↓'}});
$('#findp').onclick=()=>{const q=$('#findq').value;if(q)inv('page_action',{action:'find-back',arg:q})};$('#findx').onclick=()=>findMode(false);

// ---------- shortcuts (chrome focused: keydown; page focused: native 'shortcut' event from Rust) ----------
// ---------- Keyboard shortcuts: ONE table drives the keys, the shortcuts sheet (Ctrl+/) and the hints in Ctrl+K ----------
// Standard browser keys stay where every browser has them; Hush's own features are Ctrl+Shift + their first letter.
const curT=()=>tab(cur);
const KEYS=[
  ['Tabs','t','New tab',()=>newTab(false)],['Tabs','shift+n','New private tab',()=>newTab(true)],['Tabs','w','Close tab',()=>cur&&closeTab(cur)],
  ['Tabs','shift+t','Reopen closed tab',()=>{const c=closedStack.pop();if(c)openTab(c.url,{ws:wsList().includes(c.ws)?c.ws:curWs()});else toast('No recently closed tabs')}],
  ['Tabs','tab','Next tab',()=>cycle(1)],['Tabs','shift+tab','Previous tab',()=>cycle(-1)],
  ['Tabs','1','Go to tab by number (1–8)',null],['Tabs','9','Last tab',null],
  ['Tabs','\\','Split screen with the last tab',()=>{const o=inWs().filter(t=>t.id!=cur).at(-1);if(split)toggleSplit(split);else if(o)toggleSplit(o.id)}],
  ['Tabs','m','Mute / unmute tab',()=>{const t=curT();if(t){t.muted=!t.muted;inv('set_muted',{tab:t.id,muted:t.muted});toast(t.muted?'Tab muted':'Tab unmuted');railState()}}],
  ['Tabs','b','Show / hide the tab bar',()=>{if(tabsPinned()){toast('The tab bar is always shown — change it in Settings');return}revealed?reveal(false):peek()}],
  ['Page','l','Address bar',()=>{closePanel();$('#bar').focus()}],['Page','k','Command bar — find anything',()=>panel=='pal'?closePanel():openPanel('pal')],
  ['Page','f','Find in page',()=>{if(curT())findMode(true)}],['Page','g','Find next',()=>{if(!curT())return;if(findOn&&$('#findq').value)inv('page_action',{action:'find',arg:$('#findq').value});else findMode(true)}],
  ['Page','shift+g','Find previous',()=>{if(!curT())return;if(findOn&&$('#findq').value)inv('page_action',{action:'find-prev',arg:$('#findq').value}).catch(()=>inv('page_action',{action:'find',arg:$('#findq').value}));else findMode(true)}],
  ['Page','e','Reader view',()=>{if(curT())inv('page_action',{action:'reader'})}],['Page','p','Print / save as PDF',()=>{if(curT())inv('page_action',{action:'print'})}],
  ['Page','+','Zoom in',null],['Page','-','Zoom out',null],['Page','0','Reset zoom',null],['Page','d','Bookmark this page',()=>$('#star').click()],
  ['Page','f11','Full screen',()=>inv('toggle_fullscreen')],
  ['Hush','shift+a','AI assistant',()=>toggleDock('ai')],['Hush','shift+m','Murmur — messages',()=>toggleDock('murmur')],['Hush','shift+e','Echo — social',()=>toggleDock('echo')],
  ['Hush','shift+h','Hub — show / hide the side panel',()=>dockTab?closeDock():openDock('murmur')],['Hush','shift+o','Open this page in Tor (onion)',()=>torTab()],
  ['Hush','shift+s','Screenshot the whole page',()=>{if(curT())snapshot(true)}],['Hush','shift+r','Read the page aloud',()=>{if(curT())listenToggle()}],
  ['Hush','shift+x','Panic — close private & Tor tabs, lock messages',()=>panic()],
  ['Open','h','History',()=>panel=='history'?closePanel():openPanel('history')],['Open','j','Downloads',()=>$('#dls').click()],['Open','shift+y','Game day',()=>panel=='gameday'?closePanel():openPanel('gameday')],['Open','shift+l','Vault (passwords)',()=>panel=='vault'?closePanel():openPanel('vault')],
  ['Open','shift+b','Bookmarks',()=>panel=='bookmarks'?closePanel():openPanel('bookmarks')],['Open',',','Settings',()=>$('#gear').click()],
  ['Open','/','Keyboard shortcuts',()=>panel=='keys'?closePanel():openPanel('keys')],
];
const keyLabel=k=>k=='f11'?'F11':['Ctrl',...k.split('+').map(x=>x=='shift'?'Shift':x=='tab'?'Tab':x=='\\'?'\\':x.length==1?x.toUpperCase():x)].join('+');
const keyFor=label=>{const e=KEYS.find(x=>x[2]==label);return e?keyLabel(e[1]):''};
function shortcut(k){
  if(k=='shift+space')k='shift+a';   // old key for the assistant still works
  if(/^[1-9]$/.test(k)){const w=inWs();const t=k=='9'?w.at(-1):w[+k-1];if(t){select(t.id);peek()}return}
  if(k=='+'||k=='-'||k=='0'){const t=curT();if(!t)return;t.zoom=k=='0'?1:Math.round(Math.min(3,Math.max(.3,(t.zoom||1)+(k=='+'?.1:-.1)))*10)/10;
    inv('set_zoom',{factor:t.zoom});toast('Zoom '+Math.round(t.zoom*100)+'%');return}
  const e=KEYS.find(x=>x[1]==k);if(e&&e[3])e[3]();
}
addEventListener('keydown',e=>{const m=e.ctrlKey||e.metaKey,k=e.key.toLowerCase();
  if(e.key=='F11'){e.preventDefault();shortcut('f11');return}
  if(e.key=='Escape'){if(peeking)peekClose();else if(panel)closePanel();return}
  if(e.altKey&&!m){if(e.key=='ArrowLeft')inv('nav',{action:'back'});else if(e.key=='ArrowRight')inv('nav',{action:'fwd'});return}
  if(!m)return;
  if(k=='r'){e.preventDefault();cur&&inv('nav',{action:'reload'});return}
  const base=e.key=='Tab'?'tab':e.key=='='?'+':e.code=='Space'?'space':e.code=='Slash'?'/':k, name=(e.shiftKey&&base!='+'?'shift+':'')+base;
  if(/^[0-9]$/.test(base)||base=='+'||base=='-'||KEYS.some(x=>x[1]==name)||name=='shift+space'){e.preventDefault();shortcut(/^[0-9+-]$/.test(base)?base:name)}});
T.event.listen('shortcut',({payload:p})=>shortcut(p.key));

// ---------- events from Rust ----------
const listHas=(k,h)=>(pref(k)||'').split(',').filter(Boolean).some(x=>h==x||h.endsWith('.'+x));
const torSite=h=>listHas('tor_sites',h.replace(/^www\./,'')),jsSite=h=>listHas('js_allow',h.replace(/^www\./,''));
async function toggleList(k,site){const l=(pref(k)||'').split(',').filter(Boolean);await setPref(k,(l.includes(site)?l.filter(x=>x!=site):[...l,site]).join(','))}
// Groq's key page handed over a new key (harden.js): connect the assistant, close that tab, open the assistant.
T.event.listen('groq-key',({payload:p})=>{if(!confirm('Connect the assistant with the Groq key from this page?'))return;toast('Checking your key through Tor…');HX.ai.connectGroq(p.key).then(()=>{if(tabs.length>1&&tab(p.tab))closeTab(p.tab);toast('✓ '+HX.aiName()+' is ready — powered by Groq');openPanel('ai')}).catch(e=>toast(String(e&&e.message||e)))});
T.event.listen('favicon',({payload:p})=>HX.favSet(p.host,p.data));T.event.listen('popup-blocked',({payload:p})=>{HX.bump('pop');if(p.tab==cur)toast('Blocked a popup ad — you stayed on the page')});
T.event.listen('tab-url',({payload:p})=>{const t=tab(p.tab);if(!t)return;t.url=p.url;
  // Always-through-Tor sites: a normal tab that lands on one is reopened as a Tor tab.
  if(p.state=='started'&&!t.tor&&/^https?:/.test(p.url)&&torSite(hostOf(p.url))){torMove(t,p.url);return}
  if(p.state=='finished'&&t.tor)HX.bump('tor');
  if(p.state=='finished'&&p.tab==cur){const n=HX.tabNote.get(p.url);if(n)toast(''+n.slice(0,90))}
  if(p.state=='finished'){if(!t.priv){const u=p.url;setTimeout(()=>{const x=tab(p.tab);inv('history_add',{url:u,title:(x&&x.url==u&&x.title)||hostOf(u).replace(/^www\./,'')}).catch(()=>{})},1200)}if(!t.priv&&!t.tor&&p.tab==cur)HXBR.seen(p.url,brainA());if(p.tab==cur&&!t.priv&&!t.tor)try{HM.api.togetherNav(p.url)}catch(e){}saveSession()}
  if(p.tab==cur)$('#load').classList.toggle('on',p.state=='started');draw()});
// "Always open through Tor": Rust stops the request before it leaves this PC, then the page opens in a Tor tab instead.
let torMoving='';async function torMove(t,url){if(torMoving==url)return;torMoving=url;setTimeout(()=>torMoving='',4000);
  const fresh=t&&(!t.url||torSite(hostOf(t.url)));const id=await openTab(url,{tor:true,ws:t&&t.ws});if(id){if(fresh)closeTab(t.id,true);toast('Opened through Tor — you set this site to always use Tor')}}
T.event.listen('tor-needed',async({payload:p})=>{$('#load').classList.remove('on');if(peeking)await peekClose();torMove(tab(p.tab),p.url)});
let dangerAsked='';T.event.listen('danger-site',async({payload:p})=>{$('#load').classList.remove('on');if(dangerAsked==p.url)return;dangerAsked=p.url;setTimeout(()=>dangerAsked='',1500);if(peeking)await peekClose();const t=tab(p.tab);
  if(confirm('This site looks dangerous\n\n'+p.host+' is on a list of sites that steal passwords or spread malware. Nothing was loaded from it.\n\nOpen it anyway?')){await inv('danger_allow',{host:p.host});const id=await openTab(p.url,{priv:!!(t&&t.priv&&!t.tor),tor:!!(t&&t.tor),ws:t&&t.ws});if(id&&t&&!t.url)closeTab(t.id,true)}
  else if(t&&!t.url&&tabs.length>1)closeTab(t.id,true)});
T.event.listen('focus-blocked',({payload:p})=>{if(p.tab==cur){$('#load').classList.remove('on');toast('Focus mode: '+hostOf(p.url).replace(/^www\./,'')+' is paused — Ctrl+K → Focus mode to end')}});
// Memory saver: background tabs you haven't opened for a while are closed in the background and reload when you click them.
setInterval(async()=>{const m=+pref('memory_saver');if(!m)return;const cutoff=Date.now()-m*60000;
  for(const t of tabs)if(t.id!=cur&&t.id!=split&&!splitMore.includes(t.id)&&!t.sleeping&&!t.awake&&!t.audio&&(t.last||Date.now())<cutoff&&t.url){t.sleeping=true;await inv('close_tab',{label:t.id}).catch(()=>{});draw()}},60000);
const seenBlk={};
T.event.listen('blocked',({payload:p})=>{const prev=seenBlk[p.tab]||0,d=p.count>=prev?p.count-prev:p.count;seenBlk[p.tab]=p.count;const t=tab(p.tab);if(t&&!t.priv&&d>0)HX.siteHit(hostOf(t.url).replace(/^www\./,''),d);counts[p.tab]=p.count;if(p.tab==cur)draw()});
T.event.listen('https-failed',({payload:p})=>{if(p.tab==cur){$('#load').classList.remove('on');toast(hostOf(p.url)+' has no secure version')}});
T.event.listen('download',({payload:p})=>{const t=tab(p.tab);HX.dl.event(t&&(t.priv||t.tor)?{...p,priv:true}:p);draw()});

// ---------- panels ----------
let pdfFile=null;function openPdfFile(d){pdfFile=d;openPanel('pdf')}
const brainA=()=>({on:()=>pref('brain')==='on',blocked:()=>String(pref('brain_skip')||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean),current:()=>{const t=tab(cur);return t?{url:t.url,priv:t.priv,tor:!!t.tor}:null},
  read:async()=>{const f=JSON.parse(await inv('page_query',{q:'forms'})||'{}');const x=await inv('page_query',{q:'text'});const i=x.indexOf('\n\n');return{hasPassword:!!f.has,title:i>0?x.slice(0,i):'',text:i>0?x.slice(i+2):x}}});
const RENDER={devices:()=>{const p=$('#panel'),o=HX.otherDevices();p.innerHTML=`<h2>On my other device ${closeBtn}</h2>`+(o?`<p style="color:var(--mute);margin:-8px 0 12px">Your ${o.name}, updated ${new Date(o.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}</p>`+o.tabs.map(t=>`<div class=item data-u="${esc(t.u)}" style="cursor:pointer;padding:9px 4px;border-bottom:1px solid var(--line)"><b style="display:block;font-weight:600">${esc(t.n||hostOf(t.u))}</b><small style="color:var(--mute)">${esc(hostOf(t.u))}</small></div>`).join(''):'<div class=empty>Nothing yet. Link your phone in Murmur (Your Hush ID → Link another device) and its open tabs show up here.</div>');p.querySelectorAll('[data-u]').forEach(e=>e.onclick=()=>{closePanel();openTab(e.dataset.u)});wire(p)},memory:()=>{const p=$('#panel');p.innerHTML='<div id=brh></div>';HXBR.open($('#brh'),{pref,setPref,toast,open:u=>{closePanel();openTab(u)},close:()=>closePanel(),aiName:HX.aiName(),ask:HX.ai.on()&&HX.ai.status()=='ready'?(pr,on)=>HX.ai.ask(pr,on,300):null})},gameday:()=>{const p=$('#panel');p.innerHTML='<div id=gdh></div>';HXGD.open($('#gdh'),{inv,pref,setPref,toast,open:u=>{closePanel();openTab(u)},close:()=>closePanel()})},policy:()=>{const p=$('#panel');p.innerHTML='<div id=pah></div>';const t=tab(cur),h=t&&/^https?:/.test(t.url)?hostOf(t.url).replace(/^www\./,''):'';
    HXPA.open($('#pah'),{host:h,close:()=>closePanel(),open:u=>{closePanel();openTab(u)},ask:HX.ai.on()&&HX.ai.status()=='ready'?(pr,on)=>HX.ai.ask(pr,on,260):null,
      getPolicy:async()=>{const q=JSON.parse(await inv('page_query',{q:'policy'})||'{}');if(q.self){return{url:q.url,text:await inv('page_query',{q:'text'})}}
        if(!q.url)return null;if(t&&t.tor)return{err:'Privacy checks read the policy straight from the site, so they are off in Tor tabs. Open the policy page here and run the check on it.'};return{url:q.url,text:await inv('fetch_text',{url:q.url})}}})},pdf:()=>{const p=$('#panel'),d=pdfFile;p.innerHTML='<div id=pvh style="position:relative;height:calc(100vh - var(--bar-h,46px) - 28px);margin:-6px"></div>';
    inv('download_read',{path:d.path}).then(buf=>HXPDF.open($('#pvh'),{data:buf,name:d.name||'Document.pdf',close:()=>closePanel(),toast,save:()=>inv('download_reveal',{path:d.path}).catch(()=>{}),
      summarize:t=>{window.__pdfText=t;window.__aiRun='sumdoc';closePanel();closeDock();openDock('ai')}})).catch(e=>{toast('Couldn’t open it here');closePanel();inv('download_open',{path:d.path}).catch(()=>{})})},vault:()=>{const p=$('#panel');p.innerHTML='<div id=vxh></div>';const t=tab(cur),h=t&&/^https?:/.test(t.url)&&!t.priv?hostOf(t.url).replace(/^www\./,''):'';
    HXVUI.open($('#vxh'),{host:h,readForm:h?()=>inv('page_query',{q:'forms'}):null,fill:(it,h)=>inv('page_action',{action:'fill',arg:JSON.stringify({u:it.user,p:it.pass,h})}),copy:s=>inv('copy_secret',{text:s}).catch(()=>navigator.clipboard.writeText(s).catch(()=>{})),
      toast,range:x=>inv('pwned_range',{prefix:x}),openUrl:u=>{closePanel();openTab(u)},close:()=>closePanel(),bookmarks:async items=>{const n=await inv('import_bookmarks',{items});await loadState();return n}})},privacy:()=>{const p=$('#panel');p.innerHTML=`<h2>Privacy report ${closeBtn}</h2><div id=pvb></div>`;HX.privacyReport($('#pvb'),{});wire(p)},ai:()=>HX.assistant($('#panel'),{pageText:()=>inv('page_text')}),bookmarks:()=>renderBookmarks(),ext:()=>renderExt(),reading:()=>renderReading(),focus:()=>renderFocus(),about:()=>renderAbout(),send:()=>renderSend(),settings:()=>renderSettings(),downloads:()=>renderDownloads(),suggest:()=>renderSuggest(),pal:()=>renderPalette(),
  history:()=>renderHistory(),site:()=>renderSite(),ws:()=>renderWs(),
  boost:()=>{const p=$('#panel'),t=tab(cur),h=t?HX.host(t.url):'';if(!h){closePanel();return}p.innerHTML=`<h2>Boosts · ${esc(h)} ${closeBtn}</h2><div id=bx></div>`;
    HX.boost($('#bx'),h,()=>inv('nav',{action:'reload'}).catch(()=>{}));wire(p)},
  archive:()=>{const p=$('#panel');p.innerHTML=`<h2>Archived tabs ${closeBtn}</h2><div id=arx></div>`;HX.archivePanel($('#arx'),u=>openTab(u));wire(p)},
  diag:()=>{const p=$('#panel');p.innerHTML=`<h2>Diagnostics ${closeBtn}</h2><p style="color:var(--mute);margin:-8px 0 12px">Recent internal events. A screenshot of this helps fix problems.</p><pre style="white-space:pre-wrap;font:12px ui-monospace,monospace;user-select:text">${esc(DIAG.join('\n')||'Nothing yet — open the tab bar or load a page, then come back.')}</pre>`;wire(p)},
  hub:()=>{},
  keys:()=>{const p=$('#panel'),groups=[...new Set(KEYS.map(x=>x[0]))];
    p.innerHTML=`<div class=keys><div class=keys-h><h2>Keyboard shortcuts</h2><input class=txt id=keys-q placeholder="Search shortcuts" autocomplete=off>${closeBtn}</div>
      <p class=keys-tip>Standard browser keys work as usual. Hush’s own features are <kbd>Ctrl</kbd>+<kbd>Shift</kbd> + their first letter.</p>
      <div id=keys-l>${groups.map(g=>`<section data-g><h3>${g}</h3>${KEYS.filter(x=>x[0]==g).map(x=>`<div class=keys-r data-t="${esc((x[2]+' '+keyLabel(x[1])).toLowerCase())}"><span>${esc(x[2])}</span><span class=keys-k>${keyLabel(x[1]).split('+').map(c=>`<kbd>${esc(c)}</kbd>`).join('')}</span></div>`).join('')}</section>`).join('')}
      <section data-g><h3>Mouse</h3>${[['Back / forward','Alt+←  Alt+→'],['Split with a tab','Shift-click it'],['Close a tab','Middle-click'],['Peek at a link','Shift-click it']].map(([a,b])=>`<div class=keys-r data-t="${esc((a+' '+b).toLowerCase())}"><span>${a}</span><span class=keys-k>${esc(b)}</span></div>`).join('')}</section></div></div>`;
    wire(p);const q=$('#keys-q');q.oninput=()=>{const v=q.value.trim().toLowerCase();p.querySelectorAll('.keys-r').forEach(r=>r.style.display=!v||r.dataset.t.includes(v)?'':'none');
      p.querySelectorAll('section[data-g]').forEach(sc=>sc.style.display=[...sc.querySelectorAll('.keys-r')].some(r=>r.style.display!='none')?'':'none')};setTimeout(()=>q.focus(),40)},
  report:()=>{const p=$('#panel');p.innerHTML='<div id=reportx></div>';HX.reportForm($('#reportx'),{close:()=>closePanel(),site:()=>{const x=tab(cur);return x&&/^https?:/.test(x.url)&&!x.priv?hostOf(x.url):null},
    info:()=>({Hush:'build '+(window.__hushBuild||'?')+' (Windows)',Screen:innerWidth+'×'+innerHeight+' @'+devicePixelRatio+'x',Tor:tabs.some(t=>t.tor)?'Tor tab open':'off','Split screen':split?(2+splitMore.length)+' tabs, '+(pref('split_mode')||'grid'):'off',Tabs:tabs.length,'Legacy tabs':legacyTabs()?'on':'off'}),
    send:async t=>{const dev=HM.api.parseId(HX.devId());if(!dev){toast('Reporting isn’t set up in this build yet');return false}
      if(!(await HM.api.ready())){toast('First, make your free Hush ID — it takes 10 seconds');closePanel();openDock('murmur');return 'setup'}return HM.api.sendTo(dev,t)}})},
  guide:()=>{const p=$('#panel');p.innerHTML='<div id=guidex style="padding:8px 6px"></div>';HUSH_GUIDE.open($('#guidex'),{mobile:false,done:()=>closePanel(),act:a=>{closePanel();
    const m={cmd:'pal',tabs:null,site:'site',settings:'settings',split:null,msgs:'msg',echo:'echo',reading:'reading',gest:'gest',tor:'torinfo',assistant:null}[a];if(a=='assistant'){openDock('ai');return}
    if(m)openPanel(m);else toast(a=='split'?'Shift-click a tab in the side bar to split with it':'Your tabs are in the side bar')}})},
  tour:()=>{closePanel(true);setTimeout(startTour,50)},
  more:()=>{const p=$('#panel'),t=tab(cur),web=!!(t&&t.ws==curWs()&&/^https?:/.test(t.url||'')),go=n=>()=>openPanel(n),click=id=>()=>{closePanel();$('#'+id).click()},
      act=(a,arg)=>()=>{closePanel();inv('page_action',{action:a,arg}).catch(e=>toast(String(e)))},no={dis:!web},marked=web&&state.bookmarks.some(b=>b.url==t.url&&b.folder!='reading');let um=0,ue=0;try{um=HM.unread();ue=EC.unread()}catch(e){}
    p.innerHTML=`<h2>Menu ${closeBtn}</h2><div id=mbox></div><p style="color:var(--mute);margin-top:16px;font-size:12.5px">Choose what shows next to the address bar in <a href=# id=tb-set>Settings › Toolbar</a>. Ctrl+K finds everything by name.</p>`;
    HX.menu($('#mbox'),[
      web&&['This page',[['star',marked?'Bookmarked':'Bookmark','Ctrl+D',click('star'),{dis:!web,on:marked}],['later','Read later','',async()=>{await inv('bookmark_add',{title:t.title||hostOf(t.url),url:t.url,folder:'reading'});await loadState();closePanel();toast('Added to reading list')},no],
        ['reader','Reader view','Ctrl+E',act('reader'),no],['find','Find in page','Ctrl+F',()=>{closePanel();findMode(true)},no],['listen',listening?'Stop reading':'Read aloud','Ctrl+Shift+R',()=>{closePanel();listenToggle()},no],['ai','Summarize','With '+HX.aiName(),()=>runAction('summarize'),no],
        ['shot','Screenshot','Whole page',()=>{closePanel();snapshot(true)},no],['pdf','Print / PDF','Ctrl+P',act('print'),no],['boost','Boosts','Restyle this site',go('boost'),no],['block','Block element','Click to remove',click('pick'),no],
        ['split',split?'Close split view':'Split view','Ctrl+\\',()=>{closePanel();shortcut('\\')},{dis:!web&&!split}],['dev','Send to phone','Through Murmur',()=>{closePanel();if(t.priv)return toast('Open a normal (non-private) page first');HX.syncSendTab(t.url,t.title)},no]]],
      ['Your stuff',[['star','Bookmarks','Ctrl+Shift+B',go('bookmarks')],['hist','History','Ctrl+H',go('history')],['dl','Downloads','Ctrl+J',go('downloads'),{n:HX.dl.active()}],['later','Reading list',state.bookmarks.filter(b=>b.folder=='reading').length+' saved',go('reading')],
        ['vault','Vault','Passwords · Ctrl+Shift+L',go('vault')],['brain','Memory','Search what you’ve read',go('memory')],['ws','Workspaces',curWs(),go('ws')],['arch','Archived tabs','',go('archive')],['dev','On my phone','Tabs open there',go('devices')],['watch','Change watch','Price & text alerts',go('watch')]]],
      ['Private',[['tor','New Tor tab','Ctrl+Shift+O',()=>{closePanel();torTab(true)}],['priv','New private tab','Ctrl+Shift+N',()=>{closePanel();newTab(true)}],web&&['check','Privacy check','Grade this site',go('policy')],['shield','Privacy report','Blocked this week',go('privacy')],['focus','Focus mode',focusLeft()>0?'On':'Pause distractions',go('focus')],['block','Panic','Ctrl+Shift+X',()=>panic()]]],
      ['Hush',[['msg','Murmur','Messages & calls',()=>{closePanel();openDock('murmur')},{n:um}],['echo','Echo','Friends’ posts',()=>{closePanel();openDock('echo')},{n:ue}],['ai',HX.aiName(),'Your assistant',()=>{closePanel();openDock('ai')}],['game','Game day','Scores & picks',go('gameday')]]],
      ['More',[['set','Settings','Ctrl+,',go('settings')],['ext','Extensions','',go('ext')],['keys','Shortcuts','Ctrl+/',go('keys')],['guide','Guide','Every feature',go('guide')],['report','Report a problem','',go('report')],['about','About & updates','',go('about')]]]]);
    $('#tb-set').onclick=e=>{e.preventDefault();openPanel('settings');setTimeout(()=>$('#s-tb')?.scrollIntoView({block:'center'}),50)};wire(p)},
  echo:()=>{const p=$('#panel');p.classList.add('msgp');p.innerHTML='<div id=hmx></div>';EC.open($('#hmx'))},
  msg:()=>{const p=$('#panel');p.classList.add('msgp');p.innerHTML='<div id=hmx></div>';HM.open($('#hmx'))},
  torinfo:()=>{const p=$('#panel');p.innerHTML=`<h2>What is Tor? ${closeBtn}</h2>`+HX.TOR_INFO+`<p style="margin-top:14px"><button class=btn id=ti-go>Open a Tor tab</button></p>`;wire(p);$('#ti-go').onclick=()=>{closePanel();torTab(true)}},
  gest:()=>{const p=$('#panel');p.innerHTML=`<h2>Gestures & quick wheel ${closeBtn}</h2><div id=gx></div>`;HX.gesturePanel($('#gx'));wire(p)},
  watch:()=>{const p=$('#panel');p.innerHTML=`<h2>Change watch ${closeBtn}</h2><div id=wx></div>`;HX.watchPanel($('#wx'),u=>openTab(u));wire(p)},
  shot:()=>{$('#panel').innerHTML='<p style="color:var(--mute);padding:40px;text-align:center">Screenshot editor</p>'}};
// ---------- start page, Listen, Peek, screenshots, auto-archive (shared code in extras.js) ----------
const HX=HushX({torOn:()=>tabs.some(t=>t.tor),alert:(t,x)=>{try{if(Notification.permission==='granted'&&document.visibilityState==='hidden'){new Notification(t,{body:x});return}}catch(e){}toast(t+': '+x)},askNotify:()=>{try{Notification.requestPermission()}catch(e){}},dlOpen:d=>/\.pdf$/i.test(d.path||'')&&pref('pdf_viewer')!='false'?openPdfFile(d):inv('download_open',{path:d.path}).catch(e=>toast(String(e))),dlShow:d=>inv('download_reveal',{path:d.path}).catch(e=>toast(String(e))),inv,pref,setPref,toast,open:u=>openTab(u),state:()=>state,reload:()=>loadState(),mobile:false,act:id=>runAction(id),
  watchPick:()=>{if(!tab(cur))return toast('Open the page you want to watch first');closePanel();inv('start_picker',{mode:'watch'});toast('Click the price or text to watch')},
  zap:()=>{closePanel();inv('start_picker');toast('Click an element to remove it from this site · Esc to cancel')}});
function renderHome(){const el=$('#home');HX.home(el,{top:`<h1 class="wordmark">hush<i class=wm-dot>.</i></h1>${pref('sp_stats')!='off'?'<div class=stats id=stats></div>':''}`,
  bottom:'<p class=hint style="color:var(--mute);font-size:12px">Ctrl+K for everything · Shift-click a link to peek · Ctrl+Shift+S full-page screenshot</p>',after:loadStats})}
let listening=false,lRate=1,lPaused=false;
function listenUI(){$('#lctl').classList.toggle('on',listening);$('#listen').style.display=listening?'none':'';$('#l-rate').textContent=lRate+'×';
  $('#l-pp').innerHTML=lPaused?'<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>':'<svg viewBox="0 0 24 24"><path d="M9 5v14M15 5v14"/></svg>';$('#l-pp').title=lPaused?'Resume':'Pause'}
function listenToggle(){if(listening){inv('page_action',{action:'listen-stop'}).catch(()=>{});listening=false}else{inv('page_action',{action:'listen-start',arg:String(lRate)}).catch(e=>toast(String(e)));listening=true;lPaused=false;toast('Reading aloud — controls are next to the address')}listenUI()}
$('#listen').onclick=listenToggle;$('#l-stop').onclick=listenToggle;
$('#l-pp').onclick=()=>{lPaused=!lPaused;inv('page_action',{action:lPaused?'listen-pause':'listen-resume'});listenUI()};
$('#l-next').onclick=()=>inv('page_action',{action:'listen-next'});$('#l-prev').onclick=()=>inv('page_action',{action:'listen-prev'});
$('#l-rate').onclick=()=>{const R=[1,1.25,1.5,1.75,2,0.75];lRate=R[(R.indexOf(lRate)+1)%R.length];inv('page_action',{action:'listen-rate',arg:String(lRate)});listenUI()};
$('#boostb').onclick=()=>panel=='boost'?closePanel():openPanel('boost');
$('#snap').onclick=e=>snapshot(!e.shiftKey);
function snapshot(full){toast(full?'Capturing the whole page…':'Capturing…');inv('screenshot',{full}).catch(e=>toast(String(e)))}
T.event.listen('screenshot',({payload:p})=>{if(typeof p.data!='string'||!p.data.startsWith('data:image/'))return toast('Couldn’t capture this page');
  const t=tab(cur),name='Hush '+(t?HX.host(t.url):'')+' '+new Date().toISOString().slice(0,16).replace(/[:T]/g,'-');openPanel('shot');
  HX.markup(p.data,{name,save:async d=>{const path=await inv('save_png',{data:d,name:name+'.png'});setTimeout(closePanel,0);return 'Downloads'}});
  const obs=new MutationObserver(()=>{if(!document.querySelector('.hx-shot')){obs.disconnect();if(panel=='shot')closePanel()}});obs.observe(document.body,{childList:true})});
// ---------- Tor tabs: routed through Hush's built-in Tor; their own private profile ----------
async function torReady(){const s=await inv('tor_state');if(s.on)return true;toast('Connecting to Tor… (first time can take ~20 s)');$('#onion').classList.add('on');
  try{await inv('tor_start');toast('Connected to Tor');return true}catch(e){$('#onion').classList.remove('on');toast(String(e));return false}}
async function torTab(blank){const t=tab(cur);
  const u=!blank&&t&&!t.tor&&/^https?:/.test(t.url)?t.url:'https://duckduckgo.com/';await openTab(u,{tor:true})}
async function newIdentity(){try{await inv('tor_new_identity');
  if(tab(cur)?.tor)inv('nav',{action:'reload'});toast('New identity — fresh Tor circuits')}catch(e){toast(String(e))}}
$('#onion').onclick=()=>torTab();$('#torb').style.cursor='help';$('#torb').onclick=e=>{e.preventDefault();openPanel('torinfo')};$('#newid').onclick=newIdentity;
T.event.listen('tor-status',({payload:p})=>{if(p.state=='error')toast(p.msg)});
// ---------- actions (gestures, quick wheel, palette) ----------
function destructMenu(id){const t=tab(id);if(!t)return;openPanel('pal');const p=$('#panel');
  p.innerHTML=`<h2>Self-destruct this tab ${closeBtn}</h2><p style="color:var(--mute);margin:-8px 0 12px">It closes itself — and its history entry is not kept — when the time is up.</p>`+HX.DESTRUCT.map(([l,m])=>`<div class=row style="cursor:pointer" data-m=${m}><div>${l}</div></div>`).join('');
  p.querySelectorAll('[data-m]').forEach(r=>r.onclick=()=>{const m=+r.dataset.m;t.destruct=m?Date.now()+m*60000:0;closePanel();toast(m?'This tab closes in '+r.textContent.trim():'Self-destruct off');railState()});wire(p)}
// Send the page you're on to a Murmur chat.
function sharePick(){const t=tab(cur);if(!t||!/^https?:/.test(t.url))return toast('Open a page first');let list=[];try{list=HM.api.chatList()}catch(e){}
  if(!list.length){closePanel();openDock('murmur');return toast('Set up Murmur and add a friend first')}
  const p=$('#panel');openPanel('pal');p.innerHTML=`<h2>Send to… ${closeBtn}</h2>${list.slice(0,30).map(c=>`<button class=row data-k="${esc(c.key)}" style="width:100%;text-align:left"><div><b>${esc(c.name)}</b></div></button>`).join('')}`;wire(p);
  p.querySelectorAll('[data-k]').forEach(b=>b.onclick=()=>{HM.api.sendTo(b.dataset.k,(t.title&&t.title!=t.url?t.title+'\n':'')+t.url);closePanel();toast('Sent privately through Tor')})}
// Panic: every private and Tor tab closes, Murmur & Echo lock, Tor gets a new identity, and you land on a blank start page.
async function panic(){closePanel(true);try{closeDock()}catch(e){}try{HM.api.lockNow()}catch(e){}
  const gone=tabs.filter(t=>t.priv||t.tor).map(t=>t.id);for(const id of gone)await closeTab(id,true).catch(()=>{});
  inv('tor_new_identity').catch(()=>{});if(!tabs.length||gone.includes(cur))await newTab(false);toast('Panic: private & Tor tabs closed, Murmur locked')}
function runAction(id){const t=tab(cur);const A={memory:()=>openPanel('memory'),gameday:()=>openPanel('gameday'),privacy:()=>{if(tab(cur)&&/^https?:/.test(tab(cur).url))openPanel('policy')},summarize:()=>{window.__aiRun='sum';closeDock();openDock('ai')},vault:()=>openPanel('vault'),panic,back:()=>inv('nav',{action:'back'}),forward:()=>inv('nav',{action:'fwd'}),reload:()=>inv('nav',{action:'reload'}),newtab:()=>newTab(false),
  closetab:()=>cur&&closeTab(cur),reopen:()=>shortcut('shift+t'),nexttab:()=>cycle(1),prevtab:()=>cycle(-1),top:()=>inv('page_action',{action:'scroll-top'}),bottom:()=>inv('page_action',{action:'scroll-bottom'}),
  find:()=>findMode(true),reader:()=>inv('page_action',{action:'reader'}),listen:()=>listenToggle(),screenshot:()=>snapshot(true),tor:()=>torTab(),newid:()=>newIdentity(),bookmark:()=>$('#star').click(),
  copylink:async()=>{if(t)try{await navigator.clipboard.writeText(t.url)}catch(e){}},dark:async()=>{await setPref('force_dark',pref('force_dark')=='true'?'false':'true');applyDarkNow()},
  alltabs:()=>peek(),home:()=>{cur=null;draw();sync()},private:()=>newTab(true),mute:()=>shortcut('m'),boosts:()=>openPanel('boost'),destruct:()=>cur&&destructMenu(cur)};(A[id]||(()=>{}))()}
T.event.listen('gesture',({payload:p})=>{if(p.tab&&p.tab!=cur)return;HX.gesture(p)});
T.event.listen('watch-pick',({payload:p})=>{if(!p.url)return;const wt=tab(p.tab);if(wt&&wt.priv&&!wt.tor)return toast('Private tabs aren’t remembered, so nothing can be watched there');HX.watchAdd({url:p.url,sel:p.sel,text:p.text,tor:!!(wt&&wt.tor)});toast('Watching “'+(p.text||'').slice(0,40)+'” — Settings › Change watch');openPanel('watch')});
setInterval(()=>{HX.destructSweep(tabs,id=>closeTab(id,true));railState()},20000);
HX.dl.drop({pos:{top:'calc(var(--bar-h,46px) + 10px)',right:'16px'},suppress:()=>panel=='downloads',onAll:()=>openPanel('downloads'),over:c=>{if(!c){popHide('dl');return false}if(!overPage())return false;pop({id:'dl',...c});return true}});setInterval(()=>HX.watchSweep(),5*60000);setTimeout(()=>HX.watchSweep(),20000);
// ---------- Floating video: leave a tab that's playing and it keeps playing in a small player you can drag and resize ----------
let floating=null;
// Diagnostics (Ctrl+K → Diagnostics): recent internal events, to help track down problems.
const DIAG=[];T.event.listen('diag',({payload:p})=>{DIAG.unshift(new Date().toLocaleTimeString()+' '+p.what+' '+(p.tab||'')+': '+p.msg);DIAG.length=Math.min(DIAG.length,40)});
T.event.listen('tab-audio',({payload:p})=>{const t=tab(p.tab);if(t)t.audio=p.audio});
// Leaving a tab that's playing: do what Settings says (Ask / Mini player / Keep playing / Stop).
var bgMedia=null,bgPaused=false;
function miniPlayer(id){const [x,y,w]=(pref('float_pos')||'').split(',').map(Number);floating=id;bgMedia=null;npDraw();
  inv('float_tab',{tab:id,...(isFinite(x)&&isFinite(y)&&w>0?{x,y,w}:{})}).catch(()=>{floating=null})}
function mediaChoice(id,c){if(c=='mini')miniPlayer(id);else if(c=='pause'){inv('page_action',{action:'media-pause',tab:id}).catch(()=>{});if(bgMedia==id)bgMedia=null}else{bgMedia=id;bgPaused=false}npDraw()}
function maybeFloat(from,to){if(!from||from==to)return;const t=tab(from);if(!t||!t.audio||t.muted||t.sleeping||floating==from)return;
  const mode=pref('float_video')=='off'?'background':pref('video_leave');
  if(mode!='ask')return mediaChoice(from,mode);
  bgMedia=from;bgPaused=false;npDraw();
  HX.mediaPrompt($('#addr'),hostOf(t.url).replace(/^www\./,''),(c,remember,quiet)=>{if(remember){setPref('video_leave',c);toast('Saved — change it in Settings › Video')}if(!quiet)mediaChoice(from,c)})}
function npDraw(){const t=bgMedia&&tab(bgMedia);$('#np').classList.toggle('on',!!t&&bgMedia!=cur);if(!t)return;
  $('#np-t').textContent='♪ '+hostOf(t.url).replace(/^www\./,'');$('#np-pp').innerHTML=bgPaused?'<svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>':'<svg viewBox="0 0 24 24"><path d="M9 5v14M15 5v14"/></svg>'}
$('#np-t').onclick=()=>{const id=bgMedia;bgMedia=null;npDraw();if(id)select(id)};
$('#np-pp').onclick=()=>{if(!bgMedia)return;bgPaused=!bgPaused;inv('page_action',{action:bgPaused?'media-pause':'media-play',tab:bgMedia});npDraw()};
$('#np-mini').onclick=()=>bgMedia&&miniPlayer(bgMedia);$('#np-x').onclick=()=>{if(bgMedia)inv('page_action',{action:'media-pause',tab:bgMedia});bgMedia=null;npDraw()};
T.event.listen('float-action',({payload:p})=>{if(p.a=='open'){floating=null;select(p.tab)}else if(p.a=='close')floating=null;
  else if(p.a=='moved')setPref('float_pos',[p.x,p.y,p.w].map(Math.round).join(','))});
// ---------- Hush Messenger ----------
HUSH_KEEP.init({get:n=>inv('secret_get',{name:n}),set:(n,v)=>inv('secret_set',{name:n,value:v}),del:n=>inv('secret_del',{name:n})}).then(r=>{if(r)location.reload()});
const HM=HushMsg({torOn:()=>tabs.some(t=>t.tor),ai:{ready:()=>HX.ai.status()=='ready',ask:(p,on)=>HX.ai.ask(p,on,200)},inv,secret:{get:n=>inv('secret_get',{name:n}),set:(n,v)=>inv('secret_set',{name:n,value:v}),del:n=>inv('secret_del',{name:n})},invRaw:(c,d,h)=>T.core.invoke(c,d,{headers:h}),listen:(e,f)=>T.event.listen(e,f),toast,mobile:false,open:u=>{closePanel();openTab(u)},page:()=>{const t=tab(cur);return t&&/^https?:/.test(t.url)&&!t.priv?{url:t.url}:null},
  banner:m=>msgBanner(m),calling:on=>{calling=on;sync();if(on)inv('attention').catch(()=>{})},badge:n=>{for(const id of ['#msgcnt','#dmc']){$(id).textContent=n>99?'99+':n;$(id).style.display=n?'grid':'none'}},qr:s=>{try{return hushQR.svg(s)}catch(e){return ''}},close:()=>{closePanel();closeDock()},
  media:(a,v)=>inv('page_action',{action:'media-'+a,arg:v==null?undefined:String(v)}).catch(()=>{}),
  scrollGet:async()=>parseFloat(await inv('page_query',{q:'scroll'})),scroll:f=>inv('page_action',{action:'scroll-frac',arg:String(f)}).catch(()=>{}),
  togetherBar:(st,cb)=>{const e=$('#tog');if(!st){e.classList.remove('on');e.textContent='';return}e.innerHTML='';const t=document.createElement('span');t.textContent=st.title;e.append(t);
    for(const [l,a] of st.items){const b=document.createElement('button');const ic=l.split(' ')[0];b.textContent=a=='go'?'':ic;b.title=l.slice(ic.length+1)||l;b.setAttribute('aria-label',b.title);b.onclick=()=>cb(a);e.append(b)}e.classList.add('on')}});
HX.syncTabsSource(()=>tabs.filter(t=>!t.priv).map(t=>({u:t.url,n:t.title})));HX.syncInit(HM);
HXVA.init({tab:()=>{const t=tab(cur);return overPage()&&t&&/^https?:/.test(t.url)?{id:t.id,url:t.url}:null},query:()=>inv('page_query',{q:'forms'}),fill:(it,h)=>inv('page_action',{action:'fill',arg:JSON.stringify({u:it.user,p:it.pass,h})}),
  show:c=>pop(c),hide:id=>popHide(id),open:()=>openPanel('vault'),toast,murmur:HM.api});
// Margin Notes: a chip appears when friends left Echo notes on the page you're on.
function noteDraw(){let n=0;try{const t=tab(cur);if(t&&!t.priv&&/^https?:/.test(t.url))n=EC.notesFor(t.url).length}catch(e){}const b=$('#mnote');b.classList.toggle('on',n>0);b.querySelector('b').textContent=n||''}
$('#mnote').onclick=()=>{window.__ecPage=1;closeDock();openDock('echo')};
// ---------- Hush Hub dock ----------
var dockTab=null;
// ---------- customizable toolbar: pick which buttons sit next to the address bar; the rest live under ⋯ ----------
const TB=[['back','Back'],['fwd','Forward'],['reload','Reload'],['onion','Tor tab'],['msgb','Murmur'],['echob','Echo'],['listen','Listen'],['boostb','Boosts'],['snap','Screenshot'],['read','Reader'],['pick','Block element'],['star','Bookmark'],['dls','Downloads']];
const TB_DEF='listen,boostb,snap,read,pick';
const tbHidden=()=>new Set((state.settings.ui.tb_hide??TB_DEF).split(',').filter(Boolean));
function applyToolbar(){const h=tbHidden();for(const [id] of TB){const e=$('#'+id);if(e)e.classList.toggle('tbhide',h.has(id))}}
$('#more').onclick=()=>panel=='more'?closePanel():openPanel('more');
function openDock(t){HUSH_WELCOME.used(t=='murmur'?'msg':t);if(t=='downloads'||t=='reading'){openPanel(t);return}closePanel(true);
  if(dockTab==t){return}HM.close();EC.close();dockTab=t;$('#dock').classList.add('on');
  document.querySelectorAll('#dockh [data-hub]').forEach(b=>b.classList.toggle('on',b.dataset.hub==t));
  const b=$('#dockb');b.innerHTML='<div id=dockv></div>';layout(true);
  if(t=='ai'){const v=$('#dockv');v.style.height='100%';HX.assistant(v,{pageText:()=>inv('page_text'),pageInfo:()=>{const x=tab(cur);return x&&/^https?:/.test(x.url)&&!x.priv?{host:hostOf(x.url).replace(/^www\./,'')}:null},close:closeDock,run:window.__aiRun});window.__aiRun=null;return}
  if(t=='echo'){if(window.__ecPage){window.__ecPage=0;EC.openPage($('#dockv'))}else EC.open($('#dockv'))}else{HM.open($('#dockv'));if(t=='notes')setTimeout(()=>HM.api.openChat('self'),250)}}
function closeDock(){if(!dockTab)return;HM.close();EC.close();dockTab=null;$('#dock').classList.remove('on');$('#dockb').textContent='';layout(true)}
function toggleDock(t){dockTab==t?closeDock():openDock(t)}
$('#dockh').onclick=e=>{const b=e.target.closest('[data-hub]');if(!b)return;const h=b.dataset.hub;
  if(h=='close')closeDock();else if(h=='pop'){const t=dockTab;closeDock();openPanel(t=='echo'?'echo':'msg')}else openDock(h)};
$('#dockr').onpointerdown=e=>{e.preventDefault();const x0=e.clientX,w0=+pref('dock_w')||380;const mv=m=>{state.settings.ui.dock_w=String(Math.max(300,Math.min(640,w0+(x0-m.clientX))));layout(true)};
  const up=()=>{removeEventListener('pointermove',mv);removeEventListener('pointerup',up);setPref('dock_w',state.settings.ui.dock_w)};addEventListener('pointermove',mv);addEventListener('pointerup',up)};
$('#msgb').onclick=()=>toggleDock('murmur');
// Murmur banner (top right): the newest message; click opens that chat. The taskbar button flashes when Hush isn't in front.
let bnT=0,bnKey=null,bnN=0;
const bnOpen=()=>{if(dockTab!=='murmur')toggleDock('murmur');setTimeout(()=>{try{HM.api.openChat&&HM.api.openChat(bnKey)}catch(e){}},250)};
function msgBanner(m){inv('attention').catch(()=>{});if(overPage()){bnKey=m.key;pop({id:'msg',title:m.name,text:m.text,ini:m.ini||'?',color:m.color,ms:7000,onTap:bnOpen});return}
  const el=$('#msgbn');bnN=(bnKey===m.key&&el.classList.contains('on'))?bnN+1:1;bnKey=m.key;
  el.innerHTML=`<i style="background:${m.color}">${esc(m.ini||'?')}</i><div><b>${esc(m.name)}</b><span>${esc(m.text)}</span></div>${bnN>1?`<em>+${bnN-1}</em>`:''}`;
  el.classList.add('on');clearTimeout(bnT);bnT=setTimeout(()=>el.classList.remove('on'),7000)}
$('#msgbn').onclick=()=>{$('#msgbn').classList.remove('on');bnOpen()};

$('#aib').onclick=()=>toggleDock('ai');
const aiBtn=()=>{try{const n=HX.aiName(),i=(n.trim()[0]||'A').toUpperCase();document.querySelectorAll('.ai-av').forEach(e=>e.textContent=i);$('#aib').title=n+' — AI assistant (Ctrl+Shift+A)'}catch(e){}};addEventListener('hush-ai-name',aiBtn);setTimeout(aiBtn,0);setTimeout(()=>HM.boot(),1500);
const EC=HushEcho({M:HM.api,toast,mobile:false,page:()=>{const t=tab(cur);return t&&/^https?:/.test(t.url)&&!t.priv?{url:t.url}:null},open:u=>{closePanel();openTab(u)},close:()=>{closePanel();closeDock()},openMurmur:pk=>{closePanel(true);closeDock();openDock('murmur');if(pk)setTimeout(()=>HM.api.openChat(pk),300)},
  badge:n=>{for(const id of ['#echocnt','#dec']){$(id).textContent=n>99?'99+':n;$(id).style.display=n?'grid':'none'}}});
$('#echob').onclick=()=>toggleDock('echo');setTimeout(()=>{EC.boot();setInterval(noteDraw,4000)},3000);setTimeout(()=>HX.ai.start(),6000);
function peekUI(u){$('#peekbar').classList.toggle('on',peeking);if(peeking){$('#bar').value=u||'';toast('Peeking — Esc to close')}else draw()}
async function peekClose(){peeking=false;await inv('peek_close').catch(()=>{});peekUI()}
$('#pk-close').onclick=peekClose;
$('#pk-open').onclick=async()=>{const u=$('#bar').value;const id=await inv('peek_expand').catch(()=>null);peeking=false;peekUI();
  if(id){tabs.push({id,url:u,priv:!!peekFrom.priv,tor:!!peekFrom.tor,ws:curWs(),zoom:1,last:Date.now()});cur=id;inv('switch_tab',{label:id});draw();layout();sync();saveSession()}};
// A link opened from a private or Tor tab stays private / inside Tor.
let peekFrom={};
let pkT=[];T.event.listen('peek-request',async({payload:p})=>{const nw=Date.now();pkT=pkT.filter(x=>nw-x<10000);if(pkT.length>=8)return;pkT.push(nw);   // a page can imitate the click: no floods of tabs
  const s=tab(p.tab)||{},as={priv:!!s.priv&&!s.tor,tor:!!s.tor};
  if(p.mode=='tab'){if(await openTab(p.url,{background:true,quiet:true,...as,ws:s.ws}))toast(s.tor?'Opened in a background Tor tab':s.priv?'Opened in a private background tab':'Opened in a background tab');return}
  closePanel(true);try{await inv('peek_open',{url:p.url,private:as.priv,tor:as.tor});peekFrom={priv:!!s.priv,tor:!!s.tor};peeking=true;peekUI(p.url)}catch(e){toast(String(e))}});
// Auto-archive: tabs you haven't opened in a while are closed and kept in Archived tabs (Ctrl+K → Archived tabs).
setInterval(()=>HX.archiveSweep(tabs,cur,id=>{if(id!=split&&!splitMore.includes(id))closeTab(id,true)}),5*60000);
function openPanel(name){const was=panel;panel=name;sync();
  if(name!='suggest')$('#panel').classList.toggle('pal',name=='pal'||name=='ws');else $('#panel').classList.add('pal');
  $('#panel').hidden=false;$('#home').style.display='none';RENDER[name]();draw();if(was!=name)$('#page').scrollTop=0}
function closePanel(silent){if(!panel)return;if(panel=='msg'){HM.close();$('#panel').classList.remove('msgp')}if(panel=='echo'){EC.close();$('#panel').classList.remove('msgp')}panel=null;$('#panel').textContent='';$('#panel').classList.remove('pal');sync();if(!silent)draw()}
const closeBtn='<button class=btn data-close>Done</button>';
function wire(root){HX.a11y(root);root.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>closePanel())}

function renderDownloads(){
  const p=$('#panel');p.innerHTML=`<h2>Downloads ${closeBtn}</h2><div id=dlbox></div>`;HX.dl.list($('#dlbox'),{title:false});
  wire(p);
}

// Command palette (Ctrl+K): actions, tabs, workspaces, bookmarks, history — type to filter, Enter to run.
document.addEventListener('click',e=>{if(e.target.id=='s-arc')ACTIONS()[0][2]()});
// Sleep timer: pause whatever is playing in this tab after a while.
let sleepT=null;function sleepTimer(){const t=tab(cur);if(!t)return toast('Open a video first');const m=prompt('Pause the video in how many minutes? (0 = cancel)',sleepT?'0':'30');if(m==null)return;clearTimeout(sleepT);sleepT=null;
  const n=+m;if(!(n>0))return toast('Sleep timer off');const id=t.id;sleepT=setTimeout(()=>{inv('page_action',{action:'media-pause',tab:id}).catch(()=>{});sleepT=null;toast('Sleep timer: paused')},n*60000);toast('Pausing in '+n+' min')}
// Every shortcut is also a command-bar action (with its keys shown) — unless an action already lists that key.
// A note that's a keyboard shortcut ("Ctrl+Shift+S", or "… · Ctrl+K") shows as key chips.
const noteHTML=n=>{n=String(n||'');const m=n.match(/^(.*?)(?:\s·\s)?((?:Ctrl|Alt|Shift|F\d+)(?:\+[^\s+]+)*)$/);
  if(!m)return `<small>${esc(n)}</small>`;return `<small class=k>${m[1]?`<span style="margin-right:6px">${esc(m[1])}</span>`:''}${m[2].split('+').map(c=>`<kbd>${esc(c)}</kbd>`).join('')}</small>`};
const withKeys=base=>[...KEYS.filter(x=>x[3]&&!base.some(a=>String(a[1]).includes(keyLabel(x[1])))).map(x=>[x[2],keyLabel(x[1]),()=>{closePanel(true);x[3]()}]),...base];
const ACTIONS=()=>withKeys([
  [`Ask ${HX.aiName()}`,'Your AI assistant · Ctrl+Shift+A',()=>{closePanel();openDock('ai')}],[`${HX.aiName()}: summarize this page`,'Your AI assistant',()=>{closePanel();window.__aiRun='sum';closeDock();openDock('ai')}],
  ['Privacy report','What Hush blocked this week',()=>openPanel('privacy')],
  ['Sleep timer for this video','',()=>{closePanel();sleepTimer()}],
  ['Split layout: '+(pref('split_mode')=='spot'?'Spotlight → Grid':'Grid → Spotlight'),'Spotlight: the tab you click gets the big spot',async()=>{closePanel();await setPref('split_mode',pref('split_mode')=='spot'?'grid':'spot');splitModeSync()}],
  ['Keep screen awake in split view: '+(pref('split_awake')!='false'?'on':'off'),'While a split is open',async()=>{closePanel();await setPref('split_awake',pref('split_awake')!='false'?'false':'true');splitModeSync()}],
  ['Save split as a scene','Reopen these tabs side by side later',()=>{closePanel();sceneSave()}],
  ...scenes().map(x=>['Scene: '+x.name,x.urls.length+' tabs · '+(x.mode=='spot'?'Spotlight':'Grid'),()=>{closePanel();sceneOpen(x)}]),
  ['Privacy check: what does this site do with my data?','Reads its privacy policy on this device and grades it',()=>{closePanel();if(tab(cur)&&/^https?:/.test(tab(cur).url))openPanel('policy');else toast('Open a website first')}],
  ['Tabs on my other device','What’s open on your phone, through Murmur',()=>{closePanel();openPanel('devices')}],
  ['Memory: search what I’ve read','Your private second brain — on this device only, off until you turn it on',()=>{closePanel();openPanel('memory')}],
  ['Game day: scores, lines, picks & headlines','Your teams, live games with the betting line, pick’em, news',()=>{closePanel();openPanel('gameday')}],
  ['Vault: passwords & logins','Encrypted on this device · fill, save, generate, import',()=>{closePanel();openPanel('vault')}],
  ['Import from another browser','Bookmarks and saved logins from Chrome, Firefox, Safari…',()=>{closePanel();openPanel('vault');setTimeout(()=>document.querySelector('#vxh [data-v=import]')?.click(),400)}],
  ['Import from Arc','Pinned tabs & folders → bookmarks',async()=>{closePanel();try{const l=await inv('arc_import');let n=0;for(const b of l){try{await inv('bookmark_add',{title:b.title||b.url,url:b.url});n++}catch(e){}}await loadState();toast('Imported '+n+' tabs from Arc as bookmarks')}catch(e){toast(String(e))}}],
  ['Send this page to a friend','Murmur',()=>sharePick()],['Panic: close private & Tor tabs, lock Murmur','Ctrl+Shift+X',()=>panic()],['Note on this page','',()=>tab(cur)&&openPanel('site')],
  ['New tab','Ctrl+T',()=>newTab(false)],['New private tab','Ctrl+Shift+N',()=>newTab(true)],
  ['Find in page','Ctrl+F',()=>{closePanel();tab(cur)&&findMode(true)}],['Reader view','Ctrl+E',()=>{closePanel();tab(cur)&&inv('page_action',{action:'reader'})}],
  ['Split view with last tab','Ctrl+\\',()=>{closePanel();shortcut('\\')}],['Site settings & QR code','',()=>tab(cur)&&openPanel('site')],
  ['Toggle dark mode for websites','',async()=>{await setPref('force_dark',pref('force_dark')=='true'?'false':'true');applyDarkNow();closePanel()}],
  ['Read later','',async()=>{const t=tab(cur);if(!t)return;await inv('bookmark_add',{title:t.title||hostOf(t.url),url:t.url,folder:'reading'});await loadState();closePanel();toast('Added to reading list')}],
  ['Send this page to my phone','Encrypted, through Murmur (link your phone once)',()=>{const t=tab(cur);if(!t||t.priv||!/^https?:/.test(t.url))return toast('Open a normal (non-private) page first');closePanel();HX.syncSendTab(t.url,t.title)}],['Reading list','',()=>openPanel('reading')],['Hush guide & tutorial','Every feature, step by step',()=>openPanel('guide')],['Report a problem','Goes straight to the developer',()=>openPanel('report')],['Take the tour','',()=>openPanel('tour')],['Self-destruct this tab','',()=>cur&&destructMenu(cur)],['Change watch','',()=>openPanel('watch')],['Gestures & quick wheel','',()=>openPanel('gest')],['Diagnostics','',()=>openPanel('diag')],['New Tor tab','Ctrl+Shift+O',()=>{closePanel();torTab(true)}],['Murmur — private messages','Ctrl+Shift+M',()=>openPanel('msg')],['Echo — social','Ctrl+Shift+E',()=>openPanel('echo')],['What is Tor?','',()=>openPanel('torinfo')],['New Tor identity','',()=>{closePanel();newIdentity()}],['Listen to this page','Ctrl+Shift+R',()=>{closePanel();tab(cur)&&listenToggle()}],['Boosts for this site','Ctrl+Shift+A',()=>tab(cur)&&openPanel('boost')],['Screenshot — whole page','Ctrl+Shift+S',()=>{closePanel();tab(cur)&&snapshot(true)}],['Screenshot — visible area','',()=>{closePanel();tab(cur)&&snapshot(false)}],['Archived tabs','',()=>openPanel('archive')],['Customize start page','',()=>{closePanel();renderHome()}],['Save page as PDF / print','Ctrl+P',()=>{closePanel();tab(cur)&&inv('page_action',{action:'print'})}],
  ['Bookmarks','Ctrl+Shift+B',()=>openPanel('bookmarks')],['Reopen closed tab','Ctrl+Shift+T',()=>{closePanel();shortcut('shift+t')}],
  ['Mute / unmute tab','Ctrl+M',()=>{closePanel();shortcut('m')}],['Full screen','F11',()=>{closePanel();shortcut('f11')}],
  ['Zoom in','Ctrl+=',()=>shortcut('+')],['Zoom out','Ctrl+−',()=>shortcut('-')],['Reset zoom','Ctrl+0',()=>shortcut('0')],
  ['Focus mode','',()=>openPanel('focus')],['Extensions','',()=>openPanel('ext')],['Sync tabs, bookmarks & settings to phone (QR)','',()=>openPanel('send')],['About Hush & updates','',()=>openPanel('about')],
  ['History','Ctrl+H',()=>openPanel('history')],['Downloads','Ctrl+J',()=>openPanel('downloads')],['Settings','Ctrl+,',()=>openPanel('settings')],
  ['New workspace…','',()=>openPanel('ws')],['Close tab','Ctrl+W',()=>{closePanel();cur&&closeTab(cur)}],['Clear browsing data','',()=>{closePanel();$('#s-wipe')?.click()||wipe()}],
  ...wsList().filter(w=>w!=curWs()).map(w=>['Switch to workspace: '+w,'',()=>{closePanel();switchWs(w)}]),
]);
let palSel=0,palItems=[];
function renderPalette(){
  const p=$('#panel');p.innerHTML=`<input id=palq placeholder="Type a command, tab, or site…" autocomplete=off spellcheck=false><div class=res id=palr></div>`;
  const q=$('#palq');q.focus();q.oninput=()=>{palSel=0;fillPalette(q.value)};
  q.onkeydown=e=>{if(e.key=='ArrowDown'||e.key=='ArrowUp'){e.preventDefault();palSel=(palSel+(e.key=='ArrowDown'?1:-1)+palItems.length)%palItems.length;paintPalette()}
    else if(e.key=='Enter'&&palItems[palSel]){e.preventDefault();runItem(palItems[palSel])}else if(e.key=='Escape')closePanel()};
  fillPalette('');
}
async function fillPalette(q){const lq=q.toLowerCase().trim(),W=lq.split(/\s+/),m=s=>!lq||W.every(w=>s.toLowerCase().includes(w));
  let items=ACTIONS().filter(a=>m(a[0]+' '+a[1])).sort((a,b)=>lq?(b[0].toLowerCase().startsWith(lq)-a[0].toLowerCase().startsWith(lq))||(m(b[0])-m(a[0])):0).map(a=>({kind:'run',title:a[0],note:a[1],icon:'',run:a[2]}));
  if(lq)try{HM.api.chatList().filter(c=>m(c.name)).slice(0,5).forEach(c=>items.push({kind:'run',title:c.name,note:'Murmur chat',icon:'',run:()=>{closePanel();openDock('murmur');setTimeout(()=>HM.api.openChat(c.key),300)}}))}catch(e){}
  tabs.filter(t=>m(t.url+' '+(t.title||''))).forEach(t=>items.push({kind:'tab',id:t.id,title:t.title||hostOf(t.url)||'New tab',note:(t.ws!=curWs()?t.ws+' · ':'')+'Tab',icon:'⇥'}));
  if(lq){try{(await inv('suggest',{q:lq})).forEach(x=>items.push({kind:'url',url:x.url,title:x.title||hostOf(x.url),note:x.kind=='bookmark'?'Bookmark':'History',icon:x.kind=='bookmark'?'★':'↺'}))}catch(e){}
    items.push({kind:'go',url:q,title:(/^\S+\.\S+$/.test(q)?'Go to ':'Search for ')+q,icon:'→'})}
  if(($('#palq')?.value||'').toLowerCase().trim()!==lq)return;palItems=items.length>14&&lq?[...items.slice(0,13),items.at(-1)]:items.slice(0,14);paintPalette()}
function paintPalette(){const r=$('#palr');if(!r)return;
  r.innerHTML=palItems.map((x,i)=>`<button data-i=${i} class="${i==palSel?'sel':''}"><i>${esc(x.icon)}</i><span>${esc(x.title)}</span>${noteHTML(x.note)}</button>`).join('');
  r.querySelectorAll('[data-i]').forEach(b=>b.onclick=()=>runItem(palItems[b.dataset.i]))}

function renderWs(){const p=$('#panel');
  p.innerHTML=`<h2>Workspaces ${closeBtn}</h2><p style="color:var(--mute);margin:-8px 0 14px">Separate sets of tabs — like “Work” and “Personal”.</p>
  ${wsList().map(w=>`<div class=row><div><b><span class=wsdot style="--c:${wsColor(w)||'transparent'}"></span>${esc(w)}</b><span class=wscol>${WS_COLORS.map(c=>`<button data-col="${c}" data-w="${esc(w)}" class="${(wsColor(w)||'')==c?'on':''}" style="--c:${c||'transparent'}" title="${c?'Color':'No color'}"></button>`).join('')}</span><small>${(n=>n+(n==1?' tab':' tabs'))(tabs.filter(t=>t.ws==w).length)}${w==curWs()?' · current':''}</small></div>
    <div class=acts style="display:flex;gap:6px"><button class="btn${sepWs(w)?' on':''}" data-sep="${esc(w)}" title="Keep this workspace's sign-ins, cookies and storage separate">${sepWs(w)?'Own sign-ins':'Shared sign-ins'}</button>${w!=curWs()?`<button class=btn data-go="${esc(w)}">Switch</button>`:''}${wsList().length>1?`<button class=btn data-rm="${esc(w)}">Remove</button>`:''}</div></div>`).join('')}
  <div class=row><input class=txt id=wsname placeholder="New workspace name" style="margin:0"><button class=btn id=wsadd>Add</button></div>
  <h3>Saved sessions</h3>
  <div class=row><div><b>Save these tabs</b><small>Keep the tabs in ${esc(curWs())} as a set you can reopen any time</small></div><button class=btn id=sessave>Save session</button></div>
  ${sessions().map((x,i)=>`<div class=row><div><b>${esc(x.name)}</b><small>${x.urls.length} tabs · ${esc(x.urls.slice(0,3).map(u=>hostOf(u).replace(/^www\./,'')).join(', '))}${x.urls.length>3?'…':''}</small></div><div style="display:flex;gap:6px"><button class=btn data-sopen="${i}">Open</button><button class=btn data-sdrop="${i}">Delete</button></div></div>`).join('')}
  <style>.wsdot{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--c);margin-right:7px;vertical-align:1px;box-shadow:0 0 0 1px color-mix(in srgb,var(--ink) 15%,transparent)}
  .wscol{display:flex;gap:5px;margin:6px 0 2px}.wscol button{width:16px;height:16px;border-radius:50%;border:1px solid var(--line);background:var(--c);padding:0;cursor:pointer}
  .wscol button[data-col=""]{background:linear-gradient(135deg,transparent 45%,var(--mute) 45%,var(--mute) 55%,transparent 55%)}.wscol button.on{outline:2px solid var(--ink);outline-offset:1px}</style>`;
  p.querySelectorAll('[data-col]').forEach(b=>b.onclick=()=>setWsColor(b.dataset.w,b.dataset.col));
  $('#sessave').onclick=()=>saveSessionAs();
  p.querySelectorAll('[data-sopen]').forEach(b=>b.onclick=()=>{closePanel();openSession(+b.dataset.sopen)});
  p.querySelectorAll('[data-sdrop]').forEach(b=>b.onclick=()=>dropSession(+b.dataset.sdrop));
  p.querySelectorAll('[data-sep]').forEach(b=>b.onclick=async()=>{const w=b.dataset.sep,l=(pref('ws_sep')||'').split('|').filter(Boolean);await setPref('ws_sep',(l.includes(w)?l.filter(x=>x!=w):[...l,w]).join('|'));toast(sepWs(w)?'New tabs in '+w+' get their own sign-ins':'New tabs in '+w+' share sign-ins');renderWs()});
  p.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>{closePanel();switchWs(b.dataset.go)});
  p.querySelectorAll('[data-rm]').forEach(b=>b.onclick=async()=>{if(confirm('Remove “'+b.dataset.rm+'” and close its tabs?')){await removeWs(b.dataset.rm);renderWs()}});
  $('#wsadd').onclick=async()=>{await addWs($('#wsname').value);closePanel()};$('#wsname').onkeydown=e=>{if(e.key=='Enter')$('#wsadd').click()};wire(p)}

async function renderHistory(){const p=$('#panel'),on=pref('history')=='on';
  const list=on?await inv('history_list',{limit:300}).catch(()=>[]):[];
  p.innerHTML=`<h2>History ${closeBtn}</h2>
  ${row('Remember history','Off by default. Kept only on this computer; private tabs are never recorded.',`<button class="sw ${on?'on':''}" id=h-on></button>`)}
  ${on?`<input class=txt id=h-q placeholder="Search history" style="margin:6px 0 10px"><div id=h-list></div><div style="margin-top:14px"><button class=btn id=h-clear>Clear all history</button></div>`:''}`;
  const paint=q=>{const box=$('#h-list');if(!box)return;const lq=(q||'').toLowerCase();let day='';
    box.innerHTML=list.filter(h=>!lq||(h.url+h.title).toLowerCase().includes(lq)).slice(0,200).map(h=>{const d=new Date(h.t*1000).toLocaleDateString(undefined,{weekday:'long',month:'short',day:'numeric'});
      const hd=d!=day?`<h3>${esc(day=d)}</h3>`:'';return hd+`<div class=row style="cursor:pointer" data-u="${esc(h.url)}"><div><b>${esc(h.title||hostOf(h.url))}</b><small>${esc(h.url)}</small></div><small>${new Date(h.t*1000).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})}</small></div>`}).join('')||'<div class=empty>Nothing yet.</div>';
    box.querySelectorAll('[data-u]').forEach(r=>r.onclick=()=>go(r.dataset.u))};
  paint('');if($('#h-q'))$('#h-q').oninput=e=>paint(e.target.value);
  $('#h-on').onclick=async()=>{await setPref('history',on?'off':'on');renderHistory()};
  if($('#h-clear'))$('#h-clear').onclick=async()=>{if(confirm('Clear all history?')){await inv('history_clear');renderHistory()}};wire(p)}

function renderBookmarks(){const p=$('#panel'),list=state.bookmarks.filter(b=>b.folder!='reading');
  p.innerHTML=`<h2>Bookmarks ${closeBtn}</h2><input class=txt id=bm-q placeholder="Search bookmarks" style="margin:0 0 10px"><div id=bm-l></div>`;
  const paint=q=>{q=(q||'').toLowerCase();$('#bm-l').innerHTML=list.filter(b=>!q||(b.title+b.url).toLowerCase().includes(q)).map(b=>`<div class=row><i style="${HX.favStyle(b.url)};width:30px;height:30px;border-radius:9px;display:grid;place-items:center;font:700 14px system-ui;font-style:normal;flex:none;margin-right:10px;border:1px solid transparent">${esc((hostOf(b.url).replace(/^www\./,'')[0]||'?').toUpperCase())}</i><div style="cursor:pointer;flex:1;min-width:0" data-u="${esc(b.url)}"><b>${esc(b.title||hostOf(b.url))}</b><small>${esc(b.url)}</small></div><button class=btn data-rm="${esc(b.url)}">Remove</button></div>`).join('')||'<div class=empty>No bookmarks yet. Ctrl+D saves the page you’re on.</div>';
    $('#bm-l').querySelectorAll('[data-u]').forEach(r=>r.onclick=()=>openTab(r.dataset.u));
    $('#bm-l').querySelectorAll('[data-rm]').forEach(b=>b.onclick=async()=>{await inv('bookmark_remove',{url:b.dataset.rm,reading:false});await loadState();renderBookmarks()})};
  paint('');$('#bm-q').oninput=e=>paint(e.target.value);$('#bm-q').focus();wire(p)}
function renderReading(){const p=$('#panel'),list=state.bookmarks.filter(b=>b.folder=='reading');
  p.innerHTML=`<h2>Reading list ${closeBtn}</h2>`+(list.length?list.map(b=>`<div class=row><div style="cursor:pointer;flex:1" data-u="${esc(b.url)}"><b>${esc(b.title||hostOf(b.url))}</b><small>${esc(b.url)}</small></div><button class=btn data-rm="${esc(b.url)}">Done</button></div>`).join('')
    :'<div class=empty>Nothing saved yet. Ctrl+K → “Read later” adds the page you’re on.<br>Ctrl+P saves a page as PDF for offline reading.</div>');
  p.querySelectorAll('[data-u]').forEach(r=>r.onclick=()=>openTab(r.dataset.u));
  p.querySelectorAll('[data-rm]').forEach(b=>b.onclick=async()=>{await inv('bookmark_remove',{url:b.dataset.rm,reading:true});await loadState();renderReading()});wire(p)}
function focusLeft(){return Math.max(0,+pref('focus_until')-Date.now()/1000)}
function renderFocus(){const p=$('#panel'),left=focusLeft(),sites=pref('focus_sites').split(',').map(x=>x.trim()).filter(Boolean);
  p.innerHTML=`<h2>Focus mode ${closeBtn}</h2>`+(left>0?row('Focus is on',Math.ceil(left/60)+' minutes left · '+sites.length+' sites paused','<button class=btn id=f-end>End now</button>')
    :`<p style="color:var(--mute);margin:-8px 0 12px">Pause distracting sites for a while. Links to them simply won’t open until focus ends.</p><div class=chips>${[25,50,90,180].map(m=>`<button data-min=${m}>${m<60?m+' min':m/60+' h'}</button>`).join('')}</div>`)+
    `<h3>Paused sites</h3>${sites.map(x=>row(esc(x),'',`<button class=btn data-rm="${esc(x)}">Remove</button>`)).join('')}<div class=row><input class=txt id=f-add placeholder="Add a site, e.g. news.com" style="margin:0"><button class=btn id=f-addb>Add</button></div>`;
  p.querySelectorAll('[data-min]').forEach(b=>b.onclick=async()=>{await setPref('focus_until',String(Math.floor(Date.now()/1000)+ +b.dataset.min*60));toast('Focus on for '+b.textContent);renderFocus()});
  if($('#f-end'))$('#f-end').onclick=async()=>{await setPref('focus_until','0');renderFocus()};
  p.querySelectorAll('[data-rm]').forEach(b=>b.onclick=async()=>{await setPref('focus_sites',sites.filter(x=>x!=b.dataset.rm).join(','));renderFocus()});
  $('#f-addb').onclick=async()=>{const v=hostOf('https://'+$('#f-add').value.trim().replace(/^https?:\/\//,'')).replace(/^www\./,'');if(v&&!sites.includes(v)){await setPref('focus_sites',[...sites,v].join(','));renderFocus()}};wire(p)}
// Bookmarks -> phone: a hush:// link in a QR code. The phone's camera opens it in Hush, which asks before importing.
function renderSend(){const p=$('#panel'),r=HX.syncLink(tabs);
  p.innerHTML=`<h2>Sync to phone ${closeBtn}</h2><p style="color:var(--mute);margin:-8px 0 14px">Scan with your phone’s camera and tap the link. Hush on your phone asks before adding anything. It goes straight from this screen to your phone — no account, no server.</p>
    <div class=qr style="width:280px;height:280px">${hushQR.svg(r.link)}</div>
    <p style="color:var(--mute);margin-top:12px;text-align:center">${r.tabs} of ${r.totalTabs} open tabs · ${r.bookmarks} of ${r.totalBookmarks} bookmarks · ${r.settings} settings${r.tabs<r.totalTabs||r.bookmarks<r.totalBookmarks?' (that’s what fits in one code)':''}</p>`;wire(p)}
async function renderAbout(){const p=$('#panel');let info={build:'dev',platform:''};try{info=await inv('app_info')}catch(e){}
  p.innerHTML=`<h2>About Hush ${closeBtn}</h2><div style="text-align:center;margin-bottom:14px"><div style="font:300 48px/1 ui-serif,'Times New Roman',Georgia,serif">hush.</div><small style="color:var(--mute)">Build ${esc(info.build)} · ${esc(info.platform)}</small></div>
  ${row('Updates','<span id=a-up>Check GitHub for a newer build</span>','<button class=btn id=a-chk>Check</button>')}
  <h3>Privacy policy</h3><div class=row style="display:block;line-height:1.6">${HX.privacyHTML()}</div>
  <h3>Open-source licenses</h3><div class=row style="display:block;line-height:1.8;font-size:12px">Hush is free software under the <b>GNU GPL v3</b> (see LICENSE).<br>uBlock Origin scriptlets & filter lists — GPL v3, © Raymond Hill & contributors<br>adblock-rust — MPL 2.0, © Brave Software<br>
   EasyList, EasyPrivacy — GPL v3 / CC BY-SA 3.0<br>Fanboy’s Cookie List — © Fanboy<br>Tauri, wry, tao, webview2-com, windows-rs — MIT / Apache 2.0<br>QR code generator after Project Nayuki — MIT</div>`;
  $('#a-chk').onclick=async()=>{$('#a-up').textContent='Checking…';try{const u=await inv('check_update');if(!u.newer){$('#a-up').textContent=`You’re up to date (latest: ${u.latest})`;return}
    if(!u.exe){$('#a-up').textContent=`Build ${u.latest} is still being built — try again in a few minutes`;return}
    $('#a-up').textContent=`Build ${u.latest} is ready`;const b=$('#a-chk');b.textContent='Update now';
    b.onclick=async()=>{b.disabled=true;$('#a-up').textContent='Downloading… Hush will close and the installer will open';try{await inv('install_update',{url:u.exe})}catch(e){b.disabled=false;$('#a-up').textContent=String(e).includes('Windows')?`Build ${u.latest} is available — rebuild from source to update`:'Couldn’t update: '+String(e)}}}
    catch(e){$('#a-up').textContent=String(e).includes('private')?'Your GitHub repo is private, so Hush can’t see releases — run “git pull” to update':'Couldn’t check right now'}};wire(p)}
const siteKey=h=>{const p=h.split('.');return p.length>2?p.slice(-2).join('.'):h};
const fpOff=h=>pref('fp_off').split(',').filter(Boolean).some(x=>h==x||h.endsWith('.'+x));
// Extensions (desktop): install from a Chrome Web Store link; each extension's popup and settings open as a tab.
async function renderExt(){const p=$('#panel');let list=[];try{list=await inv('extension_list')}catch(e){}
  p.innerHTML=`<h2>Extensions ${closeBtn}</h2><p style="color:var(--mute);margin:-8px 0 12px">Paste a link from the Chrome Web Store (chromewebstore.google.com). Extensions can see the pages you visit, so only add ones you trust. They don’t run in private or Tor tabs.</p>
  <div class=row><input class=txt id=x-url placeholder="https://chromewebstore.google.com/detail/…" style="margin:0"><button class=btn id=x-add>Add</button></div>
  ${list.length?'<div class=row><div><b>Updates</b><small>Extensions don’t update by themselves. This asks Google for the newest version of each one.</small></div><button class=btn id=x-upd>Update all</button></div>':''}
  <div class=chips style="margin:8px 0 4px">${[['Bitwarden','nngceckbapebfimnlniiiahkandclblb'],['Dark Reader','eimadpbcbfnmbkopoojfekhnkhdbieeh'],['SponsorBlock','mnjggcdmjocbbbhaepdhchncahnbgone'],['Return YouTube Dislike','gebbhagfogifgggkldgodflihgfeippi']]
    .map(([n,id])=>`<button data-sugg=${id}>${n}</button>`).join('')}</div>
  ${list.length?list.map(x=>row(`<b>${esc(x.name||x.id)}</b>`,'Version '+esc(x.version||'?'),`<div class=acts style="display:flex;gap:6px">${x.popup?`<button class=btn data-open="chrome-extension://${x.id}/${esc(x.popup)}">Open</button>`:''}${x.options?`<button class=btn data-open="chrome-extension://${x.id}/${esc(x.options)}">Settings</button>`:''}<button class=btn data-rm=${x.id}>Remove</button></div>`)).join('')
    :'<div class=empty>No extensions yet.</div>'}
  <p style="color:var(--mute);font-size:12px;margin-top:10px">New extensions start working in tabs you open after adding them. Restart Hush if one doesn’t appear.</p>`;
  const add=async v=>{if(!v)return;$('#x-add').textContent='Adding…';try{const r=await inv('extension_install',{input:v});toast('Added '+(r.name||'extension'))}catch(e){toast(String(e))}renderExt()};
  $('#x-add').onclick=()=>add($('#x-url').value.trim());$('#x-url').onkeydown=e=>{if(e.key=='Enter')$('#x-add').click()};
  const ub=$('#x-upd');if(ub)ub.onclick=async()=>{ub.disabled=true;ub.textContent='Updating…';let n=0,bad=0;for(const x of list){try{const r=await inv('extension_install',{input:x.id});if(r.version!=x.version)n++}catch(e){bad++}}toast(n?`Updated ${n} — restart Hush to use ${n>1?'them':'it'}`:bad?'Couldn’t check right now':'All extensions are up to date');renderExt()};
  p.querySelectorAll('[data-sugg]').forEach(b=>b.onclick=()=>add(b.dataset.sugg));
  p.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>openTab(b.dataset.open));
  p.querySelectorAll('[data-rm]').forEach(b=>b.onclick=async()=>{await inv('extension_remove',{id:b.dataset.rm});toast('Removed — restart Hush to unload it completely');renderExt()});wire(p)}
function siteDark(h){const v=state.site_dark?.[h];return v===true?'on':v===false?'off':'auto'}
function applyDarkNow(){const t=tab(cur);if(!t)return;const h=hostOf(t.url),sd=siteDark(h),on=sd=='auto'?pref('force_dark')=='true':sd=='on';
  inv('page_action',{action:on?'dark-on':'dark-off'}).catch(()=>{})}
function renderSite(){const t=tab(cur),p=$('#panel');if(!t)return closePanel();const h=hostOf(t.url),off=allow.has(h),sd=siteDark(h);
  p.innerHTML=`<h2>${esc(h.replace(/^www\./,''))} ${closeBtn}</h2>
  ${row('Shield',off?'Off — ads and trackers are allowed here':`On — ${counts[cur]||0} blocked on this page`,`<button class="sw ${off?'':'on'}" id=st-shield></button>`)}
  ${row('Dark mode on this site','Auto follows your setting in Settings',`<div class=seg>${[['auto','Auto'],['on','On'],['off','Off']].map(([v,l])=>`<button data-d=${v} class="${sd==v?'on':''}">${l}</button>`).join('')}</div>`)}
  ${pref('fp')!='off'?row('Fingerprint protection',fpOff(h)?'Off on this site':'On — this site sees randomized device details',`<button class="sw ${fpOff(h)?'':'on'}" id=st-fp></button>`):''}
  ${row('Always open through Tor',torSite(h)?'On — this site always opens in a Tor tab':'Hide your IP from this site every time',`<button class="sw ${torSite(h)?'on':''}" id=st-tor></button>`)}
  ${pref('sec_level')?row('JavaScript on this site',jsSite(h)?'Allowed (you trust this site)':`Blocked by your security level (${pref('sec_level')=='safest'?'Safest':'Safer'})`,`<button class="sw ${jsSite(h)?'on':''}" id=st-js></button>`):''}
  ${t.priv?row('Private tab','Nothing from this tab is saved',''):''}
  <h3>Your note on this page</h3><textarea class=txt id=st-note rows=2 placeholder="Only you see this — it shows again whenever you come back" style="width:100%;resize:vertical">${esc(HX.tabNote.get(t.url))}</textarea>
  ${row('Connection',t.tor?'Through Tor — the site can’t see your IP or location':/^https:/.test(t.url)?'Encrypted (HTTPS)':'Not encrypted','')}
  <h3>Page</h3>
  <div class=chips><button id=st-read>Reader view</button><button id=st-find>Find in page</button><button id=st-pick>Block an element</button>
   <button id=st-copy>Copy link</button><button id=st-split>${split?'Close split view':'Split with another tab'}</button></div>
  <h3>Open on your phone</h3><div class=qr>${(()=>{try{return hushQR.svg(t.url)}catch(e){return ''}})()}</div>
  <p style="color:var(--mute);text-align:center;font-size:12px;margin-top:8px">Scan with your phone’s camera</p>`;
  $('#st-note').oninput=e=>HX.tabNote.set(t.url,e.target.value);
  $('#st-tor').onclick=async()=>{await toggleList('tor_sites',siteKey(h));renderSite();if(!torSite(h)&&(await inv('tor_only_now').catch(()=>[])||[]).some(s=>h==s||h.endsWith('.'+s)))toast('Restart Hush to open this site without Tor');if(torSite(h)&&!t.tor){const id=t.id;if(await openTab(t.url,{tor:true}))closeTab(id,true)}};
  if($('#st-js'))$('#st-js').onclick=async()=>{await toggleList('js_allow',siteKey(h));inv('nav',{action:'reload'}).catch(()=>{});renderSite()};
  $('#st-shield').onclick=async()=>{await inv('toggle_shield',{host:h});off?allow.delete(h):allow.add(h);inv('nav',{action:'reload'});renderSite();draw()};
  if($('#st-fp'))$('#st-fp').onclick=async()=>{const site=siteKey(h),list=pref('fp_off').split(',').filter(Boolean);
    await setPref('fp_off',(fpOff(h)?list.filter(x=>x!=site):[...list,site]).join(','));toast('Reload the page or open a new tab to apply');renderSite()};
  p.querySelectorAll('[data-d]').forEach(b=>b.onclick=async()=>{const v=b.dataset.d;await inv('site_dark',{host:h,value:v=='auto'?null:v=='on'});
    state.site_dark=state.site_dark||{};if(v=='auto')delete state.site_dark[h];else state.site_dark[h]=v=='on';applyDarkNow();renderSite()});
  $('#st-read').onclick=()=>{closePanel();inv('page_action',{action:'reader'})};$('#st-find').onclick=()=>{closePanel();findMode(true)};
  $('#st-pick').onclick=()=>{closePanel();$('#pick').click()};$('#st-copy').onclick=async()=>{try{await navigator.clipboard.writeText(t.url);toast('Link copied')}catch(e){toast('Couldn’t copy')}};
  $('#st-split').onclick=()=>{closePanel();shortcut('\\')};wire(p)}

const seg=(k,opts)=>`<div class=seg>${opts.map(([v,l])=>`<button data-k=${k} data-v="${v}" class="${pref(k)==v?'on':''}">${l}</button>`).join('')}</div>`;
const row=(title,sub,ctl)=>`<div class=row><div>${title}${sub?`<small>${sub}</small>`:''}</div>${ctl}</div>`;
const sw=(k,on)=>`<button class="sw ${on?'on':''}" data-sw=${k}></button>`;
function wipe(){if(confirm('Clear all cookies, cache and site data?')){HUSH_KEEP.around(()=>inv('clear_data')).then(()=>toast('Browsing data cleared — Murmur, Vault and notes are kept')).catch(()=>toast('Couldn’t clear everything — try again'))}}
function renderSettings(){
  const s=state.settings, p=$('#panel'), auto=!tabsPinned();
  p.innerHTML=`<h2>Settings ${closeBtn}</h2><input class=txt id=s-q placeholder="Search settings — e.g. dark, tor, video" style="margin:-6px 0 14px">
  <h3>Layout</h3>
  ${row('Legacy tabs','Classic browser tabs in a row across the top, like Chrome or Brave — title, close button and + at the end. Turn off for the modern side bar with page previews.',sw('legacy_tabs',legacyTabs()))}
  ${legacyTabs()?'':`${row('Tab bar position','',seg('tabs_pos',[['left','Left'],['right','Right'],['top','Top'],['bottom','Bottom']]))}
  ${row('Tab bar','Auto-hide slides it over the page when you point at that edge (or press <kbd>Ctrl</kbd>+<kbd>B</kbd>) — the page never resizes',seg('tabs_mode',[['auto','Slide over'],['pinned','Always shown']]))}`}
  ${auto?row('Hide after','How long the tab bar stays after the mouse leaves',seg('hide_delay',[['1','1s'],['2','2s'],['3','3s'],['5','5s'],['10','10s']])):''}
  ${row('Address bar','',seg('bar_pos',[['top','Top'],['bottom','Bottom']]))}
  ${row('Density','',seg('density',[['normal','Comfortable'],['compact','Compact']]))}
  ${row('Tab previews','Live page snapshots in the tab bar',seg('previews',[['large','Large'],['small','Small'],['off','Titles only']]))}
  ${row('Page zoom','Default size for new tabs · Ctrl+= / Ctrl+− / Ctrl+0 per tab',seg('zoom',[['90','90%'],['100','100%'],['110','110%'],['125','125%'],['150','150%']]))}
  <h3>Appearance</h3>
  ${row('Show full address','Off: the address bar shows just the site name until you click it',`<button class="sw ${pref('full_url')!='off'?'on':''}" data-sw=full_url></button>`)}
  ${row('Theme','True black saves battery on OLED screens',seg('theme',[['system','System'],['light','Light'],['dark','Dark'],['black','True black']]))}
  ${row('Browser color','Tints the whole browser',`<div class=swatches>${Object.entries(COLORS).map(([k,v])=>`<button data-color=${k} title=${k} class="${pref('color')==k?'on':''}" style="background:${v?`hsl(${v[0]} ${v[1]}% 55%)`:'#555'}"></button>`).join('')}
    <label class=btn style="position:relative;overflow:hidden;height:26px;padding:0 10px">Custom<input type=color id=s-color value="${/^#/.test(pref('color'))?pref('color'):'#3b82f6'}" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label></div>`)}
  ${row('Dark mode for websites','Darkens light sites. Change it per site from the shield.',sw('force_dark',pref('force_dark')=='true'))}
  ${row('Look','A complete theme — colors, start page and tab bar','<div id=s-look></div>')}
  <h3 id=s-tb>Toolbar</h3>
  <div class=row style="display:block"><div style="margin-bottom:8px">Buttons next to the address bar<small>Tap to show or hide. Hidden ones are always under ⋯</small></div><div class=seg style="flex-wrap:wrap;display:flex;gap:6px">${TB.map(([id,l])=>`<button data-tbt=${id} class="${tbHidden().has(id)?'':'on'}">${l}</button>`).join('')}</div></div>
  <h3>Gestures & tools</h3>
  ${row('Mouse gestures & quick wheel','Right-drag on a page to go back, close tabs… · right-click and hold for your wheel','<button class=btn id=s-gest>Customize</button>')}
  ${row('Clean links','Removes tracking tags (utm, fbclid, gclid…) from links you open and copy',sw('clean_links',pref('clean_links')!='off'))}
  ${row('Video controls','Speed, ±10 s, loop and pop-out on any video',sw('video_bar',pref('video_bar')!='off'))}
  ${row('YouTube quality','Videos start at this quality instead of YouTube’s low automatic pick',seg('video_quality',[['1080','1080p'],['720','720p'],['1440','1440p'],['2160','4K'],['auto','Auto']]))}
  ${row('Warn about dangerous sites','Checked on this device against a list of phishing and malware sites. Hush never sends the address anywhere; the list is refreshed once a day from GitHub.',seg('danger',[['on','On'],['off','Off']]))}
  ${row('Hide private screens','Private tabs, Tor tabs, the Vault, Murmur and Echo stay out of screenshots, screen sharing and Windows Recall. The whole Hush window is left out while one of them is open.',seg('shield',[['on','On'],['all','Always'],['off','Off']]))}
  ${row('Security level','Standard: everything works · Safer: no JavaScript on unencrypted pages, no WebAssembly · Safest: JavaScript only on sites you allow (site panel → JavaScript). Stops most browser attacks.',seg('sec_level',HX.SEC))}
  ${row('When you leave a playing video','Ask each time, open the mini player (drag it anywhere, drag its corner to resize), keep it playing in the background, or stop it',seg('video_leave',HX.LEAVE))}
  ${row('Change watch','Get told when a price or text on a page changes','<button class=btn id=s-watch>Open</button>')}
  <h3>Tabs & history</h3>
  ${row('Reopen tabs on start','Restores your tabs and workspaces next time (private tabs never)',sw('restore',pref('restore')=='on'))}
  ${row('Remember history','Off by default · kept only on this computer · <a href="#" id=s-hist>open history</a>',sw('history',pref('history')=='on'))}
  ${row('Workspaces',esc(wsList().join(' · ')),'<button class=btn id=s-ws>Manage</button>')}
  ${row('Memory saver','Background tabs you haven’t used for a while are put to sleep',seg('memory_saver',[['0','Off'],['15','15 min'],['30','30 min'],['120','2 h']]))}
  ${row('Reading list',state.bookmarks.filter(b=>b.folder=='reading').length+' saved','<button class=btn id=s-rl>Open</button>')}
  ${row('Focus mode','Pause distracting sites for a while','<button class=btn id=s-focus>Set up</button>')}
  <h3>Search</h3>
  ${row('Search engine',s.search=='custom'?'Use %s where the search words go':'',`<select id=s-engine>${[['duckduckgo','DuckDuckGo'],['brave','Brave'],['startpage','Startpage'],['ecosia','Ecosia'],['custom','Custom…']]
      .map(([v,l])=>`<option value=${v} ${s.search==v?'selected':''}>${l}</option>`).join('')}</select>`)}
  ${s.search=='custom'?`<input class=txt id=s-custom placeholder="https://example.com/search?q=%s" value="${esc(s.custom_search)}">`:''}
  ${row('Search shortcuts','<kbd>!w</kbd> Wikipedia · <kbd>!yt</kbd> YouTube · <kbd>!a</kbd> Amazon · <kbd>!gh</kbd> GitHub · <kbd>!r</kbd> Reddit · <kbd>!m</kbd> maps · <kbd>!i</kbd> images'+(pref('bangs')?' · yours: '+esc(pref('bangs').split('|').map(x=>'!'+x.split('=')[0]).join(' ')):''),'<button class=btn id=s-bangs>Edit mine</button>')}
  <h3>Moving from another browser?</h3>${row('Import from Chrome, Edge, Firefox, Safari','Bookmarks and saved logins','<button class=btn id=s-imp>Import</button>')}${row('Import from Arc','Bring its pinned tabs and folders over as bookmarks.','<button class=btn id=s-arc>Import</button>')}
  <h3>Privacy</h3>
  ${row('Tor','Hide your IP address and location — the onion button (or Ctrl+Shift+O) opens the page in a Tor tab','<button class=btn id=s-tori title="What is Tor?">ⓘ What is Tor?</button>')}
  ${row('Fingerprint protection','Each site sees slightly different device details, which makes you harder to recognize from one site to the next. Turn it off per site from the shield if a page misbehaves.',sw('fp',pref('fp')!='off'))}
  ${row('Extensions','Chrome Web Store extensions such as Bitwarden or Dark Reader','<button class=btn id=s-ext>Manage</button>')}
  ${row('Blocked counter','Badge on the shield showing what was blocked on this page',`<button class="sw ${s.counter!==false?'on':''}" id=s-counter aria-label="Blocked counter"></button>`)}
  ${row('Filter lists','Ads, trackers and cookie banners — download the latest',`<button class=btn id=s-lists>Update now</button>`)}
  ${row('Browsing data','Cookies, cache and site storage for every site',`<button class=btn id=s-wipe>Clear…</button>`)}
  ${row('Shield exceptions',allow.size?'':'Sites where you turned the shield off',allow.size?'':'<span class=state>None</span>')}
  ${[...allow].map(h=>row(esc(h),'',`<button class=btn data-allow="${esc(h)}">Turn shield on</button>`)).join('')}
  <h3>Your data</h3>
  ${row('Send to your phone','Show a QR code your phone’s camera can scan to copy your bookmarks','<button class=btn id=s-send>Show QR</button>')}
  ${row('About Hush','Version, updates, privacy policy and licenses','<button class=btn id=s-about>Open</button>')}
  ${row('Export','Settings, bookmarks, filters and exceptions as JSON (copied to clipboard)',`<button class=btn id=s-export>Copy</button>`)}
  ${row('Import','Paste an export below, then press Import',`<button class=btn id=s-import>Import</button>`)}
  <textarea class=txt id=s-json rows=3 style="width:100%;font:12px ui-monospace,monospace" placeholder='{"settings":…}'></textarea>
  <h3>Shortcuts & gestures</h3>
  ${row('Privacy report','What Hush blocked this week, which sites tried to track you most','<button class=btn id=s-priv>Open</button>')}
  ${row('Keyboard shortcuts','Standard browser keys, plus Ctrl+Shift + a letter for Hush’s own features (A assistant, M Murmur, E Echo, O Tor, S screenshot, R read aloud, X panic)','<button class=btn id=s-keys>Show all · Ctrl+/</button>')}
  ${row('Mouse & tab bar','Point at the screen edge to slide the tab bar in · drag tabs to reorder · Shift-click a tab to split · middle-click to close · right-click a tab for more','')}
  <h3>Help</h3>${row('Hush guide & tutorial','Every feature, what it’s good for, and how to use it — step by step','<button class=btn id=s-guide>Open</button>')}
  ${row('Report a problem','Goes straight to the developer — encrypted, through Tor','<button class=btn id=s-report>Report</button>')}
  ${row('Welcome walkthrough','Hands-on: try each main feature yourself (2 minutes)','<button class=btn id=s-tour>Replay</button>')}`;
  p.querySelectorAll('.seg button[data-k]').forEach(b=>b.onclick=async()=>{await setPref(b.dataset.k,b.dataset.v);if(b.dataset.k=='zoom')tabs.forEach(t=>{t.zoom=+b.dataset.v/100;inv('set_zoom',{factor:t.zoom,tab:t.id}).catch(()=>{})});draw();layout(true);renderSettings()});
  p.querySelectorAll('[data-color]').forEach(b=>b.onclick=async()=>{await setPref('color',b.dataset.color);renderSettings()});
  $('#s-color').oninput=e=>{state.settings.ui.color=e.target.value;applyColor()};$('#s-color').onchange=async e=>{await setPref('color',e.target.value);renderSettings()};
  p.querySelectorAll('[data-sw]').forEach(b=>b.onclick=async()=>{const k=b.dataset.sw,on=b.classList.contains('on');
    await setPref(k,k=='force_dark'?String(!on):(on?'off':'on'));if(k=='fp')toast('Applies to tabs you open from now on');if(k=='force_dark')applyDarkNow();if(k=='restore')saveSession();if(k=='legacy_tabs'){layout(true);toast(legacyTabs()?'Legacy tabs on':'Side bar tabs')}renderSettings()});
  $('#s-hist').onclick=e=>{e.preventDefault();openPanel('history')};
  $('#s-tori').onclick=()=>openPanel('torinfo');HX.settingsSearch(p,$('#s-q'),'.row');
  p.querySelectorAll('[data-tbt]').forEach(b=>b.onclick=async()=>{const h=tbHidden();h.has(b.dataset.tbt)?h.delete(b.dataset.tbt):h.add(b.dataset.tbt);await setPref('tb_hide',[...h].join(','));applyToolbar();renderSettings()});
  HX.lookPicker($('#s-look'),()=>{applyColor();renderSettings()});$('#s-gest').onclick=()=>openPanel('gest');$('#s-watch').onclick=()=>openPanel('watch');
  $('#s-guide').onclick=()=>openPanel('guide');$('#s-keys').onclick=()=>openPanel('keys');$('#s-priv').onclick=()=>openPanel('privacy');$('#s-report').onclick=()=>openPanel('report');$('#s-tour').onclick=()=>openPanel('tour');$('#s-ext').onclick=()=>openPanel('ext');$('#s-rl').onclick=()=>openPanel('reading');$('#s-focus').onclick=()=>openPanel('focus');$('#s-send').onclick=()=>openPanel('send');$('#s-about').onclick=()=>openPanel('about');
  $('#s-imp').onclick=()=>{openPanel('vault');setTimeout(()=>document.querySelector('#vxh [data-v=import]')?.click(),400)};
  $('#s-bangs').onclick=async()=>{const v=prompt('Your shortcuts, separated by | as  key=https://site.com/search?q=%s',pref('bangs'));if(v===null)return;
    const list=v.split(/\||\n/).map(x=>x.trim()).filter(x=>/^[a-z0-9]{1,12}=https:\/\/\S+$/i.test(x));await setPref('bangs',list.join('|'));renderSettings();toast(list.length+' shortcuts saved')};$('#s-ws').onclick=()=>openPanel('ws');
  $('#s-engine').onchange=async e=>{s.search=e.target.value;await inv('set_setting',{key:'search',value:s.search});renderSettings()};
  const cs=$('#s-custom');if(cs)cs.onchange=async()=>{const v=cs.value.trim();if(!v.startsWith('https://')||!v.includes('%s')){toast('Must start with https:// and contain %s');return}
    s.custom_search=v;await inv('set_setting',{key:'custom_search',value:v});toast('Saved')};
  $('#s-counter').onclick=async()=>{s.counter=s.counter===false;await inv('set_setting',{key:'counter',value:String(s.counter)});renderSettings();draw()};
  $('#s-lists').onclick=async e=>{e.target.textContent='Updating…';try{toast(await inv('update_lists'))}catch(err){toast(String(err))}renderSettings()};
  $('#s-wipe').onclick=wipe;
  p.querySelectorAll('[data-allow]').forEach(b=>b.onclick=async()=>{await inv('toggle_shield',{host:b.dataset.allow});allow.delete(b.dataset.allow);renderSettings();draw()});
  $('#s-export').onclick=async()=>{try{await navigator.clipboard.writeText(await inv('export_data'));toast('Copied to clipboard')}catch(e){toast(String(e))}};
  $('#s-import').onclick=async()=>{try{await inv('import_data',{json:$('#s-json').value});await loadState();renderSettings();toast('Imported')}catch(e){toast(String(e))}};
  wire(p);
}

function toast(m,act){if(overPage()){pop({id:'toast',text:String(m),action:act&&act[0],onAction:act&&act[1],ms:act?5000:2800});return}
  const t=$('#toast');t.textContent=m;t.style.pointerEvents='';
  // Optional action, e.g. ['Undo', fn]: a clickable button, and the toast stays a little longer.
  if(act){const b=document.createElement('button');b.textContent=act[0];b.style.cssText='all:unset;margin-left:12px;font-weight:700;cursor:pointer;text-decoration:underline;pointer-events:auto';b.onclick=e=>{e.stopPropagation();t.classList.remove('on');act[1]()};t.append(b);t.style.pointerEvents='auto'}
  t.classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>{t.classList.remove('on');t.style.pointerEvents=''},act?5000:2400)}
const fmt=n=>n>=1e6?(n/1e6).toFixed(1)+'M':n>=1e4?Math.round(n/1e3)+'k':n.toLocaleString();
async function loadStats(){clearTimeout(statsT);try{if(!$('#stats'))return;const s=await inv('get_stats');
  $('#stats').innerHTML=HX.report(s.week||0)}catch(e){}
  statsT=setTimeout(()=>{if($('#home').style.display!='none')loadStats()},15000)}

async function loadState(first){try{state=await inv('get_state');if(state.locked&&!window.__lockAsked){window.__lockAsked=1;if(confirm('Hush can’t unlock your settings, bookmarks and history: this device’s secure store didn’t give it the key. They are still here, encrypted, and nothing is being overwritten. Restarting the device often fixes it.\n\nOK = delete them and start fresh. Cancel = keep them and carry on without them for now.')){await inv('store_fresh');state=await inv('get_state')}}state.settings.ui=state.settings.ui||{};allow=new Set(state.allow_sites);
  const box=$('#bms');box.textContent='';
  state.bookmarks.filter(b=>b.folder!='reading').slice(0,12).forEach(b=>{const a=document.createElement('button');a.className='bm';const h=hostOf(b.url).replace(/^www\./,'');
    a.innerHTML='<i></i><span></span>';a.querySelector('i').textContent=h[0]||'•';a.querySelector('i').style.cssText=HX.favStyle(b.url);a.querySelector('span').textContent=b.title||h;a.title=b.url+'\nRight-click to remove';
    a.onclick=()=>openTab(b.url);a.oncontextmenu=async e=>{e.preventDefault();if(confirm('Remove bookmark '+(b.title||h)+'?')){await inv('bookmark_remove',{url:b.url,reading:false});loadState()}};box.append(a)});
  layout(true);draw();if(!$('#home').hidden&&!document.activeElement?.closest?.('.hx-home'))renderHome();
  if(first&&pref('restore')=='on'&&state.session?.length&&!tabs.length){for(const t of state.session){const ess=(t.ws||'').startsWith('★'),w=ess?t.ws.slice(1):t.ws;await openTab(t.url,{ws:wsList().includes(w)?w:curWs(),quiet:true,background:true});if(ess&&tabs.length)tabs[tabs.length-1].ess=true}
    const last=inWs().at(-1);if(last)select(last.id);toast('Restored '+state.session.length+' tabs')}
}catch(e){console.error(e)}}
layout(true);draw();loadState(true).then(()=>{if(!state.settings.ui.toured)setTimeout(welcome,300)});$('#bar').focus();

setTimeout(()=>{try{splitModeSync()}catch(e){}},1500);

inv('app_info').then(r=>{window.__hushBuild=r&&r.build}).catch(()=>{});

// Split divider (desktop): Hush lays the two panes out with a 6px gap; this grab handle sits in it.
(()=>{const T=window.__TAURI__;if(!T)return;const bar=document.getElementById('splitbar');let g=null,raf=0,want=0;
  T.event.listen('split-bar',({payload:p})=>{g=p;bar.hidden=!p.on;if(!p.on)return;
    const pad=7;Object.assign(bar.style,{left:(p.x-pad)+'px',top:p.y+'px',width:(p.w+pad*2)+'px',height:p.h+'px'})});
  const send=()=>{raf=0;T.core.invoke('set_split_ratio',{ratio:want})};
  bar.addEventListener('pointerdown',e=>{if(e.target.closest('button')||!g)return;bar.setPointerCapture(e.pointerId);bar.classList.add('drag');e.preventDefault()});
  bar.addEventListener('pointermove',e=>{if(!bar.classList.contains('drag')||!g)return;want=(e.clientX-g.cx-g.w/2)/(g.cw-g.w);if(!raf)raf=requestAnimationFrame(send)});
  const end=()=>bar.classList.remove('drag');bar.addEventListener('pointerup',end);bar.addEventListener('pointercancel',end);
  bar.addEventListener('dblclick',()=>T.core.invoke('set_split_ratio',{ratio:.5}));
  document.getElementById('splitswap').onclick=()=>T.core.invoke('split_swap');})();
