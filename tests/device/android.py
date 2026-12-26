# Runs the real Hush app in an Android emulator and attacks it. Expects adb, a booted emulator (rooted image) and a debug APK already installed.
import os,re,subprocess,sys,time,json,uuid
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); from cdp import *
P='app.hush.browser'; CAP=sys.argv[1]
def adb(*a,t=60): return subprocess.run(['adb',*a],capture_output=True,text=True,errors='ignore',timeout=t).stdout
def sh(c,t=60): return adb('shell',c,t=t)
def ports():
    o=[]; adb('forward','--remove-all')
    for i,s in enumerate(sorted(set(re.findall(r'@(webview_devtools_remote_\d+)',sh('cat /proc/net/unix'))))): adb('forward',f'tcp:{9300+i}','localabstract:'+s); o.append(9300+i)
    return o
def start():
    sh(f'am start -W -n {P}/.MainActivity'); return find(ports,'tauri.localhost',120,"typeof go==='function'&&typeof HM!=='undefined'")
def stop(): sh(f'am force-stop {P}'); time.sleep(2)
def disk(*w): return [x for x in sh(f"su 0 grep -rlaE '{'|'.join(w)}' /data/data/{P} /sdcard/Android/data/{P} 2>/dev/null").split('\n') if x.strip()]
def dns(n):
    subprocess.run(['sync']); return n.encode() in open(CAP,'rb').read()
adb('root'); time.sleep(3); adb('wait-for-device')
note('WebView '+' '.join(re.findall(r'Current WebView package.*',sh('dumpsys webviewupdate')))); note('Android '+sh('getprop ro.build.version.release').strip())
for x in('POST_NOTIFICATIONS','ACCESS_FINE_LOCATION','ACCESS_COARSE_LOCATION','CAMERA','RECORD_AUDIO'): sh(f'pm grant {P} android.permission.{x}')
ui=start(); ok('the app starts',True); ok('encrypted storage is on',ui.js('HUSH_SAFE.on()'))
ui.js("""(async()=>{localStorage.setItem('hush.notes','SECRETnote');await HUSH_SAFE.flush();await inv('set_setting',{key:'ui.history',value:'on'});await inv('bookmark_add',{title:'SECRETmark',url:'https://secretmark.example/',folder:''});await inv('history_add',{url:'https://secrethist.example/',title:'SECREThist'})})()"""); time.sleep(3)
f=sh(f"su 0 find /data/data/{P} -name store.json").strip(); ok('settings and bookmarks file is encrypted',sh(f"su 0 head -c 5 '{f}'").startswith('HUSH1'),f)
h=disk('SECRETnote','SECRETmark','SECREThist','secretmark.example','secrethist.example'); ok('no private text is readable on disk',not h,h)
ui.js("document.querySelector('#wl')?.remove();touring=false;syncNative();1")
# normal page
def visit(u,want=None): ui.js(f"go({json.dumps(u)})"); return find(ports,want or u,70)
pg=visit('https://example.com/'); time.sleep(3); a=attack(pg,'normal tab'); note('bridge objects in a page: '+str(a['has'])); note('engine '+pg.js('navigator.userAgent'))
LINK="(()=>{for(const r of ['dns-prefetch','preconnect']){const l=document.createElement('link');l.rel=r;l.href='https://NAME-'+r+'.example.com';document.documentElement.append(l)};const i=new Image();i.src='https://NAME-image.example.com/x.png';return 1})()"
pg.js(LINK.replace('NAME','ctl')); time.sleep(6); note('normal tab lookups on the network: '+str({r:dns('ctl-'+r) for r in('dns-prefetch','preconnect','image')})); ok('the network recording works',dns('ctl-image'))
pg.js("window.scrollTo(0,50);1")
ui.js(f"go('https://login.{LISTED}/')"); dp=find(ports,LISTED,40); time.sleep(2); ok('a dangerous site is replaced by a warning','looks dangerous' in dp.js('document.body.innerText'),dp.js('document.body.innerText')[:200]); ok('and never contacted',not dns(LISTED.split('.')[0]))
dp.js("setTimeout(()=>{location.href='hush-danger://open'},100);1",tap=False); time.sleep(3); tt=[(t.get('title'),t['url'][:60]) for q in ports() for t in targets(q)]; ok('a script can’t press “Open it anyway”',any(a=='Dangerous site' for a,_ in tt),tt); dp.close(); ui=find(ports,'tauri.localhost',30)
# a redirect must not get around the checks (Android hides redirects from the place where addresses are checked)
import urllib.request,urllib.error
def redirects(b):
    class No(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*a): return None
    try: urllib.request.build_opener(No).open(urllib.request.Request(b+'/redirect-to?url=https%3A%2F%2Fdzredir.'+LISTED+'%2F',headers={'User-Agent':'Mozilla/5.0'}),timeout=20); return False
    except urllib.error.HTTPError as e: note(f'{b}: {e.code} {e.headers.get("Location")}'); return e.code in(301,302,303,307,308) and LISTED in (e.headers.get('Location') or '')
    except Exception as e: note(f'{b}: {str(e)[:80]}'); return False
