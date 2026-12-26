# Runs the real, installed Hush for Windows and attacks it. Needs Windows; used by .github/workflows/device-tests.yml
import os,subprocess,sys,time,json,pathlib,uuid
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); from cdp import *
exe=sys.argv[1]; L,A=os.environ['LOCALAPPDATA'],os.environ['APPDATA']; ID='app.hush.browser'; roots=[pathlib.Path(L)/ID,pathlib.Path(A)/ID]
def ports():
    o=[]
    for r in roots:
        for f in r.rglob('DevToolsActivePort'):
            try: o.append(int(f.read_text().split()[0]))
            except Exception: pass
    return o
proc=None
def start():
    global proc
    for r in roots:
        for f in r.rglob('DevToolsActivePort'):
            try: f.unlink()
            except Exception: pass
    proc=subprocess.Popen([exe])
    try: return find(ports,'tauri.localhost',90,"typeof openTab==='function'&&typeof HM!=='undefined'")
    except Exception:
        print('exit code',proc.poll()); print(subprocess.run(['powershell','-c',"Get-CimInstance Win32_Process | ? {$_.Name -match 'hush|webview'} | % { $_.Name + ' ' + $_.CommandLine }"],capture_output=True,text=True).stdout[:6000])
        for r in roots: print(r,r.exists(),[str(x.relative_to(r)) for x in list(r.rglob('*'))[:60]] if r.exists() else '')
        print(subprocess.run(['powershell','-c',"Get-WinEvent -FilterHashtable @{LogName='Application';Level=2} -MaxEvents 5 | fl Message"],capture_output=True,text=True).stdout[:3000]); raise
def stop():
    subprocess.run(['taskkill','/IM',os.path.basename(exe)],capture_output=True); time.sleep(4)
    subprocess.run(['taskkill','/F','/T','/IM',os.path.basename(exe)],capture_output=True); time.sleep(3)
def disk(*words):
    hits=[]
    for r in roots:
        for f in r.rglob('*'):
            if not f.is_file(): continue
            try: b=f.read_bytes()
            except Exception: continue
            for w in words:
                if w.encode() in b or w.encode('utf-16-le') in b: hits.append((str(f)[len(L)-5:],w))
    return hits
# a small extension that marks every page it can see
X=pathlib.Path(A)/ID/'extensions'/('a'*32); X.mkdir(parents=True,exist_ok=True)
(X/'manifest.json').write_text(json.dumps({'manifest_version':3,'name':'Marker','version':'1','content_scripts':[{'matches':['<all_urls>'],'js':['m.js'],'run_at':'document_start'}]})); (X/'m.js').write_text("document.documentElement.dataset.ext='1'")
EXT="document.documentElement.dataset.ext||''"
subprocess.run(['wevtutil','sl','Microsoft-Windows-DNS-Client/Operational','/e:true'],capture_output=True)
# is the window hidden from screenshots, screen sharing and Recall? (17 = left out, 0 = visible)
import ctypes; from ctypes import wintypes; U=ctypes.windll.user32
def hidden():
    v=[]
    @ctypes.WINFUNCTYPE(wintypes.BOOL,wintypes.HWND,wintypes.LPARAM)
    def f(h,_):
        pid=wintypes.DWORD(); U.GetWindowThreadProcessId(h,ctypes.byref(pid))
        if proc and pid.value==proc.pid and U.IsWindowVisible(h):
            a=wintypes.DWORD(99); r=wintypes.RECT(); U.GetWindowRect(h,ctypes.byref(r)); U.GetWindowDisplayAffinity(h,ctypes.byref(a))
            if r.right-r.left>300: v.append(a.value)
        return True
    U.EnumWindows(f,0); return v
def will(want,name):
    for _ in range(12):
        v=hidden()
        if v and all((x==17)==want for x in v): break
        time.sleep(.5)
    ok(name,v and all((x==17)==want for x in v),v)
# every name looked up, and by which program
def names():
    c=r"""$p=@{};Get-CimInstance Win32_Process|%{$p[[int]$_.ProcessId]=$_.Name};Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-DNS-Client/Operational';Id=3006} -MaxEvents 6000 -EA 0|%{$p[[int]$_.ProcessId]+' '+$_.Properties[0].Value}|sort -Unique"""
    return [l.strip() for l in subprocess.run(['powershell','-c',c],capture_output=True,text=True,errors='ignore').stdout.split('\n') if l.lower().startswith(('hush','msedgewebview2'))]
