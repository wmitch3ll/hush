# Two Hush devices talking through a fake relay: first messages, replies, receipts, a real voice + video call, linking a second
# device to the same ID (phone rules: no raw uploads), read-state sync, tab sync. Nothing touches the network.
import base64,json,os,subprocess,sys,time
from playwright.sync_api import sync_playwright
UI=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','ui')
srv=subprocess.Popen([sys.executable,'-m','http.server','8797','-d',UI],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
MOCK=r'''
window.__ev={};window.__out=[];window.__n=0;window.__blob={};window.__newblob=[];window.__rej=[];const ANDROID=__AND__;
const sec=()=>{try{return JSON.parse(localStorage.getItem('t.sec')||'{}')}catch(e){return {}}};
const setSec=(k,v)=>{const s=sec();if(v==null)delete s[k];else s[k]=v;localStorage.setItem('t.sec',JSON.stringify(s))};
const STATE={settings:{search:'duckduckgo',theme:'light',counter:true,ui:{toured:'1',theme:'light',notif_asked:'1'}},bookmarks:[],filters:[],allow_sites:[],site_dark:{},session:[],platform:ANDROID?'mobile':'desktop'};
const b64=u=>{let s='';for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode.apply(null,u.subarray(i,i+8192));return btoa(s)};
const put=async raw=>{const x=[...new Uint8Array(await crypto.subtle.digest('SHA-256',raw))].map(b=>b.toString(16).padStart(2,'0')).join('');window.__newblob.push([x,b64(raw)]);window.__blob[x]=b64(raw);return {url:'https://media.test/'+x}};
window.__TAURI__={core:{invoke:async(c,a)=>{
 if(c==='get_state')return JSON.parse(JSON.stringify(STATE)); if(c==='set_setting'){if(a.key.startsWith('ui.'))STATE.settings.ui[a.key.slice(3)]=a.value;return null}
 if(c==='secret_get')return sec()[a.name]||null; if(c==='secret_set'){setSec(a.name,a.value);return null} if(c==='secret_del'){setSec(a.name,null);return null}
 if(c==='native_call'){const x=a.args||{};if(a.cmd==='secretGet')return {value:sec()[x.name]||null};if(a.cmd==='secretSet'){setSec(x.name,x.value);return {}}if(a.cmd==='secretDel'){setSec(x.name,null);return {}}return {}}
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
        pg.add_init_script(MOCK.replace('__AND__','true' if android else 'false')); pg.goto('http://localhost:8797/'+page); pg.wait_for_timeout(900); return pg
    OPEN_D="()=>openDock('murmur')"; OPEN_M="()=>openMsgs()"
    alice=device('index.html','alice',False); bob=device('mobile.html','bob',True); P=[alice,bob]
    for pg,o,n in((alice,OPEN_D,'Alice'),(bob,OPEN_M,'Bob')):
        pg.evaluate(o); pg.wait_for_selector('#hm-go'); shot(pg,'welcome_'+n); pg.evaluate("n=>{const i=document.querySelector('.hm-mur input');i.value=n;i.dispatchEvent(new Event('input',{bubbles:true}))}",n); pg.click('#hm-go')
    pump(P,1500); shot(alice,'list_empty'); shot(bob,'list_empty_m')
    A=alice.evaluate("HM.api.me()"); B=bob.evaluate("HM.api.me()"); ok('both devices made an ID',len(A)==64 and len(B)==64 and A!=B)
    alice.evaluate("b=>HM.api.sendTo(b,'hi Bob')",B); pump(P,1500)
    ch=lambda pg,k:pg.evaluate("k=>(JSON.parse(localStorage.getItem('hush.msg.chats')||'{}')[k]||[]).map(m=>({t:m.text,f:m.from,s:m.status,sys:m.sys}))",k)
    ok('first message arrives',[m['t'] for m in ch(bob,A)]==['hi Bob'],ch(bob,A)); ok('sender sees it was sent',ch(alice,B)[-1]['s'] in('sent','read'),ch(alice,B))
    # Bob accepts and answers
    bob.evaluate("k=>HM.api.openChat(k)",A); pump(P,600); shot(bob,'request_m')
    acc=bob.query_selector('text=Accept'); 
    if acc: acc.click(); pump(P,500)
    bob.evaluate("a=>HM.api.sendTo(a,'hey Alice')",A); pump(P,1200); ok('reply arrives',ch(alice,B)[-1]['t']=='hey Alice',ch(alice,B))
    alice.evaluate("k=>HM.api.openChat(k)",B); pump(P,1200); shot(alice,'chat'); shot(bob,'chat_m')
    # voice call, Alice -> Bob
    for kind,btn in(('voice','#hm-call'),('video','#hm-vcall')):
        ok(kind+' call button is there',alice.query_selector(btn) is not None)
        alice.click(btn); 
        for _ in range(16):
            pump(P,500)
            if bob.evaluate("()=>!!document.querySelector('.hm-call.on')"): break
        ok(kind+' call rings on the other device',bob.evaluate("()=>/Incoming/.test(document.querySelector('.hm-call.on')?.innerText||'')")); shot(bob,'ring_'+kind)
        bob.click('#cl-acc')
        for _ in range(24):
            pump(P,500)
            if alice.evaluate("()=>/^\\d+:\\d\\d$/.test(document.querySelector('#cl-s')?.innerText||'')") and bob.evaluate("()=>/^\\d+:\\d\\d$/.test(document.querySelector('#cl-s')?.innerText||'')"): break
        ok(kind+' call connects both ways',alice.evaluate("()=>/^\\d+:\\d\\d$/.test(document.querySelector('#cl-s')?.innerText||'')"),alice.evaluate("()=>document.querySelector('.hm-call')?.innerText")+' / '+bob.evaluate("()=>document.querySelector('.hm-call')?.innerText"))
        pump(P,1500); shot(alice,'live_'+kind); shot(bob,'live_m_'+kind)
        live=lambda pg:pg.evaluate("()=>{const r=document.querySelector('#cl-r');return !!(r.srcObject&&r.srcObject.getAudioTracks().some(t=>t.readyState==='live')&&!r.paused&&getComputedStyle(r).display!=='')}")
        ok(kind+' call: sound is playing on both',live(alice) and live(bob))
        if kind=='video': ok('video call: picture arrives',alice.evaluate("()=>document.querySelector('#cl-r').videoWidth>0") and bob.evaluate("()=>document.querySelector('#cl-r').videoWidth>0"))
        alice.click('#cl-end'); pump(P,1500); ok(kind+' hanging up ends it on both',not alice.query_selector('.hm-call.on') and not bob.query_selector('.hm-call.on'))
        ok(kind+' call noted with its length',any('call' in (m['t'] or '') and ':' in m['t'] for m in ch(alice,B)) and any('call' in (m['t'] or '') and ':' in m['t'] for m in ch(bob,A)),ch(bob,A)[-2:])
    # link a new computer to Bob's phone
    bob.evaluate(OPEN_M); pump(P,300); bob.evaluate("()=>{const b=document.querySelector('[data-go=list]');b&&b.click()}"); pump(P,200); bob.evaluate("()=>document.querySelector('[data-go=me]').click()"); pump(P,300); shot(bob,'me_m')
    pc=device('index.html','bobpc',False); P.append(pc)
    bob.evaluate("()=>{navigator.clipboard.writeText=async t=>{window.__clip=t}}"); bob.click('#hm-lk')
    for _ in range(30):
        pump(P,300)
        if bob.query_selector('#lk-c'): break
    ok('phone prepares the link',bob.query_selector('#lk-c') is not None,bob.evaluate("()=>[...document.querySelectorAll('h3')].map(x=>x.parentElement.innerText).pop()")); shot(bob,'link_m')
    bob.click('#lk-c'); link=bob.evaluate('window.__clip'); code=bob.evaluate("()=>[...document.querySelectorAll('div')].map(d=>d.innerText).find(t=>/^\\d{3} \\d{3}$/.test(t))")
    pc.evaluate(OPEN_D); pc.click('#hm-link'); pc.fill('#lj-l',link); pc.fill('#lj-c',code.replace(' ','')); pc.click('#lj-go')
    for _ in range(30):
        pump(P,300)
        if pc.evaluate("HM.api.me()")==B: break
    ok('computer takes over the same ID',pc.evaluate("HM.api.me()")==B); pump(P,1200); shot(pc,'linked')
    ok('contacts and chats came along',pc.evaluate("a=>!!HM.api.contacts()[a]",A) and any(m['t']=='hi Bob' for m in ch(pc,A)),ch(pc,A)); ok('name came along',pc.evaluate("HM.api.profile().name")=='Bob')
    bob.evaluate("()=>{const b=document.querySelector('[data-x]');b&&b.click()}")
    # a message reaches both of Bob's devices, and reading it on one clears it on the other
    pc.evaluate("()=>closeDock()"); bob.evaluate("()=>{HM.close();show(null)}"); pump(P,300)
    alice.evaluate("b=>HM.api.sendTo(b,'both devices?')",B); pump(P,1500)
    ok('message reaches both linked devices',all(ch(x,A)[-1]['t']=='both devices?' for x in(bob,pc)))
    un=lambda pg:pg.evaluate("a=>JSON.parse(localStorage.getItem('hush.msg.unread')||'{}')[a]||0",A); ok('shows unread on both',un(bob)>0 and un(pc)>0,(un(bob),un(pc)))
    bob.evaluate(OPEN_M); bob.evaluate("k=>HM.api.openChat(k)",A); pump(P,1500); ok('reading on the phone clears it on the computer',un(bob)==0 and un(pc)==0,(un(bob),un(pc)))
    pc.evaluate("a=>HM.api.sendTo(a,'from my pc')",A); pump(P,1500); ok('sent from the computer shows on the phone too',ch(bob,A)[-1]['t']=='from my pc' and ch(bob,A)[-1]['f'] in('me',B),ch(bob,A)[-1])
    ok('no page errors',not errs,errs[:4]); rej=[r for pg in P for r in pg.evaluate('window.__rej')]; ok('no unhandled errors',not rej,rej[:3])
srv.kill(); sys.exit(1 if fails else 0)