BASE=next((b for b in('https://nghttp2.org/httpbin','https://httpbun.com','https://postman-echo.com','https://httpbingo.org','https://eu.httpbin.org') if redirects(b)),None); ok('a public redirect service is available for the tests',BASE); BASE=BASE or 'https://httpbin.org'
RED=BASE+'/redirect-to?url='
hp=visit(BASE+'/headers'); time.sleep(2); hd=hp.js('document.body.innerText'); h2=str(hp.js("fetch('/headers?2').then(r=>r.text())",_t=30)); note('engine says: '+str(set(re.findall(r'app name header: .*',sh('logcat -d'))))); note('app name in headers: '+str([re.findall(r'.{0,40}(?:hush|requested-with).{0,60}',x,re.I) for x in(hd,h2)]))
ok('sites are not told which app this is (X-Requested-With)','user-agent' in hd.lower() and 'user-agent' in h2.lower() and not re.search('hush',hd+h2,re.I)); hp.close(); ui=find(ports,'tauri.localhost',30)
man=subprocess.run("$(ls -d $ANDROID_HOME/build-tools/* | tail -1)/aapt dump xmltree hush-debug.apk AndroidManifest.xml",shell=True,capture_output=True,text=True).stdout; mi=man.find('MetricsOptOut'); ok('the web engine’s usage statistics are turned off',mi>0 and '0xffffffff' in man[mi:mi+200],man[mi-50:mi+200])
def go(u): ui.js(f"go({json.dumps(u)})")
def titles(): return [(t.get('title'),t['url'][:80]) for q in ports() for t in targets(q)]
p0=visit(RED+'https%3A%2F%2Fexample.org%2F%3Fctl','example.org/?ctl'); ok('the redirect itself works',p0.js('location.host')=='example.org'); p0.close(); ui=find(ports,'tauri.localhost',30); go(RED+'https%3A%2F%2Fdzredir.'+LISTED+'%2F'); time.sleep(12); tt=titles(); ok('a redirect to a dangerous site is replaced by the warning too',any(a=='Dangerous site' for a,_ in tt),tt); note('early lookup of a dangerous redirect target: '+str(dns('dzredir')))
ui=find(ports,'tauri.localhost',30); ui.js("setPref('tor_sites','example.net');window.__sf=setTor;window.torFor=async u=>{window.__tf=u};1"); go(RED+'https%3A%2F%2Fzzredir.example.net%2F'); time.sleep(12)
tt=titles(); ok('always-through-Tor also holds after a redirect',any(a=='Tor' for a,_ in tt),tt); ok('and the site’s name is not even looked up',not dns('zzredir'))
pg=visit('https://example.com/?emb','example.com/?emb'); pg.js("for(const r of ['dns-prefetch','preconnect']){const l=document.createElement('link');l.rel=r;l.href='https://zz'+r+'.example.net';document.head.append(l)};new Image().src='https://zzimage.example.net/x.png';1"); time.sleep(6); r5={k:dns('zz'+k) for k in('preconnect','image')}; ok('nor when another page embeds it or connects early',not any(r5.values()),r5); note('dns-prefetch of an always-Tor site: '+str(dns('zzdns-prefetch'))); ui=find(ports,'tauri.localhost',30); ui.js("setPref('tor_sites','');1")
# one bad page must not take Hush down with it, and must not run in the same process as Hush's own screens
def procs(): return sorted(set(re.findall(r'(\S*sandboxed_process\S*)',sh('ps -A -o PID,NAME'))))
pc=visit('https://example.com/?crash','example.com/?crash'); time.sleep(2); pid0=sh(f'pidof {P}').split()[0]; note('page processes: '+str(procs())); ui=find(ports,'tauri.localhost',30); ui.js("window.__alive=1;1")
try: pc.call('Page.navigate',_t=8,url='chrome://crash')
except Exception as e: note('crash sent: '+str(e)[:100])
time.sleep(6); pid1=(sh(f'pidof {P}').split() or ['gone'])[0]; ok('a crashing page does not close Hush',pid0==pid1,(pid0,pid1))
if pid0!=pid1: ui=start(); ui.js("document.querySelector('#wl')?.remove();touring=false;syncNative();1")
else:
    ui=find(ports,'tauri.localhost',30); ok('Hush’s own screens keep running through it',ui.js('window.__alive')==1); tt=titles(); ok('the tab says what happened',any('stopped working' in str(a) for a,_ in tt),tt)
    c2=visit('https://example.com/?again','example.com/?again'); time.sleep(3); c2=find(ports,'example.com/?again',40,"document.title==='Example Domain'"); ok('and pages open again',c2.js('location.search').startswith('?again'),c2.js('location.href'))
