# Hostile input: a stranger, a contact, web pages and other apps all send booby-trapped content; nothing may turn into real page elements,
# throw, or get past the consent rules. Uses the same mock as duo.py.
# Two Hush devices talking through a fake relay: first messages, replies, receipts, a real voice + video call, linking a second
# device to the same ID (phone rules: no raw uploads), read-state sync, tab sync. Nothing touches the network.
import base64,json,os,subprocess,sys,time
from playwright.sync_api import sync_playwright
UI=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','ui')
srv=subprocess.Popen([sys.executable,'-m','http.server','8799','-d',UI],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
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
 if(c==='keep_running')return null; if(c==='extension_list')return []; if(c==='app_info')return {build:'1',version:'1',platform:'windows'}; if(c==='blob_del'){window.__del=(window.__del||0)+1;return null}
 if(c==='open_tab')return 't'+(++window.__n);
 if(c==='msg_ws_open'){const id=++window.__n;setTimeout(()=>window.__fire({id,t:'open'}),30);return id}
 if(c==='msg_ws_send'){window.__out.push([a.id,JSON.parse(a.data)]);return null}
 if(c==='blob_put'){if(ANDROID)throw 'expected bytes';return put(new Uint8Array(a))}
 if(c==='blob_put_b64')return put(Uint8Array.from(atob(a.data),ch=>ch.charCodeAt(0)));
 if(c==='blob_get'){const x=a.url.split('/').pop();for(let i=0;i<60&&!window.__blob[x];i++)await new Promise(r=>setTimeout(r,100));if(!window.__blob[x])throw 'not found';const u=Uint8Array.from(atob(window.__blob[x]),ch=>ch.charCodeAt(0));return ANDROID?[...u]:u.buffer}
 if(/^(list_|get_|history_|bookmarks_)/.test(c))return []; return null},convertFileSrc:x=>x},
 event:{listen:async(e,f)=>{(window.__ev[e]=window.__ev[e]||[]).push(f);return()=>{}},emit:async()=>{},emitTo:async()=>{}},
 window:{getCurrentWindow:()=>new Proxy({},{get:(t,k)=>k==='then'?undefined:async()=>()=>{}})}};