os.environ['WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS']='--remote-debugging-port=9333'; ui=start(); ok('the app starts',True); ok('another program can’t open Hush’s debugging port through the environment',not targets(9333))
ok('encrypted storage is on',ui.js("HUSH_SAFE.on()"))
ui.js("""(async()=>{localStorage.setItem('hush.notes','SECRETnote');await HUSH_SAFE.flush();await inv('set_setting',{key:'ui.history',value:'on'});await inv('bookmark_add',{title:'SECRETmark',url:'https://secretmark.example/',folder:''});await inv('history_add',{url:'https://secrethist.example/',title:'SECREThist'})})()"""); time.sleep(3)
st=[f for r in roots for f in r.rglob('store.json')]; ok('settings and bookmarks file is encrypted',st and st[0].read_bytes()[:5]==b'HUSH1',st)
k=[f for r in roots for f in r.rglob('disk-key.bin')]; ok('its key is locked by Windows (DPAPI)',k and k[0].read_bytes()[:4]==b'\x01\0\0\0' and len(k[0].read_bytes())>150,[f.read_bytes()[:20] for f in k])
h=disk('SECRETnote','SECRETmark','SECREThist','secretmark.example','secrethist.example'); ok('no private text is readable on disk',not h,h)
time.sleep(20); n0=names(); note('looked up by just opening Hush: '+str(n0)); own=[x for x in n0 if x.startswith('hush') and not x.endswith(('raw.githubusercontent.com','wpad'))]; ok('opening Hush contacts nothing that isn’t in the privacy policy',not own,own)
cl=subprocess.run(['powershell','-c',"Get-CimInstance Win32_Process | ? {$_.CommandLine -match 'crashpad-handler'} | % CommandLine"],capture_output=True,text=True).stdout.strip(); note('crash handler: '+cl[:900])
will(False,'the ordinary window can be seen in screenshots'); ui.js("openPanel('vault');1"); will(True,'the Vault is hidden from screenshots and Recall'); ui.js("closePanel();1"); will(False,'and it is visible again afterwards')
ui.js("openDock('murmur');1"); will(True,'Murmur is hidden from screenshots and Recall'); ui.js("closeDock();1"); time.sleep(1)
# a normal page
ui.js("openTab('https://example.com/')"); pg=find(ports,'https://example.com',60); time.sleep(2); a=attack(pg,'normal tab'); note('bridge objects in a page: '+str(a['has']))
note('engine '+pg.js('navigator.userAgent'))
pg.js("location.reload();1"); time.sleep(4); pg=find(ports,'https://example.com',60); ok('extensions work in a normal tab',pg.js(EXT)=='1',pg.js(EXT))
ui.js("openTab('https://example.com/?visited-once').then(i=>{window.__vo=i;return 1})"); find(ports,'visited-once',40); time.sleep(2); ui.js("closeTab(window.__vo||cur,true).then(()=>1)")   # a page that is gone before the restart
# private tab
tag='PRIV'+uuid.uuid4().hex[:8]; ui.js(f"openTab('https://example.org/?{tag}',{{priv:true}})"); pv=find(ports,tag,60); will(True,'a private tab is hidden from screenshots and Recall'); time.sleep(2); attack(pv,'private tab'); pv.js('location.reload();1'); time.sleep(4); pv=find(ports,tag,60); ok('extensions stay out of private tabs',pv.js(EXT)=='',pv.js(EXT))
pv.js(f"localStorage.setItem('x','{tag}s');document.cookie='c={tag}c;max-age=99999';1"); time.sleep(2)
# dns control: a normal page's early lookup is visible in the Windows log
def dns(name): 
    r=subprocess.run(['wevtutil','qe','Microsoft-Windows-DNS-Client/Operational','/q:*[System[(EventID=3006 or EventID=3008 or EventID=3018 or EventID=3020)]]','/f:text','/rd:true','/c:4000'],capture_output=True,text=True,errors='ignore').stdout; return name in r