# Hush's own downloader
def grab(u,wait=90):
    ui.js(f"native('downloadUrl',{{url:{json.dumps(u)},ua:'Mozilla/5.0'}}).then(()=>1)",_t=30); time.sleep(1)
    for _ in range(wait):
        d=json.loads(ui.js("JSON.stringify((HX.dl.all||[])[0]||null)") or 'null')
        if d and d['state'] in('done','failed'): break
        time.sleep(1)
    f=sh("ls -t /sdcard/Download | head -1").strip(); return d,sh(f"cat '/sdcard/Download/{f}'")
visit(BASE+'/cookies/set?hushc=SECRETC',BASE.split('//')[1]+'/cookies'); time.sleep(2); ui=find(ports,'tauri.localhost',30)
d,b=grab(BASE+'/cookies'); ok('a download works and is signed in on its own site',d and d['state']=='done' and 'SECRETC' in b,(d,b[:300]))
d,b=grab(RED+'https%3A%2F%2Fhttpbin.org%2Fget'); ok('a redirected download does not take the cookies along',d and d['state']=='done' and 'httpbin.org' in b and 'SECRETC' not in b,(d,b[:400]))
d,b=grab(RED+'http%3A%2F%2Fexample.com%2F'); ok('a download refuses an unprotected redirect',d and d['state']=='failed' and 'unprotected' in d.get('error',''),d)
n=int(sh('ls /sdcard/Download | wc -l').strip() or 0)
# private tab
tag='PRIV'+uuid.uuid4().hex[:8]; ui.js("newTab(true);1",_t=20); pv=visit(f'https://example.org/?{tag}',tag); time.sleep(2); attack(pv,'private tab'); pv.js(f"localStorage.setItem('x','{tag}s');document.cookie='c={tag}c;max-age=99999';1"); time.sleep(2)
ui.js("(async()=>{for(const t of [...tabs])if(t.priv)await closeTab(t.id)})()"); time.sleep(3)
# Tor mode over the real Tor network
print('starting Tor…',flush=True); t0=time.time()
try:
    ui.js("setPref('tor_ok','1');1"); sh(f'appops set {P} ACTIVATE_VPN allow'); ui.js("setTor(true).then(()=>torOn)",_t=240); ui=find(ports,'tauri.localhost',60,"typeof go==='function'"); ok('Tor mode turns on',ui.js('torOn')); note(f'Tor connected in {time.time()-t0:.0f} s')
    dbg=lambda w: print('dbg',w,ui.js("JSON.stringify({tabs:tabs.map(t=>({n:t.native,u:t.url,p:t.priv,tor:t.tor})),cur,sheet:typeof sheet!=='undefined'?sheet:null,toast:document.querySelector('#toast')?.textContent})"),[t['url'][:80] for q in ports() for t in targets(q)],flush=True)
    dbg('after Tor on'); ok('Android’s safety net is up','tun0' in sh('ip addr') and 'HushGuard' in sh(f'dumpsys activity services {P}'),sh('ip addr')[-300:])
    try: tp=visit('https://check.torproject.org/')
    except Exception as e:
        ui=find(ports,'tauri.localhost',30); dbg('after go'); print(sh('logcat -d -t 400 | grep -vE "s_gl|EGL|goldfish" | grep -iE "hush|chromium|webview|AndroidRuntime|System.err" | tail -50'),flush=True); raise
    tp.close(); tp=find(ports,'check.torproject.org',90,"location.host==='check.torproject.org'&&document.body.innerText.length>40"); time.sleep(3)
    ok('Tor mode really goes through Tor','Congratulations' in tp.js('document.title+document.body.innerText'),tp.js('document.title')); attack(tp,'Tor tab')
    r=json.loads(tp.js(TOR,_t=60)); print(json.dumps(r),flush=True)
    for w in('page','frame'):
        v=r[w]; ok(f'Tor mode: neutral time zone and language ({w})',v['tz'] in('UTC','Etc/UTC') and v['off']==0 and v['lang'].startswith('en-US'),v)
    note('Tor mode, web worker sees: '+json.dumps(r['worker']))
    ok('Tor mode: no WebRTC, WebTransport or passkeys',r['page']['rtc']=='undefined' and r['frame']['rtc']=='undefined' and r['page']['wt']=='undefined' and r['cred']=='undefined' and r['credf']=='undefined',r); ok('Tor mode: location refused although Android allows it',r['geo'].startswith(('refused 1','blocked')),r['geo'])
    tp.js(LINK.replace('NAME','torleak')); time.sleep(7); leak={k:dns('torleak-'+k) for k in('dns-prefetch','preconnect','image')}; print('leak',leak); ok('Tor mode: no site name is looked up outside Tor',not any(leak.values()),leak)
    # the strongest attack: a fresh engine without any of Hush's page scripts, asked for our address through WebRTC (STUN over UDP)
    stun="(async()=>{const f=document.createElement('iframe');f.sandbox='allow-scripts allow-same-origin';document.documentElement.append(f);const R=f.contentWindow.RTCPeerConnection||window.RTCPeerConnection;if(!R)return 'no WebRTC';const c=new R({iceServers:[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun.cloudflare.com:3478'}]});const o=[];c.onicecandidate=e=>e.candidate&&o.push(e.candidate.candidate);c.createDataChannel('x');await c.setLocalDescription(await c.createOffer());await new Promise(r=>setTimeout(r,6000));return o.join('\\n')||'no address found'})()"
    d,b=grab('https://check.torproject.org/api/ip',120); ok('Tor mode: downloads go through Tor',d and d['state']=='done' and '"IsTor":true' in b,(d,b[:200]))
    v=tp.js(stun,_t=40); note('WebRTC in a Tor page: '+str(v)[:200]); ok('Tor mode: WebRTC can’t reveal an address','srflx' not in str(v),v)
    h=disk('torproject'); note('Tor site named on disk while open: '+str(h[:6]))
    ui.js("setTor(false).then(()=>1)",_t=60); time.sleep(4); ok('the safety net goes away with Tor mode','tun0' not in sh('ip -o link'),sh('ip -o link')[-300:]); q=visit('https://example.com/?after','example.com/?after'); ti=''
    for k in range(20):
        try: ti=q.js("document.title+' | '+location.href+' | '+(document.body?document.body.innerText.slice(0,80):'')")
        except Exception as e: ti=str(e)[:200]
        if 'Example Domain' in str(ti): break
        time.sleep(1.5)
        if k%5==4: q=find(ports,'example.com/?after',20)
    ok('normal browsing works again','Example Domain' in str(ti),ti); note(f'normal page ready after {k} waits'); v=q.js(stun,_t=40); note('WebRTC in a normal page: '+str(v)[:300]);
    ui.js("setTor(true).then(()=>torOn)",_t=240); ok('Tor mode a second time: the safety net is back','tun0' in sh('ip -o link')); q=visit('https://check.torproject.org/api/ip','check.torproject.org'); time.sleep(5); v=str(q.js('document.body.innerText')); ok('and Tor still works','"IsTor":true' in v,v[:200]); ui.js("setTor(false).then(()=>1)",_t=60); time.sleep(4); stop(); h=[x for x in disk('check.torproject.org')]; ok('nothing from the Tor site is on disk afterwards',not h,h)
