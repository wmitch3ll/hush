# The rules that keep you private and the notices readable, checked on both UIs:
# links from private/Tor tabs stay there, always-Tor sites never load directly, notices show ABOVE the page, menus are complete.
import os,subprocess,sys,time,json
from playwright.sync_api import sync_playwright
UI=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','ui')
srv=subprocess.Popen([sys.executable,'-m','http.server','8798','-d',UI],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
MOCK=r'''
window.__c=[];window.__ev={};window.__n=0;window.__em=[];window.__torOk=true;window.__bad=[];
const STATE={settings:{search:'duckduckgo',theme:'light',counter:true,ui:{toured:'1',theme:'light',history:'on',restore:'on',tor_sites:'secret.org'}},bookmarks:[],filters:[],allow_sites:[],site_dark:{},session:[]};
const add=a=>{const r=a.folder==='reading',l=STATE.bookmarks,b=l.find(x=>x.url===a.url&&(x.folder==='reading')===r);if(!b)l.push({title:a.title,url:a.url,folder:a.folder||''})};
window.__TAURI__={core:{invoke:async(c,a)=>{window.__c.push([c,a]);
 if(c==='get_state')return JSON.parse(JSON.stringify(STATE)); if(c==='set_setting'){if(a.key.startsWith('ui.'))STATE.settings.ui[a.key.slice(3)]=a.value;return null}
 if(c==='bookmark_add'){add(a);return null} if(c==='bookmark_remove'){STATE.bookmarks=STATE.bookmarks.filter(b=>b.url!==a.url||(a.reading!=null&&a.reading!==(b.folder==='reading')));return null}
 if(c==='open_tab')return 't'+(++window.__n); if(c==='tor_state')return {on:false}; if(c==='tor_start'){if(window.__torOk)return 9150;throw 'no tor'}
 if(c==='native_call')return a.cmd==='torMode'?{wiped:false,guarded:true}:a.cmd==='guardAsk'?{ok:!window.__noGuard}:{}; if(c==='get_stats')return {total:1,week:1};
 if(/^(list_|get_|history_|bookmarks_|extension_)/.test(c))return []; return null},convertFileSrc:x=>x},
 event:{listen:async(e,f)=>{(window.__ev[e]=window.__ev[e]||[]).push(f);return()=>{}},emit:async()=>{},emitTo:async(t,e,p)=>{window.__em.push([t,e,p])}},
 window:{getCurrentWindow:()=>new Proxy({},{get:(t,k)=>k==='then'?undefined:async()=>()=>{}})}};
window.__fire=(e,p)=>(window.__ev[e]||[]).forEach(f=>f({payload:p}));
window.addEventListener('unhandledrejection',e=>window.__bad.push(String((e.reason&&e.reason.stack)||e.reason)));
'''
fails=[]
def ok(n,c,x=''):
    print(('ok   ' if c else 'FAIL ')+n+(' '+str(x)[:300] if not c else ''))
    if not c: fails.append(n)
def calls(pg,c): return pg.evaluate("c=>window.__c.filter(x=>x[0]===c).map(x=>x[1])",c)
def lum(c): return sum(k*((v/255/12.92) if v/255<=.03928 else ((v/255+.055)/1.055)**2.4) for k,v in zip((.2126,.7152,.0722),c))
with sync_playwright() as p:
    b=p.chromium.launch(); errs=[]
    pg=b.new_page(viewport={'width':1200,'height':800}); pg.on('pageerror',lambda e:errs.append('pc '+str(e))); pg.add_init_script(MOCK); pg.goto('http://localhost:8798/index.html'); pg.wait_for_timeout(900)
    # notices
    pg.evaluate("toast('Hello there')"); pg.wait_for_timeout(400)
    fg,bg=pg.evaluate("()=>{const c=getComputedStyle(document.querySelector('#toast'));return [c.color,c.backgroundColor].map(s=>s.match(/[\\d.]+/g).slice(0,3).map(Number))}"); a,z=sorted([lum(fg),lum(bg)]); ok('pc: notice is readable on the light theme',(z+.05)/(a+.05)>7,(fg,bg))
    ok('pc: no page in front -> in-window notice',not any(x['visible'] for x in calls(pg,'set_pop')))
    pg.evaluate("openTab('https://a.com/')"); pg.wait_for_timeout(200); pg.evaluate("window.__fire('tab-url',{tab:'t1',url:'https://a.com/',state:'finished'});toast('Over the page',['Undo',()=>{window.__undo=1}])"); pg.wait_for_timeout(300)
    ok('pc: page in front -> notice shown above the page',calls(pg,'set_pop')[-1]['visible'] and pg.evaluate("window.__em.some(x=>x[0]==='pop'&&x[1]==='pop-state'&&x[2].cards[0].text==='Over the page')"))
    pg.evaluate("window.__fire('pop-action',{id:'toast',a:'action'})"); ok('pc: its button works, then it goes away',pg.evaluate('window.__undo===1') and not calls(pg,'set_pop')[-1]['visible'])
    pg.evaluate("window.__fire('download',{tab:'t1',url:'https://a.com/big.zip',name:'big.zip',state:'started'});window.__fire('download',{tab:'t1',url:'https://a.com/big.zip',state:'progress',bytes:25e6,total:1e8})"); pg.wait_for_timeout(100)
    c=pg.evaluate("window.__em.filter(x=>x[1]==='pop-state').at(-1)[2].cards[0]"); ok('pc: download shows name and progress over the page',c['title']=='big.zip' and c['progress']==25 and '25%' in c['text'],c)
    pg.evaluate("openPanel('downloads')"); pg.wait_for_timeout(100); ok('pc: opening a panel clears page pop-ups',not calls(pg,'set_pop')[-1]['visible']); pg.evaluate('closePanel()')
    # links from Tor / private tabs
    pg.evaluate("openTab('https://onion.example/',{tor:true})"); pg.wait_for_timeout(200); pg.evaluate("window.__fire('tab-url',{tab:'t2',url:'https://onion.example/',state:'finished'})")
    n=len(calls(pg,'history_add')); pg.wait_for_timeout(1400); ok('pc: Tor pages stay out of history',all('onion' not in x['url'] for x in calls(pg,'history_add')))
    pg.evaluate("window.__fire('peek-request',{tab:'t2',url:'https://x.org/',mode:'tab'})"); pg.wait_for_timeout(200); o=calls(pg,'open_tab')[-1]; ok('pc: middle-click in a Tor tab stays in Tor',o['tor'] and o['input']=='https://x.org/',o)
    pg.evaluate("window.__fire('peek-request',{tab:'t2',url:'https://x.org/',mode:'peek'})"); pg.wait_for_timeout(200); ok('pc: preview from a Tor tab stays in Tor',calls(pg,'peek_open')[-1].get('tor') is True); pg.evaluate('peekClose()')
    pg.evaluate("openTab('https://p.com/',{priv:true})"); pg.wait_for_timeout(200); t=pg.evaluate("tabs.at(-1).id"); pg.evaluate("t=>window.__fire('peek-request',{tab:t,url:'https://y.org/',mode:'tab'})",t); pg.wait_for_timeout(200); o=calls(pg,'open_tab')[-1]; ok('pc: links from a private tab stay private',o['private'] and not o['tor'],o)
    # always-Tor sites
    pg.evaluate("openTab('https://a.com/2')"); pg.wait_for_timeout(200); t=pg.evaluate("tabs.at(-1).id"); pg.evaluate("t=>window.__fire('tor-needed',{tab:t,url:'https://secret.org/'})",t); pg.wait_for_timeout(300); o=calls(pg,'open_tab')[-1]; ok('pc: always-Tor site opens in a Tor tab',o['tor'] and 'secret.org' in o['input'],o)
    pg.evaluate("window.__torOk=false"); k=len(calls(pg,'open_tab')); pg.evaluate("openTab('https://secret.org/',{tor:true})"); pg.wait_for_timeout(200); ok('pc: if Tor fails, nothing is opened directly',len(calls(pg,'open_tab'))==k)
    # shortcuts: one action each, and native list knows them
    ks=pg.evaluate("KEYS.map(x=>x[1])"); ok('pc: every shortcut has one meaning',len(ks)==len(set(ks)),[x for x in ks if ks.count(x)>1])
    nat=open(os.path.join(UI,'..','src-tauri','src','intercept_win.rs')).read(); miss=[x for x in ks if x not in('f11','9','1') and '"'+x.replace('\\','\\\\')+'"' not in nat]; ok('pc: shortcuts also work while a page has focus',not miss,miss)
    # bookmarks + reading list
    pg.evaluate("async()=>{select('t1');const t=tab('t1');t.title='A page title';await $('#star').onclick()}"); pg.wait_for_timeout(200); ok('pc: bookmark keeps the page title',calls(pg,'bookmark_add')[-1]['title']=='A page title')
    pg.evaluate("openPanel('more')"); tx=pg.inner_text('#mbox'); ok('pc: menu has everything',all(w in tx for w in['Vault','Bookmarks','History','Memory','Game day','Workspaces','Settings','Murmur','Read later','New Tor tab']),tx[:200])
    pg.click('#mbox button:has-text("Read later")'); pg.wait_for_timeout(200); ok('pc: read later does not remove the bookmark',pg.evaluate("state.bookmarks.filter(b=>b.url==='https://a.com/').length")==2)
    pg.evaluate("openPanel('pal')"); pg.fill('#palq','site dark'); pg.wait_for_timeout(200); ok('pc: command bar finds words in any order','dark mode for websites' in pg.inner_text('#palr').lower(),pg.inner_text('#palr')[:200])
    ok('pc: no unhandled errors',not [x for x in pg.evaluate('window.__bad') if 'no tor' not in x],pg.evaluate('window.__bad'))
    # ---------------- phone
    m=b.new_context(viewport={'width':390,'height':780},has_touch=True).new_page(); m.on('pageerror',lambda e:errs.append('phone '+str(e))); m.add_init_script(MOCK); m.goto('http://localhost:8798/mobile.html'); m.wait_for_timeout(900)
    nc=lambda cmd:[x['args'] for x in calls(m,'native_call') if x['cmd']==cmd]; ev=lambda n,d:m.evaluate("([n,d])=>window.__hushEvent(n,d)",[n,d])
    m.evaluate("toast('Hello there')"); m.wait_for_timeout(400); fg,bg=m.evaluate("()=>{const c=getComputedStyle(document.querySelector('#toast'));return [c.color,c.backgroundColor].map(s=>s.match(/[\\d.]+/g).slice(0,3).map(Number))}"); a,z=sorted([lum(fg),lum(bg)]); ok('phone: notice is readable on the light theme',(z+.05)/(a+.05)>7,(fg,bg)); ok('phone: start page -> in-window notice',not nc('card'))
    m.evaluate("go('https://a.com/')"); m.wait_for_timeout(200); nid=m.evaluate('T().native'); ev('tabUrl',{'id':nid,'url':'https://a.com/','title':'A','state':'finished'})
    m.evaluate("toast('Over the page')"); m.wait_for_timeout(100); ok('phone: page in front -> native notice above it',nc('card') and nc('card')[-1].get('text')=='Over the page',nc('card'))
    ev('download',{'id':'7','name':'big.zip','url':'https://a.com/big.zip','state':'started'}); ev('download',{'id':'7','state':'progress','bytes':5e7,'total':1e8}); m.wait_for_timeout(100); c=[x for x in nc('card') if x['id']=='dl'][-1]; ok('phone: download shows name and progress over the page',c['title']=='big.zip' and c['progress']==50,c)
    ev('download',{'id':'7','state':'done','bytes':1e8,'total':1e8}); m.wait_for_timeout(100); c=[x for x in nc('card') if x['id']=='dl'][-1]; ok('phone: finished download offers Open',c['action']=='Open',c); ev('card',{'id':'dl','a':'action'}); m.wait_for_timeout(100); ok('phone: Open opens the file',nc('downloadOpen')[-1:]==[{'id':'7'}],nc('downloadOpen'))
    m.evaluate("newTab(true);go('https://p.com/')"); m.wait_for_timeout(200); nid=m.evaluate('T().native'); ev('tabUrl',{'id':nid,'url':'https://p.com/','title':'P','state':'finished'})
    ev('linkTab',{'id':nid,'url':'https://y.org/'}); m.wait_for_timeout(200); ok('phone: links from a private tab stay private',calls(m,'open_tab')[-1]['private'] is True,calls(m,'open_tab')[-1])
    ev('longpress',{'id':nid,'url':'https://z.org/','kind':'link'}); m.click('.act button:has-text("Open in new tab")'); m.wait_for_timeout(200); ok('phone: "open in new tab" from a private tab stays private',calls(m,'open_tab')[-1]['private'] is True)
    # Tor
    m.evaluate("newTab();go('https://secret.org/')"); m.wait_for_timeout(200); nid=m.evaluate('T().native'); ev('torNeeded',{'id':nid,'url':'https://secret.org/'}); m.wait_for_timeout(200); ok('phone: explains Tor mode before turning it on','signed out while it’s on' in m.inner_text('#act')); m.click('.act button:has-text("Turn on Tor")'); m.wait_for_timeout(300); ok('phone: always-Tor site turns Tor on',nc('torMode')[-1]['on'] is True and m.evaluate('torOn'))
    asked=[]; m.on('dialog',lambda d:(asked.append(d.message),d.dismiss())); n=len(nc('torMode')); m.evaluate("()=>{window.__noGuard=true;torOn=false;setTor(true)}"); m.wait_for_timeout(500); ok('phone: without the safety net it says so and can stop',len(asked)==1 and 'real address' in asked[0] and len(nc('torMode'))==n,asked); m.evaluate("()=>{window.__noGuard=false;torOn=true}")
    ev('tabUrl',{'id':nid,'url':'https://secret.org/inside','title':'S','state':'started'}); ev('tabUrl',{'id':nid,'url':'https://secret.org/inside','title':'S','state':'finished'}); m.wait_for_timeout(1000)
    ok('phone: Tor pages stay out of history and the saved session',all('secret' not in x['url'] for x in calls(m,'history_add')) and all('inside' not in t['url'] for s in calls(m,'session_save') for t in s['tabs']))
    m.evaluate('setTor(false)'); m.wait_for_timeout(300); ok('phone: leaving Tor closes pages opened in Tor',not m.evaluate("tabs.some(t=>/secret/.test(t.url))") and not m.evaluate('torOn'))
    m.evaluate("newTab();go('https://b.com/')"); m.wait_for_timeout(150); ev('tabUrl',{'id':m.evaluate('T().native'),'url':'https://b.com/','title':'B','state':'finished'}); m.evaluate('closeTab(cur)'); m.wait_for_timeout(100); m.evaluate("runAction('reopen')"); m.wait_for_timeout(200); ok('phone: reopen closed tab works',calls(m,'open_tab')[-1]['input']=='https://b.com/')
    m.evaluate("drawMenu();show('menu')"); tx=m.inner_text('#mbox'); ok('phone: menu has everything',all(w in tx for w in['Vault','Memory','Game day','Murmur','Tor mode','Settings','Downloads','On my computer']),tx[:200])
    m.evaluate("drawSettings();show('settings')"); ok('phone: every switch has a name',m.evaluate("[...document.querySelectorAll('#settings .sw')].every(b=>b.getAttribute('aria-label'))")); v=m.evaluate("pref('desktop')"); m.click('#settings .item:has([data-sw=desktop]) div'); m.wait_for_timeout(150); ok('phone: tapping the row flips the switch',m.evaluate("pref('desktop')")!=v)
    # round 5
    m.evaluate("()=>{torOn=false;curtain()}"); ok('phone: a long look-alike address shows whose site it really is',(lambda v:v.endswith('sign-in.evil.com') and v.startswith('…'))(m.evaluate("shownUrl('https://accounts.google.com.security-check.very-long-name.sign-in.evil.com/login')")),m.evaluate("shownUrl('https://accounts.google.com.security-check.very-long-name.sign-in.evil.com/login')"))
    ok('phone: a normal address shows the site',m.evaluate("shownUrl('https://www.example.com/a?b=1')")=='example.com')
    last=lambda: nc('secure')[-1]
    m.evaluate("()=>{show(null);newTab(true)}"); m.wait_for_timeout(150); ok('phone: private tab hidden from recent apps',last()=={'on':False,'hide':True},last())
    m.evaluate("()=>{closeTab(cur);openVault()}"); m.wait_for_timeout(200); ok('phone: Vault blocks screenshots',last()['on'] is True,last()); m.evaluate("show(null)"); m.wait_for_timeout(200); ok('phone: and stops doing so after',last()['on'] is False,last())
    m.evaluate("()=>{window.__sent=[];HM.api.togetherNav=u=>window.__sent.push(u);newTab();go('https://pub.com/')}"); m.wait_for_timeout(200); ev('tabUrl',{'id':m.evaluate('T().native'),'url':'https://pub.com/','title':'P','state':'finished'})
    m.evaluate("()=>{newTab(true);go('https://secretpage.com/')}"); m.wait_for_timeout(200); ev('tabUrl',{'id':m.evaluate('T().native'),'url':'https://secretpage.com/','title':'S','state':'finished'}); ok('phone: private pages are not shared in Watch Together',m.evaluate('window.__sent')==['https://pub.com/'],m.evaluate('window.__sent'))
    n=len(asked); m.evaluate("()=>{torOn=true;setPref('wheel','back,tor')}"); ev('gesture',{'action':'tor'}); m.wait_for_timeout(200); ok('phone: a page can’t switch Tor off by itself',len(asked)==n+1 and m.evaluate('torOn') is True,asked[n:]); m.evaluate("()=>{torOn=false}")
    ev('download',{'id':'m9','name':'secret.pdf','url':'https://p.com/secret.pdf','state':'started','priv':True}); ev('download',{'id':'m9','state':'done','bytes':5,'total':5,'priv':True}); ok('phone: a private download is listed but not saved',m.evaluate("HX.dl.all[0].name")=='secret.pdf' and 'secret.pdf' not in m.evaluate("JSON.stringify({...localStorage})"))
    ok('phone: no unhandled errors',not m.evaluate('window.__bad'),m.evaluate('window.__bad')); ok('no page errors',not errs,errs[:3])
srv.kill(); sys.exit(1 if fails else 0)