LINK="(()=>{for(const r of ['dns-prefetch','preconnect']){const l=document.createElement('link');l.rel=r;l.href='https://NAME-'+r+'.example.com';document.documentElement.append(l)};const i=new Image();i.src='https://NAME-image.example.com/x.png';return 1})()"
pg.js(LINK.replace('NAME','ctl')); time.sleep(5); note('normal tab lookups seen by Windows: '+str({r:dns('ctl-'+r+'.example.com') for r in('dns-prefetch','preconnect','image')})); ok('the lookup log works',dns('ctl-image.example.com'))
ui.js("window.__asked='';window.confirm=m=>{window.__asked=m;return false};1"); ui.js(f"openTab('https://login.{LISTED}/')"); time.sleep(4); ok('a dangerous site is stopped with a warning',LISTED in (ui.js('window.__asked') or ''),ui.js('window.__asked')); ok('and never contacted',not dns(LISTED))
ui.js("inv('copy_secret',{text:'pass-phrase-77'})"); clip=lambda:subprocess.run(['powershell','-c','Get-Clipboard'],capture_output=True,text=True).stdout.strip(); ok('a copied password can be pasted',clip()=='pass-phrase-77',clip()); t_clip=time.time()
fm=subprocess.run(['powershell','-sta','-c',"Add-Type -A System.Windows.Forms;[Windows.Forms.Clipboard]::GetDataObject().GetFormats() -join ','"],capture_output=True,text=True).stdout; ok('and is kept out of clipboard history and sync','CanIncludeInClipboardHistory' in fm and 'CanUploadToCloudClipboard' in fm,fm)
# "always through Tor" must hold for redirects and embedded parts too
ui.js("setPref('tor_sites','example.net').then(()=>{window.torMove=async()=>{};1})"); ui.js("openTab('https://postman-echo.com/redirect-to?url=https%3A%2F%2Fzzredir.example.net%2F')"); time.sleep(8); ok('always-through-Tor holds after a redirect',not dns('zzredir'))
p2=find(ports,'https://example.com',60); p2.js("new Image().src='https://zzimage.example.net/x.png';1"); time.sleep(5); ok('nor is such a site contacted as part of another page',not dns('zzimage')); 
# the same from inside a frame of another site, which Windows runs in a process of its own, and from that site's background script
import base64 as b64m,urllib.request
def frame_host():
    for b in ('https://httpbin.org','https://httpbingo.org','https://httpbun.com','https://eu.httpbin.org','https://nghttp2.org/httpbin'):
        try:
            r=urllib.request.urlopen(urllib.request.Request(b+'/base64/'+b64m.urlsafe_b64encode(b'<b>hush-ok</b>').decode(),headers={'User-Agent':'Mozilla/5.0'}),timeout=15)
            if b'hush-ok' in r.read(): return b
        except Exception as e: note(f'{b}: {str(e)[:80]}')
FH=frame_host(); ok('a public page service is available for the frame test',FH)
H=str(FH).split('//')[1].split('/')[0]; PIC=FH+('/image/png')
# the frame (sandboxed, so in a process of its own) loads a picture, lets the parser find another, and asks for a name by script; then says what arrived
def frame(tag):
    src="<img src=https://zzparse"+tag+".example.net/x.png><img src=https://ctlparse"+tag+".example.com/x.png><script>new Image().src='https://zzscript"+tag+".example.net/x.png';const i=new Image();i.onload=()=>parent.postMessage('hf loaded','*');i.onerror=()=>parent.postMessage('hf blocked','*');i.src='"+PIC+"?"+tag+"'</script>"
    r=p2.js("new Promise(r=>{addEventListener('message',e=>{if(String(e.data).startsWith('hf '))r(e.data)});setTimeout(()=>r('no answer'),20000);const g=document.createElement('iframe');g.sandbox='allow-scripts';g.srcdoc="+json.dumps(src).replace('</','<\\/')+";document.body.append(g)})",_t=40); time.sleep(3)
    return r,{k:dns(k+tag+'.example.'+d) for k,d in (('zzparse','net'),('zzscript','net'),('ctlparse','com'))}
