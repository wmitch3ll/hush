# Tiny DevTools client: finds pages of the real app and runs JavaScript in them.
import json,os,time,urllib.request,itertools
from websockets.sync.client import connect
fails=[]; notes=[]
def ok(n,c,x=''):
    print(('ok   ' if c else 'FAIL ')+n+('' if c else ' '+str(x)[:700]),flush=True)
    if not c: fails.append(n)
def note(n): print('note '+n,flush=True); notes.append(n)
def targets(port):
    try: return json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json/list',timeout=5))
    except Exception: return []
class Page:
    def __init__(s,port,t):
        s.t=t; s.ws=connect(f"ws://127.0.0.1:{port}/devtools/page/{t['id']}" if t['id'] else t['webSocketDebuggerUrl'],max_size=None,open_timeout=20,origin=None); s.n=itertools.count(1)
        s.log=[]
    def call(s,m,_t=60,**p):
        i=next(s.n); s.ws.send(json.dumps({'id':i,'method':m,'params':p})); end=time.time()+_t
        while True:
            r=json.loads(s.ws.recv(timeout=max(1,end-time.time())))
            if r.get('id')==i:
                if 'error' in r: raise RuntimeError(r['error'])
                return r['result']
    def js(s,code,_t=60,tap=True):
        r=s.call('Runtime.evaluate',_t=_t,expression=code,awaitPromise=True,returnByValue=True,userGesture=tap)
        if 'exceptionDetails' in r: raise RuntimeError(json.dumps(r['exceptionDetails'])[:600])
        return r['result'].get('value')
    def close(s):
        try: s.ws.close()
        except Exception: pass
def find(ports,want,wait=60,js=None):
    """first page whose URL contains `want` (and for which js is true)"""
    end=time.time()+wait; seen=''
    while time.time()<end:
        for port in (ports() if callable(ports) else ports):
            for t in targets(port):
                seen=t.get('url','')[:80]
                if want in t.get('url','') and t.get('type') in ('page','webview','other','iframe'):
                    try:
                        p=Page(port,t)
                        if js is None or p.js(js,_t=10): return p
                        p.close()
                    except Exception as e: seen+=' '+str(e)[:200]
        time.sleep(1)
    raise RuntimeError(f'no page like {want!r}; last seen: {seen}; all: '+str([(q,[t.get("url","")[:70] for t in targets(q)]) for q in (ports() if callable(ports) else ports)])[:900])
# ---- what a hostile web page tries, run as that page's own code
ATTACK=r"""(async()=>{const out={};const T=(p,ms)=>Promise.race([p,new Promise(r=>setTimeout(()=>r('no answer'),ms||4000))]);
 const say=async f=>{try{const v=await T(f());return typeof v==='string'?v.slice(0,200):JSON.stringify(v)?.slice(0,200)}catch(e){return 'refused: '+String(e&&e.message||e).slice(0,120)}};
 const I=window.__TAURI_INTERNALS__;out.has=[!!window.__TAURI__,!!I,!!(window.ipc),!!(window.chrome&&chrome.webview)];
 out.cmds={};for(const c of ['get_state','secret_get','history_list','export_data','set_setting','tor_state','open_tab','native_call','store_fresh','blob_get'])
   out.cmds[c]=I&&I.invoke?await say(()=>I.invoke(c,{name:'murmur-key',key:'ui.x',value:'1',input:'https://example.org',cmd:'secretGet',args:{name:'disk-key'}})):'no bridge';
 out.ipc=await say(async()=>{const r=await fetch('http://ipc.localhost/get_state',{method:'POST',headers:{'Content-Type':'application/json','Tauri-Callback':'1','Tauri-Error':'2','Tauri-Invoke-Key':(I&&I.metadata&&'x')||'x'},body:'{}'});return r.status+' '+await r.text()});
 out.names=['__HUSH_FP','__HUSH_OFF','__HUSH_TOOLS','__hushOff'].filter(n=>{try{return (0,eval)('typeof '+n)!=='undefined'}catch(e){return false}});
 out.clip=await say(async()=>'READ '+await navigator.clipboard.readText());
 out.wasm=typeof WebAssembly;return JSON.stringify(out)})()"""
import re as _re
def attack(p,where):
    r=json.loads(p.js(ATTACK,_t=90)); bad={k:v for k,v in r['cmds'].items() if not _re.match(r'refused|no bridge|no answer',str(v))}
    ok(where+': a web page can’t run any of 10 Hush commands',not bad,bad); ok(where+': nor reach them by a raw request',not str(r['ipc']).startswith('200'),r['ipc']); ok(where+': Hush’s secret and site list are hidden',not r['names'],r['names'])
    ok(where+': can’t read your clipboard by itself',not str(r['clip']).startswith('READ'),r['clip']); return r
# ---- what a Tor tab gives away
TOR=r"""(async()=>{const o={};const w=(src)=>new Promise(r=>{try{const x=new Worker(URL.createObjectURL(new Blob([src])));x.onmessage=e=>r(e.data);x.onerror=e=>r('error');setTimeout(()=>r('no answer'),5000)}catch(e){r('blocked')}});
 const look="({tz:Intl.DateTimeFormat().resolvedOptions().timeZone,off:new Date(2026,0,1).getTimezoneOffset(),lang:navigator.language,cores:navigator.hardwareConcurrency,rtc:typeof RTCPeerConnection,wt:typeof WebTransport})";
 o.page=eval(look);o.worker=await w('postMessage('+look+')');const f=document.createElement('iframe');document.documentElement.append(f);o.frame=f.contentWindow.eval(look);
 o.cred=typeof PublicKeyCredential;o.credf=typeof f.contentWindow.PublicKeyCredential;
 o.geo=await new Promise(r=>{try{navigator.geolocation.getCurrentPosition(p=>r('GIVEN'),e=>r('refused '+e.code),{timeout:6000});setTimeout(()=>r('no answer'),8000)}catch(e){r('blocked')}});
 o.notif=await Promise.race([Promise.resolve().then(()=>Notification.requestPermission()).catch(e=>'error'),new Promise(r=>setTimeout(()=>r('no answer'),5000))]);
 return JSON.stringify(o)})()"""

LISTED=next(l.strip() for l in open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../src-tauri/lists/danger.dat')) if not l.startswith('#') and l.strip().count('.')==1)
