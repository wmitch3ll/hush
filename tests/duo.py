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
 if(c==='page_query'&&a.q==='forms')return window.__forms||null; if(c==='page_action'){if(a.action==='fill')window.__filled=JSON.parse(a.arg);return null}
 if(c==='keep_running')return null;
 if(c==='open_tab')return 't'+(++window.__n);
 if(c==='msg_ws_open'){const id=++window.__n;(window.__lane=window.__lane||{})[id]=a.lane;setTimeout(()=>window.__fire({id,t:'open'}),30);return id}
 if(c==='msg_ws_send'){window.__out.push([a.id,JSON.parse(a.data)]);return null}
 if(c==='blob_put'){if(ANDROID)throw 'expected bytes';return put(new Uint8Array(a))}
 if(c==='blob_put_b64')return put(Uint8Array.from(atob(a.data),ch=>ch.charCodeAt(0)));
 if(c==='blob_get'){const x=a.url.split('/').pop();for(let i=0;i<60&&!window.__blob[x];i++)await new Promise(r=>setTimeout(r,100));if(!window.__blob[x])throw 'not found';const u=Uint8Array.from(atob(window.__blob[x]),ch=>ch.charCodeAt(0));return ANDROID?[...u]:u.buffer}
 if(/^(list_|get_|history_|bookmarks_)/.test(c))return []; return null},convertFileSrc:x=>x},
 event:{listen:async(e,f)=>{(window.__ev[e]=window.__ev[e]||[]).push(f);return()=>{}},emit:async()=>{},emitTo:async()=>{}},
 window:{getCurrentWindow:()=>new Proxy({},{get:(t,k)=>k==='then'?undefined:async()=>()=>{}})}};
// Calls only use local addresses. Where the test machine's own address isn't one, show it to Hush as 192.168.77.x and swap it back for the engine.
(()=>{const P=RTCPeerConnection.prototype,g=Object.getOwnPropertyDescriptor(P,'localDescription').get,s=P.setRemoteDescription;
 Object.defineProperty(P,'localDescription',{get(){const d=g.call(this);return d&&{type:d.type,sdp:d.sdp.replace(/192\.0\.2\.(\d+)/g,'192.168.77.$1')}}});
 P.setRemoteDescription=function(d){return s.call(this,{type:d.type,sdp:d.sdp.replace(/192\.168\.77\.(\d+)/g,'192.0.2.$1')})}})();