ui.js("setPref('tor_sites','').then(()=>1)"); a=frame('a'); note('frame, nothing blocked: '+str(a)); ok('the frame test works',a[0]=='hf loaded',a)
ui.js("setPref('tor_sites','example.net,"+H+"').then(()=>1)"); b=frame('b'); note('frame, sites set to always use Tor: '+str(b)); ok('an always-through-Tor site is not loaded inside a frame of another site',b[0]=='hf blocked',b); ok('nor looked up by a script there',not b[1]['zzscript'],b)
ui.js("setPref('tor_sites','').then(()=>1)")
# Tor tab, over the real Tor network
print('starting Tor…',flush=True); t0=time.time()
try:
    ui.js("inv('tor_start').then(p=>'port '+p)",_t=200); note(f'Tor connected in {time.time()-t0:.0f} s')
    ui.js("openTab('https://check.torproject.org/',{tor:true})",_t=60); tp=find(ports,'check.torproject.org',90,"location.host==='check.torproject.org'&&document.body.innerText.length>40"); time.sleep(3)
    ok('a Tor tab really goes through Tor','Congratulations' in tp.js('document.title+document.body.innerText'),tp.js('document.title'))
    attack(tp,'Tor tab'); r=json.loads(tp.js(TOR,_t=60)); print(json.dumps(r),flush=True)
    for w in('page','frame','worker'):
        v=r[w]; good=isinstance(v,dict) and v['tz'] in('UTC','Etc/UTC') and v['off']==0 and v['lang'].startswith('en-US'); ok(f'Tor tab: neutral time zone and language ({w})',good or v=='blocked',v)
    ok('Tor tab: no WebRTC, WebTransport or passkeys',r['page']['rtc']=='undefined' and r['frame']['rtc']=='undefined' and r['page']['wt']=='undefined' and r['cred']=='undefined' and r['credf']=='undefined',r); ok('Tor tab: location refused',r['geo'].startswith(('refused 1','blocked')),r['geo'])
    tp.js(LINK.replace('NAME','torleak')); time.sleep(6); ok('Tor tab: no site name is looked up outside Tor',not dns('torleak'))
    hdr=tp.js("fetch('https://check.torproject.org/api/ip').then(r=>r.text())"); note('Tor check: '+str(hdr)[:80])
except Exception as e: ok('Tor tests ran',False,e)
try:
    ui.js("openTab('https://api.ipify.org/?format=json',{tor:true})"); q=find(ports,'api.ipify.org',90,"location.host==='api.ipify.org'&&document.body.innerText.length>5"); note('second Tor site sees: '+str(q.js('document.body.innerText'))[:80])
except Exception as e: note('second Tor site: '+str(e)[:200])
time.sleep(max(0,66-(time.time()-t_clip))); ok('the copied password is cleared after a minute',clip()=='',clip())
note('every name looked up during the test: '+str(names()))
# Private and Tor traces after closing
ui.js("setPref('tor_sites','example.net').then(()=>1)")
ui.js("(async()=>{for(const t of [...tabs])if(t.priv)await closeTab(t.id,true)})()"); time.sleep(3); stop()
h=disk(tag); ok('nothing from the private tab is on disk',not h,h); h=[x for x in disk('check.torproject.org') if 'tor-profile' not in x[0]]; ok('nothing from the Tor tab is on disk outside its profile',not h,h); h=disk('check.torproject.org'); note('Tor site named on disk: '+str(h[:5]))
# (the list of always-Tor sites was filled before the restart)
# restart
ui=start(); r=ui.js("(async()=>{const s=await inv('get_state');return JSON.stringify([localStorage.getItem('hush.notes'),s.bookmarks.map(b=>b.title),(await inv('history_list',{})).length,s.locked])})()"); r=json.loads(r); ok('everything opens again after a restart',r[0]=='SECRETnote' and 'SECRETmark' in r[1] and r[2]>0 and not r[3],r)
time.sleep(4); h=[x for x in disk('visited-once') if 'History' in x[0]]; ok('the engine’s own history was wiped at start',not h,h)
ui.js("openTab('https://example.com/?frames')"); p2=find(ports,'example.com/?frames',40); time.sleep(2); c=frame('c'); note('frame after a restart: '+str(c)); ok('after a restart the engine can’t even look up an always-through-Tor site',c[0]=='hf loaded' and c[1]['ctlparse'] and not c[1]['zzparse'] and not c[1]['zzscript'],c)
# clearing browsing data keeps Hush's own data
try: ui.js("inv('clear_data')",_t=40); time.sleep(3)
except Exception as e: note('clear_data: '+str(e)[:200])
try: ui=find(ports,'tauri.localhost',60,"typeof HM!=='undefined'"); ok('clearing browsing data keeps your notes',ui.js("localStorage.getItem('hush.notes')")=='SECRETnote')
except Exception as e: ok('clearing browsing data keeps your notes',False,e)
# key taken away: nothing may be overwritten
stop(); k=[f for r in roots for f in r.rglob('disk-key.bin')]; b=k[0].read_bytes(); k[0].write_bytes(b[:-9]+b'damaged!!'); st=[f for r in roots for f in r.rglob('store.json')][0]; before=st.read_bytes()
subprocess.Popen([exe]); time.sleep(20); ok('a damaged key never leads to overwritten data',st.read_bytes()==before); stop(); k[0].write_bytes(b)
print('\n%d failed: %s'%(len(fails),fails)); sys.exit(1 if fails else 0)