except Exception as e: ok('Tor tests ran',False,e)
stop(); h=disk(tag); ok('nothing from the private tab is on disk',not h,h)
ui=start(); r=json.loads(ui.js("(async()=>{const s=await inv('get_state');return JSON.stringify([localStorage.getItem('hush.notes'),s.bookmarks.map(b=>b.title),(await inv('history_list',{})).length,s.locked])})()")); ok('everything opens again after a restart',r[0]=='SECRETnote' and 'SECRETmark' in r[1] and r[2]>0 and not r[3],r)
h=disk('example.com/','https%3A%2F%2Fexample'); note('ordinary page address on disk: '+str(h[:6]))
# other apps: hush: links, share target and foreign schemes
for u in("hush://import?data=x","hush://add?npub=x","javascript:alert(1)","file:///data/data/app.hush.browser/shared_prefs/hush-vault.xml","content://settings/secure","intent://x#Intent;end"):
    sh(f"am start -W -a android.intent.action.VIEW -n {P}/.MainActivity -d '{u}'")
time.sleep(4); u=[t['url'] for q in ports() for t in targets(q)]; ok('other apps can’t open files or scripts in Hush',not [x for x in u if x.startswith(('file:','javascript:','content:','intent:'))],u); ok('still running after odd links',bool(sh(f'pidof {P}').strip()))
cr=[l for l in adb('logcat','-d','-b','crash').split('\n') if P in l]; ok('no crashes',not cr,cr[:6])
print('\n%d failed: %s'%(len(fails),fails)); sys.exit(1 if fails else 0)
