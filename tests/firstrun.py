# First run and the connection check. Uses the same mock as duo.py.
# Two Hush devices talking through a fake relay: first messages, replies, receipts, a real voice + video call, linking a second
# device to the same ID (phone rules: no raw uploads), read-state sync, tab sync. Nothing touches the network.
import base64,json,os,subprocess,sys,time
from playwright.sync_api import sync_playwright
UI=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','ui')
srv=subprocess.Popen([sys.executable,'-m','http.server','8798','-d',UI],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
MOCK=r'''
window.__ev={};window.__out=[];window.__n=0;window.__blob={};window.__newblob=[];window.__rej=[];const ANDROID=__AND__;
const sec=()=>{try{return JSON.parse(localStorage.getItem('t.sec')||'{}')}catch(e){return {}}};
const setSec=(k,v)=>{const s=sec();if(v==null)delete s[k];else s[k]=v;localStorage.setItem('t.sec',JSON.stringify(s))};
const STATE={settings:{search:'duckduckgo',theme:'light',counter:true,ui:{theme:'light',notif_asked:'1'}},bookmarks:[],filters:[],allow_sites:[],site_dark:{},session:[],platform:ANDROID?'mobile':'desktop'};
const b64=u=>{let s='';for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode.apply(null,u.subarray(i,i+8192));return btoa(s)};
const put=async raw=>{const x=[...new Uint8Array(await crypto.subtle.digest('SHA-256',raw))].map(b=>b.toString(16).padStart(2,'0')).join('');window.__newblob.push([x,b64(raw)]);window.__blob[x]=b64(raw);return {url:'https://media.test/'+x}};
window.__TAURI__={core:{invoke:async(c,a)=>{
 if(c==='get_state')return JSON.parse(JSON.stringify(STATE)); if(c==='set_setting'){if(a.key.startsWith('ui.'))STATE.settings.ui[a.key.slice(3)]=a.value;return null}
 if(c==='secret_get')return sec()[a.name]||null; if(c==='secret_set'){setSec(a.name,a.value);return null} if(c==='secret_del'){setSec(a.name,null);return null}
 if(c==='native_call'){const x=a.args||{};if(a.cmd==='secretGet')return {value:sec()[x.name]||null};if(a.cmd==='secretSet'){setSec(x.name,x.value);return {}}if(a.cmd==='secretDel'){setSec(x.name,null);return {}}return {}}
 if(c==='page_query'&&a.q==='forms')return window.__forms||null; if(c==='page_action'){if(a.action==='fill')window.__filled=JSON.parse(a.arg);return null}
 if(c==='keep_running')return null;
 if(c==='open_tab')return 't'+(++window.__n);
 if(c==='msg_ws_open'){const id=++window.__n;setTimeout(()=>window.__fire({id,t:'open'}),30);return id}
 if(c==='msg_ws_send'){window.__out.push([a.id,JSON.parse(a.data)]);return null}
 if(c==='blob_put'){if(ANDROID)throw 'expected bytes';return put(new Uint8Array(a))}
 if(c==='blob_put_b64')return put(Uint8Array.from(atob(a.data),ch=>ch.charCodeAt(0)));
 if(c==='blob_get'){const x=a.url.split('/').pop();for(let i=0;i<60&&!window.__blob[x];i++)await new Promise(r=>setTimeout(r,100));if(!window.__blob[x])throw 'not found';const u=Uint8Array.from(atob(window.__blob[x]),ch=>ch.charCodeAt(0));return ANDROID?[...u]:u.buffer}
 if(/^(list_|get_|history_|bookmarks_)/.test(c))return []; return null},convertFileSrc:x=>x},
 event:{listen:async(e,f)=>{(window.__ev[e]=window.__ev[e]||[]).push(f);return()=>{}},emit:async()=>{},emitTo:async()=>{}},
 window:{getCurrentWindow:()=>new Proxy({},{get:(t,k)=>k==='then'?undefined:async()=>()=>{}})}};
window.__fire=p=>(window.__ev['msg-ws']||[]).forEach(f=>f({payload:p}));
window.addEventListener('unhandledrejection',e=>window.__rej.push(String((e.reason&&e.reason.stack)||e.reason)));
'''
fails=[]
def ok(n,c,x=''):
    print(('ok   ' if c else 'FAIL ')+n+(' '+str(x)[:300] if not c else ''))
    if not c: fails.append(n)
events=[]; subs={}
def pump(pages,ms=1000):
    end=time.time()+ms/1000
    while True:
        moved=False
        for i,pg in enumerate(pages):
            out,blobs=pg.evaluate("()=>[window.__out.splice(0),window.__newblob.splice(0)]")
            for x,b in blobs:
                for q in pages:
                    if q is not pg: q.evaluate("([x,b])=>{window.__blob[x]=b}",[x,b])
            for cid,m in out:
                moved=True
                if m[0]=='REQ':
                    subs[(pg,cid,m[1])]=m[2:]
                    back=[['EVENT',m[1],e] for e in events if any(match(f,e) for f in m[2:])]
                    pg.evaluate("([id,l])=>l.forEach(d=>window.__fire({id,t:'msg',d:JSON.stringify(d)}))",[cid,back+[['EOSE',m[1]]]])
                elif m[0]=='CLOSE': subs.pop((pg,cid,m[1]),None)
                elif m[0]=='EVENT':
                    e=m[1]; new=all(z['id']!=e['id'] for z in events)
                    if new and not 20000<=e['kind']<30000: events.append(e)
                    pg.evaluate("([id,d])=>window.__fire({id,t:'msg',d})",[cid,json.dumps(['OK',e['id'],True,''])])
                    if new:
                        for (q,c2,sid),fs in list(subs.items()):
                            if q in pages and any(match(f,e) for f in fs): q.evaluate("([id,d])=>window.__fire({id,t:'msg',d})",[c2,json.dumps(['EVENT',sid,e])])
        if time.time()>end: return
        if not moved: pages[0].wait_for_timeout(40)
def match(f,e):
    if 'kinds' in f and e['kind'] not in f['kinds']: return False
    if 'authors' in f and e['pubkey'] not in f['authors']: return False
    for k,v in f.items():
        if k[0]=='#' and not any(t[0]==k[1:] and t[1] in v for t in e['tags']): return False
    return f.get('limit')!=0
def shot(pg,n):
    if os.environ.get('SHOTS'): pg.screenshot(path=os.path.join(os.environ['SHOTS'],n+'.png'))
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--disable-features=WebRtcHideLocalIpsWithMdns']); errs=[]
    def device(page,name,android):
        ctx=b.new_context(viewport={'width':390,'height':780} if android else {'width':1280,'height':800},has_touch=android,permissions=['microphone','camera'])
        pg=ctx.new_page(); pg.on('pageerror',lambda e:errs.append(name+': '+str(e)+' '+' '.join((e.stack or '').split('\n')[1:3])))
        pg.add_init_script(MOCK.replace('__AND__','true' if android else 'false')); pg.goto('http://localhost:8798/'+page); pg.wait_for_function('()=>typeof HM!=="undefined"'); pg.wait_for_timeout(900); return pg
    for name,page,android in(('pc','index.html',False),('phone','mobile.html',True)):
        pg=device(page,name,android); pg.wait_for_selector('#wl',timeout=8000); shot(pg,'welcome1_'+name)
        vis=lambda q:pg.evaluate("q=>[...document.querySelectorAll(q)].some(e=>e.getClientRects().length>0)",q)
        ok(name+': short welcome instead of a forced tour',pg.query_selector('#hc') is None and 'Private from the start' in pg.inner_text('#wl'))
        pg.click('#wl [data-e=brave]'); pg.click('#wl [data-next]'); shot(pg,'welcome2_'+name); pg.click('#wl [data-go]'); pg.wait_for_timeout(700)
        ok(name+': welcome closes for good',pg.query_selector('#wl') is None); shot(pg,'start_'+name)
        btn='#tb-ai' if android else '#aib'
        ok(name+': extra buttons stay away',not vis(btn) and not vis('#msgb') and not vis('#tb-msg') and not vis('#echob'))
        pg.evaluate('()=>openMsgs()' if android else "()=>openDock('murmur')"); pg.wait_for_timeout(600)
        pg.evaluate('()=>{show(null)}' if android else '()=>closeDock()'); pg.wait_for_timeout(400)
        ok(name+': Murmur button appears after first use',vis('#tb-msg,#msg-btn' if android else '#msgb') and not vis(btn))
        pg.evaluate('()=>openMsgs()' if android else "()=>openDock('murmur')"); pg.wait_for_selector('#hm-go'); pg.fill('.hm-mur input','T'); pg.click('#hm-go'); pg.wait_for_timeout(1500)
        pg.evaluate("()=>{document.querySelector('[data-go=me]').click()}"); pg.wait_for_timeout(500); pg.evaluate("()=>document.querySelector('[data-go=conn]').click()"); pg.wait_for_timeout(600)
        pg.click('#cn-check'); pg.wait_for_selector('#ck-copy:not([disabled])',timeout=120000); rows=pg.inner_text('#ck'); shot(pg,'check_'+name)
        ok(name+': connection check runs every step',all(w in rows for w in('Tor','Relays','Clock','File transfer','Microphone','Camera','Call path')),rows)
        ok(name+': and they pass here',pg.evaluate("()=>document.querySelectorAll('#ck .hm-dot.bad').length")==0,rows)
        ok(name+': no page errors',not errs,errs[:4])
srv.kill(); sys.exit(1 if fails else 0)