window.__fire=p=>(window.__ev['msg-ws']||[]).forEach(f=>f({payload:p}));
window.addEventListener('unhandledrejection',e=>window.__rej.push(String((e.reason&&e.reason.stack)||e.reason)));
'''
fails=[]
def ok(n,c,x=''):
    print(('ok   ' if c else 'FAIL ')+n+(' '+str(x)[:300] if not c else ''))
    if not c: fails.append(n)
events=[]; subs={}; sent=[]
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
                moved=True; sent.append((pg.evaluate('()=>HM.api.me()'),pg.evaluate('id=>window.__lane[id]',cid),m,time.time()))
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
        pg.add_init_script(MOCK.replace('__AND__','true' if android else 'false')); pg.goto('http://localhost:8797/'+page); pg.wait_for_function('()=>typeof HM!=="undefined"'); pg.wait_for_timeout(900); return pg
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
    bob.click('#lk-c'); link=bob.evaluate('window.__clip'); code=bob.evaluate("()=>[...document.querySelectorAll('div')].map(d=>d.innerText).find(t=>/^[A-Z2-9]{4} [A-Z2-9]{4}$/.test(t))")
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
    pc.evaluate("a=>HM.api.sendTo(a,'from my pc')",A)
    for _ in range(30):   # the copy for your own devices follows 4 to 24 seconds later, so a relay can't pair it with the message
        pump(P,1000)
        if ch(bob,A)[-1]['t']=='from my pc': break
    ok('sent from the computer shows on the phone too',ch(bob,A)[-1]['t']=='from my pc' and ch(bob,A)[-1]['f'] in('me',B),ch(bob,A)[-1])
    # ---- vault: sync between linked devices, sealed with the master password
    for x in(bob,pc): x.evaluate("async()=>{localStorage.setItem('hush.vault.sync','1');await HXV.create('correct horse battery')}")
    bob.evaluate("async()=>{await HXV.add({host:'example.com',user:'bob',pass:'s3cret-Pass!'})}"); pump(P,3500)
    have=lambda pg:pg.evaluate("()=>HXV.all().map(x=>x.host+'|'+x.user+'|'+x.pass)")
    ok('saved login appears on the linked device',have(pc)==['example.com|bob|s3cret-Pass!'],have(pc))
    ok('the password never appears in what goes to relays','s3cret' not in json.dumps(events))
    pc.evaluate("async()=>{const i=HXV.all()[0];await HXV.update(i.id,{pass:'newer-Pass!9'})}"); pump(P,3500); ok('a changed password syncs back',have(bob)==['example.com|bob|newer-Pass!9'],have(bob))
    bob.evaluate("()=>HXV.lock()"); pc.evaluate("async()=>{await HXV.add({host:'later.org',user:'b',pass:'while-locked-1!'})}"); pump(P,3000)
    bob.evaluate("async()=>{await HXV.unlock('correct horse battery')}"); pump(P,3500); ok('arrives after unlocking a locked vault',len(have(bob))==2,have(bob))
    pc.evaluate("async()=>{await HXV.remove(HXV.all().find(x=>x.host==='later.org').id)}"); pump(P,3500); ok('deleting syncs too',len(have(bob))==1,have(bob))
    # ---- group call: three different people
    carol=device('mobile.html','carol',True); P.append(carol); carol.evaluate(OPEN_M); carol.wait_for_selector('#hm-go'); carol.evaluate("()=>{const i=document.querySelector('.hm-mur input');i.value='Carol';i.dispatchEvent(new Event('input',{bubbles:true}))}"); carol.click('#hm-go'); pump(P,1500)
    C=carol.evaluate("HM.api.me()"); ids={'alice':A,'bob':B,'carol':C}
    for pg,me_ in((alice,A),(bob,B),(carol,C)):
        others=[x for x in(A,B,C) if x!=me_]
        pg.evaluate("([o])=>{const c=JSON.parse(localStorage.getItem('hush.msg.contacts')||'{}');for(const k of o){c[k]={...(c[k]||{}),added:1,name:c[k]?.name||'Friend'};delete c[k].request}localStorage.setItem('hush.msg.contacts',JSON.stringify(c));const g=JSON.parse(localStorage.getItem('hush.msg.groups')||'{}');g[[...o].sort().join(',')]={name:'Trio'};localStorage.setItem('hush.msg.groups',JSON.stringify(g))}",[others])
    pc.evaluate("()=>HM.close()"); key=','.join(sorted([B,C]))
    alice.evaluate(OPEN_D); alice.evaluate("k=>HM.api.openChat(k)",key); pump(P,800); ok('group has a call button',alice.query_selector('#hm-gcall') is not None)
    bob.evaluate("()=>{HM.close();show(null)}"); carol.evaluate("()=>{HM.close();show(null)}")
    alice.click('#hm-gcall'); gtxt=lambda pg:pg.evaluate("()=>document.querySelector('.hm-g.on')?.innerText||''")
    for _ in range(20):
        pump(P,500)
        if gtxt(bob) and gtxt(carol): break
    ok('group call rings the others','is calling' in gtxt(bob) and 'is calling' in gtxt(carol),(gtxt(bob),gtxt(carol)))
    bob.click('#gc-acc'); pump(P,4000); carol.click('#gc-acc')
    for _ in range(30):
        pump(P,500)
        if all('3 in the call' in gtxt(x) for x in(alice,bob,carol)): break
    ok('all three are connected to each other',all('3 in the call' in gtxt(x) for x in(alice,bob,carol)),[gtxt(x) for x in(alice,bob,carol)]); shot(alice,'group')
    heard=lambda pg:pg.evaluate("()=>[...document.querySelectorAll('.hm-g .gc-t')].filter(t=>t.dataset.p!=='me'&&t.querySelector('video').srcObject?.getAudioTracks().some(a=>a.readyState==='live')).length")
    ok('everyone hears both others',all(heard(x)==2 for x in(alice,bob,carol)),[heard(x) for x in(alice,bob,carol)])
    carol.click('#gc-end'); pump(P,2000); ok('one leaving keeps the call going','2 in the call' in gtxt(alice) and '2 in the call' in gtxt(bob) and not gtxt(carol),[gtxt(x) for x in(alice,bob,carol)])
    alice.click('#gc-end'); pump(P,2000); ok('last one is not left hanging',not gtxt(alice) and not gtxt(bob),[gtxt(alice),gtxt(bob)])
    # ---- restore everything from the 24 words
    alice.evaluate(OPEN_D); ok('words backup saved',alice.evaluate("()=>!!document.querySelector('.hm-mur')"))
    alice.evaluate("()=>{const b=document.querySelector('[data-go=list]');b&&b.click()}"); pump(P,300); alice.evaluate("()=>document.querySelector('[data-go=me]').click()"); pump(P,600); alice.evaluate("()=>document.querySelector('[data-go=backup]').click()"); pump(P,600)
    alice.click('#hm-cn')
    for _ in range(40):
        pump(P,500)
        if any(e['kind']==30078 for e in events): break
    saved=[e for e in events if e['kind']==30078]
    ok('encrypted copy reaches the relay',bool(saved)); ok('copy is not linked to the Hush ID and shows nothing',all(e['pubkey']!=A and A not in json.dumps(e) and 'Alice' not in e['content'] for e in saved))
    words=alice.evaluate("()=>{const h=JSON.parse(localStorage.getItem('t.sec'))['murmur-key'];return NostrTools.nip06?NostrTools.entropyToMnemonic?.(Uint8Array.from(h.match(/../g),x=>parseInt(x,16)),NostrTools.bip39English):NostrTools.entropyToMnemonic(Uint8Array.from(h.match(/../g),x=>parseInt(x,16)),NostrTools.bip39English)}")
    new=device('index.html','alice2',False); P.append(new); new.evaluate(OPEN_D); new.wait_for_selector('#hm-go'); new.click('#hm-restore'); new.fill('#hm-rw',words); new.click('#hm-rwo')
    for _ in range(60):
        pump(P,500)
        if new.evaluate("()=>HM.api.profile().name")=='Alice': break
    ok('words bring back the ID',new.evaluate("HM.api.me()")==A); ok('...the name',new.evaluate("HM.api.profile().name")=='Alice')
    ok('...contacts and messages',new.evaluate("b=>!!HM.api.contacts()[b]",B) and any(m['t']=='hi Bob' for m in ch(new,B)),ch(new,B)[:3])
    # ---- what a relay can link: each connection shows either who you are, or what you do, never both
    tags=lambda m:[t[1] for t in m[1]['tags'] if t[0]=='p'] if m[0]=='EVENT' else [x for f in m[2:] if isinstance(f,dict) for x in f.get('#p',[])]
    lanes={l for _,l,_,_ in sent}; ok('separate connections for inbox, outgoing messages and backup',{'','out','bk'}<=lanes,lanes)
    inbox=[(me,m) for me,l,m,_ in sent if l=='' and m[0]=='EVENT' and m[1]['kind']==1059]; ok('inbox connection never carries a message to someone else',inbox and all(tags(m)==[me] for me,m in inbox),[tags(m) for me,m in inbox][:3])
    other=[(me,l,m) for me,l,m,_ in sent if l in ('out','sub','bk') and m[0]!='CLOSE']; ok('the other connections never name you',other and all(me not in json.dumps(m) for me,l,m in other if me),[(l,json.dumps(m)[:160]) for me,l,m in other if me and me in json.dumps(m)][:3])
    ok('backup only on its own connection',all(l=='bk' for _,l,m,_ in sent if '30078' in json.dumps(m)),{l for _,l,m,_ in sent if '30078' in json.dumps(m)})
    # ---- hidden details in recordings
    vid=lambda n:alice.evaluate("""async b=>{const u=Uint8Array.from(atob(b),c=>c.charCodeAt(0)),f=await HM.api.cleanVideo(new File([u],'x.mp4',{type:'video/mp4'})),r=new Uint8Array(await f.arrayBuffer());let s='';for(const x of r)s+=String.fromCharCode(x);return btoa(s)}""",base64.b64encode(open(os.path.join(UI,'..','tests','fixtures',n),'rb').read()).decode())
    for n in ('located.mp4','located.mov'):
        raw=open(os.path.join(UI,'..','tests','fixtures',n),'rb').read(); out=base64.b64decode(vid(n)); open('/tmp/clean-'+n,'wb').write(out)
        ok(n+': place, comment and date are gone, picture and sound untouched',len(out)==len(raw) and b'SECRET' in raw and b'SECRET' not in out and b'30.33' not in out and raw[raw.find(b'mdat'):raw.find(b'mdat')+4000]==out[out.find(b'mdat'):out.find(b'mdat')+4000])
    # ---- vault on a page: offer to fill, then to save
    pc.evaluate("async()=>{closeDock();closePanel();await openTab('https://example.com/login')}"); pump(P,800)
    pc.evaluate("()=>{const t=tab(cur);t.url='https://example.com/login';window.__forms=JSON.stringify({host:'evil.test',has:true,user:'',pass:''})}"); pump(P,3500)
    cards=lambda:pc.evaluate("()=>POP.map(c=>c.title+' | '+c.action)")
    ok('offers to fill a saved login',any('Sign in to example.com | Fill' in c for c in cards()),cards())
    pc.evaluate("()=>POP.find(c=>c.id==='vault').onAction()"); pump(P,400); ok('fills only when tapped, with the right login',pc.evaluate('window.__filled')=={'u':'bob','p':'newer-Pass!9','h':'example.com'},pc.evaluate('window.__filled'))
    pc.evaluate("()=>{popClear();window.__forms=JSON.stringify({has:true,user:'second@x.com',pass:'Typed-Pass-77'})}"); pump(P,2500)
    pc.evaluate("()=>{window.__forms=JSON.stringify({has:false})}"); pump(P,2500)
    ok('offers to save after signing in',any('Save this login? | Save' in c for c in cards()),cards())
    pc.evaluate("()=>POP.find(c=>c.id==='vault').onAction()"); pump(P,1500); ok('saved under the real site, not what the page claims','example.com|second@x.com|Typed-Pass-77' in have(pc) and not any('evil' in x for x in have(pc)),have(pc))
    ok('no page errors',not errs,errs[:4]); rej=[r for pg in P for r in pg.evaluate('window.__rej')]; ok('no unhandled errors',not rej,rej[:3])
srv.kill(); sys.exit(1 if fails else 0)