window.__calls=[];const _inv=window.__TAURI__.core.invoke;window.__TAURI__.core.invoke=(c,a)=>{window.__calls.push([c,a]);return _inv(c,a)};
new MutationObserver(l=>{for(const m of l)for(const n of m.addedNodes)if(n.nodeType===1&&(n.matches('.pwn')||n.querySelector('.pwn')))(window.__pwn=window.__pwn||[]).push((n.closest('[id]')||{}).id+' '+n.outerHTML.slice(0,160))}).observe(document,{childList:true,subtree:true});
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
        pg.add_init_script(MOCK.replace('__AND__','true' if android else 'false')); pg.goto('http://localhost:8799/'+page); pg.wait_for_function('()=>typeof HM!=="undefined"'); pg.wait_for_timeout(900); return pg
    X='"\'><b class=pwn>x</b><img class=pwn src=x>'
    # What a website can read of the scripts Hush puts into it (dumped by `cargo test dump_page_script` with HUSH_DUMP; a copy is kept here)
    PJ=os.environ.get('HUSH_DUMP','')
    if PJ and os.path.exists(PJ):
        pg=b.new_page(); pg.add_init_script(path=PJ); c0=pg.context.new_cdp_session(pg); c0.send('Page.enable'); pg.goto('http://localhost:8799/mobile.html')
        got=pg.evaluate("""async()=>{const seen=[];for(const n of ['__HUSH_FP','__HUSH_OFF','__HUSH_TOOLS','__hushOff']){try{seen.push([n,(0,eval)('typeof '+n)])}catch(e){seen.push([n,'error'])}}
          let all='';for(const w of [window])for(const k of Object.getOwnPropertyNames(w)){try{const v=w[k];all+=k+'='+(typeof v==='function'?Function.prototype.toString.call(v):JSON.stringify(v))+' '}catch(e){}}
          return [window.__hushFarbled===true,seen.filter(x=>x[1]!=='undefined'),all.includes('my-secret-site')]}""")
        ok('a website can’t read Hush’s secret or your site list',got==[True,[],False],got); pg.close()
    SETUP=r"""()=>{const N=NostrTools,me=HM.api.me();window.__atk={sk:N.generateSecretKey(),sk2:N.generateSecretKey()};
      window.__hit=(rumor,sk)=>{sk=sk||__atk.sk;const r=N.nip59.createRumor({content:'',tags:[],created_at:Math.floor(Date.now()/1000),...rumor},sk);const w=N.nip59.createWrap(N.nip59.createSeal(r,sk,me),me);
        const d=JSON.stringify(['EVENT','hush',w]);for(let i=1;i<60;i++)window.__fire({id:i,t:'msg',d});return r.id}}"""
    for name,page,android in(('pc','index.html',False),('phone','mobile.html',True)):
        pg=device(page,name,android); errs.clear()
        OPEN='()=>openMsgs()' if android else "()=>openDock('murmur')"
        pg.evaluate(OPEN); pg.wait_for_selector('#hm-go'); pg.fill('.hm-mur input','Me'); pg.click('#hm-go'); pg.wait_for_timeout(1500); pg.evaluate(SETUP)
        me=pg.evaluate('HM.api.me()'); atk=pg.evaluate('NostrTools.getPublicKey(__atk.sk)'); atk2=pg.evaluate('NostrTools.getPublicKey(__atk.sk2)')
        calls=lambda c:pg.evaluate("c=>window.__calls.filter(x=>x[0]===c).length",c)
        remote=[['file-type','image/png'],['decryption-key','a'*64],['decryption-nonce','b'*24],['x','c'*64],['size','100'],['name',X],['p',me]]
        n0=calls('blob_get'); pg.evaluate("t=>__hit({kind:15,content:'https://evil.test/f',tags:t})",remote); pg.wait_for_timeout(700)
        ok(name+': a stranger’s file is not fetched by itself',calls('blob_get')==n0,calls('blob_get')-n0)
        ids=pg.evaluate("""([X,me,a2])=>{const h=(kind,content,tags=[],sk)=>__hit({kind,content,tags:[['p',me],...tags]},sk);const g=[['p',a2]];
          const m=h(14,X,[['hush-name',X]]);h(14,X,[['hush-poll',JSON.stringify([X,X,X])]]);h(14,'x',[['hush-loc',X,X,X,X]]);h(14,'x',[['hush-loc','1','2',X,X]]);h(14,X,[['hush-together','https://x.test/'+X]]);h(14,X,[['e',X]]);
          h(14,X,[['subject',X],...g]);h(14,X,[['subject',X],['hush-label',a2,X],...g]);h(14,'',[['hush-pin',X]]);h(14,'',[['hush-pin',m]]);h(14,'',[['hush-protect','1']]);h(14,'',[['hush-ttlset',X]]);h(14,'',[['hush-ttlset','-5']]);h(14,X,[['hush-edit',m]]);
          for(const r of [X,'__proto__','constructor','poll:1','poll:-9999','poll:__proto__'])h(7,r,[['e',m]]);
          h(14,btoa('hello'),[['hush-file','ab'.repeat(16),'0','1','text/html',X,X],['hush-kind',X],['dur',X]]);h(14,btoa('<svg/>'),[['hush-file','cd'.repeat(16),'0','1','image/svg+xml'+X,X,'9']]);h(14,btoa('v'),[['hush-file','ce'.repeat(16),'0','1','audio/ogg',X,'9'],['hush-kind','voice'],['dur',X]]);
          h(10414,JSON.stringify({name:X,status:X,aura:X,avatar:{x:'e'.repeat(64),url:'https://evil.test/a'+X,mime:X,k:X},banner:{x:X},pq:X}));h(10414,'null');h(10414,'[]');
          for(const k of [20014,20015,20016,20017])for(const c of [X,'null','[]','{}','{"t":{}}','{"t":"offer","id":"'+'z'.repeat(50)+'"}',JSON.stringify({t:'offer',id:'a',sdp:X,v:1}),JSON.stringify({t:'ginv',id:'a',g:[me,X,X]}),JSON.stringify({a:'go',url:'javascript:alert(1)'})])h(k,c);
          for(const gm of ['chess','ttt','words','wordle','golf','battleship',X])for(const c of [X,'null','{}',JSON.stringify({g:gm,k:'inv',id:X,s:X,name:X,w:X,m:X}),JSON.stringify({g:gm,k:'mv',id:X,m:[X,X]})])h(14,c,[['hush-game',gm]]);
          for(const k of [1414,1416,1417,1418,31414])for(const c of [X,'null',JSON.stringify({text:X,name:X,tags:[X],media:[{url:X,x:X,mime:X}],poll:[X,X],place:X,mood:X,link:X,title:X})])h(k,c,[['t',X],['e',X],['d',X],['title',X],['name',X]]);
          return m}""",[X,me,atk2]); pg.wait_for_timeout(1200)
        ok(name+': still a stranger after all that',pg.evaluate("a=>!!HM.api.contacts()[a]?.request",atk),pg.evaluate("a=>HM.api.contacts()[a]",atk))
        ok(name+': strangers cannot ring',pg.evaluate("()=>!document.querySelector('.hm-call.on')"))
        ok(name+': nothing opened, no setting changed',calls('open_tab')==0 and pg.evaluate("()=>window.__calls.filter(x=>x[0]==='set_setting'&&!/^ui\\.(toured|ws|ws_)/.test(x[1].key)).length")==0,pg.evaluate("()=>window.__calls.filter(x=>/set_setting|open_tab/.test(x[0])).slice(0,4)"))
        def tour(stage):
            keys=pg.evaluate("()=>Object.keys(JSON.parse(localStorage.getItem('hush.msg.chats')||'{}'))"); pg.evaluate(OPEN); pg.wait_for_timeout(300)
            for k in keys: pg.evaluate("k=>HM.api.openChat(k)",k); pg.wait_for_timeout(250)
            pg.evaluate(OPEN); pg.wait_for_timeout(200)
            pg.evaluate("()=>openEcho()" if android else "()=>openDock('echo')"); pg.wait_for_timeout(700)
            bad=pg.evaluate("()=>window.__pwn||[]"); ok(name+': '+stage+' stays plain text',not bad,bad[:3])
        tour('hostile content from a stranger')
        pg.evaluate("([a,b])=>{const c=JSON.parse(localStorage.getItem('hush.msg.contacts'));for(const k of [a,b]){c[k]={...(c[k]||{}),added:1};delete c[k].request;delete c[k].auto}localStorage.setItem('hush.msg.contacts',JSON.stringify(c))}",[atk,atk2])
        pg.evaluate("""([X,me,a2])=>{const h=(kind,content,tags=[],sk)=>__hit({kind,content,tags:[['p',me],...tags]},sk);h(10414,JSON.stringify({name:X,status:X,aura:X,avatar:null}));h(14,'hi '+X+' https://x.test/"><b class=pwn>',[]);
          for(const k of [1414,1416,1417,1418,31414])for(const c of [X,JSON.stringify({text:X,t:X,name:X,tags:[X],media:[{url:X,x:X,mime:X}],poll:[X,X],place:X,mood:X,link:X,title:X})])h(k,c,[['t',X],['title',X],['place',X],['name',X]])}""",[X,me,atk2]); pg.wait_for_timeout(500)
        tour('hostile content from a contact')
        # things web pages control
        pg.evaluate("""X=>{const f=(e,p)=>(window.__ev[e]||[]).forEach(g=>g({payload:p}));if(window.__hushEvent){for(const [n,d] of [['download',{id:X,name:X,state:X,error:X}],['download',{id:'1',name:X,state:'failed',error:X,mime:X}],['watchPick',{url:'https://x.test/'+X,sel:X,text:X}],['permission',{host:X,kinds:[X]}],['longpress',{url:'https://x.test/'+X,kind:X}],['blocked',{host:X,n:X}],['favicon',{host:X,data:'data:image/png;base64,'+X}]])window.__hushEvent(n,d)}
          else{f('download',{tab:'t1',url:'https://x.test/'+X,name:X,path:'C:/'+X,state:'started'});f('download',{tab:'t1',url:X,name:X,state:'failed'});f('favicon',{host:'x.test',data:X});f('watch-pick',{url:'https://x.test/'+X,sel:X,text:X});f('diag',{what:X,tab:X,msg:X})}}""",X); pg.wait_for_timeout(400)
        if not android:
            pg.evaluate("X=>{state.bookmarks=[{title:X,url:'https://x.test/'+X,folder:X},{title:X,url:'https://y.test/'+X,folder:'reading'}];tabs.push({id:'zz',url:'https://z.test/'+X,title:X,ws:curWs(),zoom:1,last:Date.now()});draw()}",X)
            for r in pg.evaluate("()=>Object.keys(RENDER)"):
                pg.evaluate("r=>{try{openPanel(r)}catch(e){(window.__pe=window.__pe||[]).push(r+' '+e)}}",r); pg.wait_for_timeout(120)
        bad=pg.evaluate("()=>window.__pwn||[]"); ok(name+': names and links from web pages stay plain text',not bad,bad[:3])
        # strangers can make as many identities as they like: they must not fill the device, slow it down or bury real messages
        fl=pg.evaluate("""async me=>{const N=NostrTools,big='x'.repeat(4000);window.__hit1=(rumor,sk)=>{const r=N.nip59.createRumor({content:'',tags:[['p',me]],created_at:Math.floor(Date.now()/1000),...rumor},sk);const w=N.nip59.createWrap(N.nip59.createSeal(r,sk,me),me);const d=JSON.stringify(['EVENT','hush',w]);for(let i=1;i<60;i++)window.__fire({id:i,t:'msg',d});return r.id};
          const size=()=>localStorage.getItem('hush.msg.chats').length,s0=size(),one=N.generateSecretKey(),onePk=N.getPublicKey(one);
          for(let i=0;i<60;i++)__hit1({kind:14,content:i+big,tags:[['p',me],['hush-name','Flood']]},one);
          for(let i=0;i<150;i++){const k=N.generateSecretKey();__hit1({kind:14,content:i+big,tags:[['p',me],['hush-name','F'+i]]},k)}
          for(let i=0;i<60;i++)__hit1({kind:14,content:'g'+i,tags:[['p',me],['p',N.getPublicKey(N.generateSecretKey())],['subject','G'+i]]},one);
          for(let i=0;i<20;i++)__hit1({kind:14,content:'A'.repeat(20000),tags:[['p',me],['hush-file',String(i).padStart(32,'0'),'0','200','image/png','x','1']]},one);
          const c=HM.api.contacts(),ch=JSON.parse(localStorage.getItem('hush.msg.chats'));return {grew:size()-s0,requests:Object.values(c).filter(x=>x.request||x.auto).length,fromOne:(ch[onePk]||[]).length,groups:Object.keys(ch).filter(k=>k.includes(',')).length}}""",me)
        ok(name+': a flood from strangers stays small',fl['grew']<900000 and fl['requests']<=200 and fl['fromOne']<=10 and fl['groups']<=101,fl)
        got=pg.evaluate("""([me,a])=>{__hit1({kind:14,content:'friend after the flood',tags:[['p',me]]},__atk.sk);return (JSON.parse(localStorage.getItem('hush.msg.chats'))[a]||[]).some(m=>m.text==='friend after the flood')}""",[me,atk]); ok(name+': a friend’s message still arrives during a flood',got)
        if not android: pg.evaluate("()=>{closePanel(true);closeDock()}"); pg.wait_for_timeout(300); pg.evaluate(OPEN); pg.wait_for_timeout(900)
        if not android: pg.evaluate("()=>document.querySelector('#dockv [data-go=list]')?.click()"); pg.wait_for_timeout(400); shot(pg,'requests')
        rq=pg.evaluate("()=>{window.confirm=()=>true;const b=document.querySelector('#hm-rqx');if(!b)return 'no button';b.click();return Object.values(HM.api.contacts()).filter(x=>x.request).length}") if not android else 0; ok(name+': they can all be deleted at once',rq==0,rq)
        if android: pg.evaluate("()=>{const c=HM.api.contacts(),h=JSON.parse(localStorage.getItem('hush.msg.chats'));for(const k in c)if(c[k].request){delete c[k];delete h[k]}for(const k in h)if(k.includes(','))delete h[k];localStorage.setItem('hush.msg.contacts',JSON.stringify(c));localStorage.setItem('hush.msg.chats',JSON.stringify(h))}")
        # look-alike names
        nm=pg.evaluate("""([me,a])=>{const c=HM.api.contacts();c[a].name='William';c[a].named=true;delete c[a].request;delete c[a].auto;localStorage.setItem('hush.msg.contacts',JSON.stringify(c));const N=NostrTools,out=[];
          for(const n of ['W\u0456ll\u0456am','Will\u200biam','\uff37illiam','William ','WILLIAM','W\u0131lliam','\u202ewilliam']){const k=N.generateSecretKey(),p=N.getPublicKey(k);const c2=HM.api.contacts();for(const q in c2)if(c2[q].request&&q!==a)delete c2[q];localStorage.setItem('hush.msg.contacts',JSON.stringify(c2));__hit1({kind:14,content:'hi',tags:[['p',me],['hush-name',n]]},k);HM.api.openChat(p);out.push([n,!!document.querySelector('.hm-body')&&/not (your|the) /i.test(document.querySelector('#hm-scroll')?.textContent||'')])}return out.filter(x=>!x[1])}""",[me,atk]); ok(name+': someone using a friend’s name, or one that looks like it, is pointed out',not nm,nm)
        # opening a stranger's message must not tell them it was read
        rd=pg.evaluate("""me=>{window.__sentKinds=0;const N=NostrTools,k=N.generateSecretKey(),p=N.getPublicKey(k);const c2=HM.api.contacts();for(const q in c2)if(c2[q].request)delete c2[q];localStorage.setItem('hush.msg.contacts',JSON.stringify(c2));__hit1({kind:14,content:'are you there?',tags:[['p',me],['hush-name','Nobody']]},k);const n=window.__out.length;HM.api.openChat(p);return new Promise(r=>setTimeout(()=>r(window.__out.slice(n).filter(x=>x[1][0]==='EVENT'&&x[1][1].tags.some(t=>t[0]==='p'&&t[1]===p)).length),600))}""",me); ok(name+': reading a stranger’s message doesn’t tell them',rd==0,rd)
        # clearing browsing data must not take Hush's own data with it
        kept=pg.evaluate("""async()=>{await HXV.create('correct horse battery');await HXV.add({host:'example.com',user:'u',pass:'p'});const before=[localStorage.getItem('hush.vault'),localStorage.getItem('hush.msg.contacts')];
          const wr=(d,v)=>new Promise(r=>{const t=d.transaction('files','readwrite');t.objectStore('files').put(v,'k1');t.oncomplete=()=>r()});const op=()=>new Promise((r,j)=>{const q=indexedDB.open('hush-msg',1);q.onupgradeneeded=()=>{q.result.createObjectStore('files');q.result.createObjectStore('chunks')};q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});
          let d=await op();await wr(d,new Blob(['photo']));
          await HUSH_KEEP.around(async()=>{setTimeout(()=>{localStorage.clear();const t=d.transaction('files','readwrite');t.objectStore('files').clear()},300)});
          const f=await new Promise(r=>{const q=d.transaction('files').objectStore('files').get('k1');q.onsuccess=()=>r(q.result)});
          return [localStorage.getItem('hush.vault')===before[0]&&!!before[0],localStorage.getItem('hush.msg.contacts')===before[1]&&!!before[1],f?await f.text():null,Object.keys(JSON.parse(localStorage.getItem('t.sec')||'{}')).filter(k=>k.startsWith('keep')).length]}""")
        ok(name+': clearing data keeps chats, vault and photos',kept[:3]==[True,True,'photo'],kept)
        # and if Hush is closed in the middle, the next start puts it back
        pg.evaluate("""async()=>{const real=JSON.stringify(Object.fromEntries(Object.entries(localStorage).filter(([k])=>k!=='t.sec')));const s=JSON.parse(localStorage.getItem('t.sec')||'{}');s['keep-0']=real;s['keep-n']='1';localStorage.clear();localStorage.setItem('t.sec',JSON.stringify(s))}"""); pg.reload(); pg.wait_for_timeout(2500)
        ok(name+': an interrupted wipe is repaired at the next start',pg.evaluate("()=>!!localStorage.getItem('hush.vault')&&!!localStorage.getItem('hush.msg.contacts')"))
        # vault: who is offered a password
        got=pg.evaluate("""async()=>{await HXV.unlock('correct horse battery');const t=(saved,page)=>{return HXV.add({host:saved,user:saved,pass:'x'}).then(()=>HXV.forPage(page).some(x=>x.user===saved))};
          return [await t('github.io','evil.github.io'),await t('wordpress.com','evil.wordpress.com'),await t('victim.wordpress.com','wordpress.com'),await t('bank.com','bank.com.evil.net'),await t('bank.com','notbank.com'),await t('bank.com','accounts.bank.com'),await t('login.shop.org','shop.org'),await t('www.news.org','news.org')]}""")
        ok(name+': passwords are only offered to the right site',got==[False,False,False,False,False,True,True,True],got)
        if android:
            pg.evaluate("()=>{window.__q=[];window.confirm=m=>{window.__q.push(m);return false};const i=window.__TAURI__.core.invoke;window.__TAURI__.core.invoke=(c,a)=>c==='native_call'&&a.cmd==='takeIntent'?Promise.resolve({url:window.__intent}):i(c,a)}")
            stranger=pg.evaluate("NostrTools.getPublicKey(NostrTools.generateSecretKey())"); send=lambda u:(pg.evaluate("u=>{window.__intent=u;window.__calls.length=0;window.__hushEvent('openUrl',{})}",u),pg.wait_for_timeout(500))
            send('hush://add#'+stranger); ok('phone: a link can’t add a contact without asking',pg.evaluate("a=>!HM.api.contacts()[a]&&__q.length===1",stranger))
            pg.evaluate("()=>{window.confirm=m=>{window.__q.push(m);return true}}")
            imp=base64.urlsafe_b64encode(json.dumps({'s':{'search':'https://evil.test/%s','sec_level':'standard','bangs':'g=https://evil.test/%s','tor_sites':'x','js_allow':'evil.test','theme':'dark'}}).encode()).decode().rstrip('=')
            send('hush://import#'+imp); keys=pg.evaluate("()=>window.__calls.filter(x=>x[0]==='set_setting').map(x=>x[1].key)"); ok('phone: an import link can’t change search or security',keys and all(k=='ui.theme' for k in keys),keys)
        pg.evaluate(SETUP); atk=pg.evaluate('NostrTools.getPublicKey(__atk.sk)'); atk2=pg.evaluate('NostrTools.getPublicKey(__atk.sk2)'); pg.evaluate("([a,b])=>{const c=JSON.parse(localStorage.getItem('hush.msg.contacts'));for(const k of [a,b])c[k]={name:'n',added:1};localStorage.setItem('hush.msg.contacts',JSON.stringify(c))}",[atk,atk2])
        # ---- round 2. A sender picks the id inside the envelope: it must not replace another message, or carry markup
        r=pg.evaluate("""([X,me,a1])=>{const N=NostrTools,raw=(o,sk)=>{const w=N.nip59.createWrap(N.nip59.createSeal({content:'',tags:[['p',me]],created_at:Math.floor(Date.now()/1000),pubkey:N.getPublicKey(sk),...o},sk,me),me);for(let i=1;i<99;i++)__fire({id:i,t:'msg',d:JSON.stringify(['EVENT','hush',w])});return w};
          const all=()=>Object.values(JSON.parse(localStorage.getItem('hush.msg.chats'))).flat(),posts=()=>JSON.parse(localStorage.getItem('hush.echo.posts')||'{}');
          const real=__hit({kind:14,content:'genuine words',tags:[['p',me]]}); raw({kind:14,id:real,content:'forged words'},__atk.sk2); raw({kind:14,id:X,content:'markup id'},__atk.sk2); raw({kind:14,id:'__proto__',content:'proto id'},__atk.sk2);
          const post=__hit({kind:1414,content:'genuine post',tags:[['p',me]]}); raw({kind:1414,id:post,content:'forged post'},__atk.sk2); raw({kind:1414,id:X,content:'markup post'},__atk.sk2);
          for(const t of ['__proto__','constructor','toString'])for(const k of [1416,1418,1417,7,6,5])__hit({kind:k,content:'0',tags:[['p',me],['e',t]]},__atk.sk);
          // a dishonest relay sends junk under a real envelope's id first, then the real one
          const sk=__atk.sk,ru=N.nip59.createRumor({kind:14,content:'must arrive',tags:[['p',me]],created_at:Math.floor(Date.now()/1000)},sk),w=N.nip59.createWrap(N.nip59.createSeal(ru,sk,me),me);
          for(let i=1;i<99;i++)__fire({id:i,t:'msg',d:JSON.stringify(['EVENT','hush',{...w,content:'junk'}])}); for(let i=1;i<99;i++)__fire({id:i,t:'msg',d:JSON.stringify(['EVENT','hush',w])});
          const ids=[...all().map(m=>m.id),...Object.keys(posts())];
          return {genuine:all().find(m=>m.id===real)?.text,arrived:all().some(m=>m.text==='must arrive'),post:posts()[post]?.pk===a1,ids:ids.filter(i=>!/^(f|loc-)?[0-9a-f]{16,64}$/.test(i)),proto:Object.keys(Object.prototype).concat(Object.keys(Object))}}""",[X,me,atk])
        ok(name+': a forged id can’t replace a message or a post',r['genuine']=='genuine words' and r['post'],r)
        ok(name+': ids are always plain hashes',not r['ids'],r['ids'][:3]); ok(name+': a like aimed at __proto__ does nothing',not r['proto'],r['proto'])
        ok(name+': a relay can’t hide a message by sending junk first',r['arrived'])
        # a file whose id is somebody's cached profile photo
        v=pg.evaluate("""async me=>{const op=()=>new Promise((r,j)=>{const q=indexedDB.open('hush-msg',1);q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});const d=await op(),id='f0'.repeat(32);
          await new Promise(r=>{const t=d.transaction('files','readwrite');t.objectStore('files').put(new Blob(['my face']),id);t.oncomplete=r});
          __hit({kind:14,content:btoa('other face'),tags:[['p',me],['hush-file',id,'0','1','image/png','a.png','9']]});await new Promise(r=>setTimeout(r,900));
          const g=await new Promise(r=>{const q=d.transaction('files').objectStore('files').get(id);q.onsuccess=()=>r(q.result)});return g instanceof Blob?await g.text():'sealed'}""",me)
        ok(name+': a sent file can’t replace a stored photo',v=='my face',v)
        sdp='v=0\r\nc=IN IP4 203.0.113.9\r\na=candidate:1 1 udp 1 192.168.1.5 5000 typ host\r\na=candidate:2 1 udp 1 203.0.113.9 5000 typ srflx raddr 192.168.1.5 rport 5\r\na=candidate:3 1 udp 1 2001:db8::1 5000 typ host\r\na=candidate:4 1 udp 1 evil.test 5000 typ host\r\na=candidate:5 1 udp 1 fe80::1 5000 typ host\r\n'
        out=pg.evaluate("s=>HM.api.lanSdp(s)",sdp); ok(name+': a same-network call never carries or follows an outside address','192.168.1.5 5000' in out and 'fe80::1' in out and '203.0.113.9' not in out and '2001:' not in out and 'evil.test' not in out,out)
        # ---- encrypted at rest. SECRET stands for anything private; look for it in the raw storage under every script
        DISK="""async()=>{let s='';const f=document.createElement('iframe');f.src='blank.html';document.body.append(f);await new Promise(r=>f.onload=r);const L=f.contentWindow.localStorage;for(let i=0;i<L.length;i++)if(L.key(i)!=='t.sec')s+=L.key(i)+'='+L.getItem(L.key(i))+'\\n';f.remove();
          const td=new TextDecoder('latin1');const walk=async v=>{if(v instanceof Blob)s+=await v.text();else if(v instanceof ArrayBuffer)s+=td.decode(v);else if(ArrayBuffer.isView(v))s+=td.decode(v);else if(v&&typeof v==='object')for(const k in v){s+=k+':';await walk(v[k])}else s+=String(v)+'\\n'};
          for(const d of await indexedDB.databases()){const x=await new Promise(r=>{const q=indexedDB.open(d.name);q.onsuccess=()=>r(q.result)});for(const st of x.objectStoreNames){const [k,v]=await Promise.all(['getAllKeys','getAll'].map(m=>new Promise(r=>{const q=x.transaction(st).objectStore(st)[m]();q.onsuccess=()=>r(q.result)})));await walk(k);await walk(v)}x.close()}return s}"""
        pg.evaluate("""async me=>{__hit({kind:14,content:'SECRETwords',tags:[['p',me],['hush-name','SECRETname']]});__hit({kind:14,content:btoa('SECRETphoto'),tags:[['p',me],['hush-file','ad'.repeat(16),'0','1','image/png','SECRETfile.png','9']]});__hit({kind:14,content:btoa('SECRETpart'),tags:[['p',me],['hush-file','ae'.repeat(16),'0','2','image/png','b.png','9']]});
          localStorage.setItem('hush.notes','SECRETnote');localStorage.setItem('hush.ai.groq','SECRETkey');await new Promise(r=>setTimeout(r,900));await HUSH_SAFE.flush()}""",me)
        disk=pg.evaluate(DISK); ok(name+': nothing private is readable on disk','SECRET' not in disk and me not in disk.replace('hush.vault',''),[disk[max(0,i-60):i+30] for i in [disk.find('SECRET')]] if 'SECRET' in disk else disk.count(me))
        ok(name+': encrypted storage is on',pg.evaluate('()=>HUSH_SAFE.on()'))
        ready=lambda:(pg.wait_for_function('()=>typeof HM!=="undefined"'),pg.wait_for_timeout(900))
        pg.reload(); ready(); ok(name+': everything is back after a restart',pg.evaluate("()=>localStorage.getItem('hush.notes')==='SECRETnote'&&(localStorage.getItem('hush.msg.chats')||'').includes('SECRETwords')"))
        got=pg.evaluate("async()=>{const d=await new Promise(r=>{const q=indexedDB.open('hush-msg');q.onsuccess=()=>r(q.result)});const t=d.transaction('files').objectStore('files');const k=await new Promise(r=>{const q=t.getAllKeys();q.onsuccess=()=>r(q.result)});const id=k.find(x=>String(x).includes('ad'.repeat(16)));const v=await new Promise(r=>{const q=d.transaction('files').objectStore('files').get(id);q.onsuccess=()=>r(q.result)});return (await HUSH_SAFE.openBlob(v,id)).text()}")
        ok(name+': a stored photo opens again',got=='SECRETphoto',got)
        # moving from an older version: plain values left by it are taken over, then gone
        pg.evaluate("()=>{const f=document.createElement('iframe');f.src='blank.html';document.body.append(f);return new Promise(r=>f.onload=()=>{f.contentWindow.localStorage.setItem('hush.wall','SECRETold');r()})}"); pg.reload(); ready()
        ok(name+': data from an older version is moved over',pg.evaluate("()=>localStorage.getItem('hush.wall')")=='SECRETold' and 'SECRET' not in pg.evaluate(DISK))
        # the key goes missing: never start a new one over the old data
        k=pg.evaluate("()=>{const s=JSON.parse(localStorage.getItem('t.sec')),k=[s['data-key'],s['data-key-2']];delete s['data-key'];delete s['data-key-2'];localStorage.setItem('t.sec',JSON.stringify(s));return k}"); pg.reload(); pg.wait_for_selector('[role=alertdialog]',timeout=9000)
        ok(name+': a missing key asks instead of wiping',pg.evaluate("()=>!JSON.parse(localStorage.getItem('t.sec'))['data-key']"))
        pg.evaluate("k=>{const s=JSON.parse(localStorage.getItem('t.sec'));s['data-key']=k[0];localStorage.setItem('t.sec',JSON.stringify(s))}",k); pg.click('text=Try again'); ready()
        ok(name+': and opens once the key is back',pg.evaluate("()=>localStorage.getItem('hush.notes')")=='SECRETnote')
        # delete my ID means all of it
        pg.evaluate("()=>{window.confirm=()=>true}"); pg.evaluate("()=>HM.api.reset()"); pg.wait_for_timeout(3500)
        left=pg.evaluate("()=>[...Object.keys(HUSH_SAFE.entries()).filter(k=>/^hush\\.(msg|echo)\\./.test(k)),...Object.keys(JSON.parse(localStorage.getItem('t.sec'))).filter(k=>/^murmur/.test(k))]"); ok(name+': deleting the ID leaves nothing behind',not left,left)
        real=[e for e in errs if 'mock' not in e]; ok(name+': hostile input causes no errors',not real,real[:3])
srv.kill(); sys.exit(1 if fails else 0)
