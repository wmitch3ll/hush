// Clearing browsing data (and, on older phones, switching Tor on or off) empties ALL storage of the browser engine, and Hush's own
// data lives there too: Murmur chats and contacts, the Vault, notes. This carries Hush's own data safely across such a wipe.
// HUSH_KEEP.init(secret) once;  await HUSH_KEEP.around(() => native wipe)
window.HUSH_KEEP = (() => {
  let secret = null; const SENT = 'hush.keep.sentinel', PART = 60000;
  const all = () => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k !== SENT) o[k] = localStorage.getItem(k); } return window.HUSH_SAFE ? { ...o, ...HUSH_SAFE.entries() } : o; };
  const put = o => { for (const [k, v] of Object.entries(o)) if (localStorage.getItem(k) == null) try { localStorage.setItem(k, v); } catch {} };
  const p = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const open = (name, up) => { const r = indexedDB.open(name, 1); if (up) r.onupgradeneeded = () => up(r.result); return p(r); };
  async function files() { const out = {}; try { const names = indexedDB.databases ? (await indexedDB.databases()).map(d => d.name) : ['hush-msg']; if (!names.includes('hush-msg')) return out;
      const d = await open('hush-msg'); for (const s of d.objectStoreNames) { const st = d.transaction(s).objectStore(s); const [k, v] = await Promise.all([p(st.getAllKeys()), p(st.getAll())]); out[s] = k.map((x, i) => [x, v[i]]); } d.close(); } catch {} return out; }
  async function putFiles(o) { if (!Object.values(o).some(l => l.length)) return; const d = await open('hush-msg', db => ['files', 'chunks'].forEach(s => db.createObjectStore(s)));
    for (const [s, l] of Object.entries(o)) { const t = d.transaction(s, 'readwrite'); for (const [k, v] of l) t.objectStore(s).put(v, k); await new Promise(r => { t.oncomplete = t.onerror = r; }); } d.close(); }
  // A sealed copy in the system's secure store, in case Hush is closed half way through.
  async function stash(o) { const t = JSON.stringify(o), n = Math.ceil(t.length / PART); for (let i = 0; i < n; i++) await secret.set('keep-' + i, t.slice(i * PART, (i + 1) * PART)); await secret.set('keep-n', String(n)); }
  async function unstash() { const n = +(await secret.get('keep-n').catch(() => 0)) || 0; if (!n) return null; let t = ''; for (let i = 0; i < n; i++) t += await secret.get('keep-' + i) || ''; try { return JSON.parse(t); } catch { return null; } }
  async function drop() { const n = +(await secret.get('keep-n').catch(() => 0)) || 0; await secret.del('keep-n').catch(() => {}); for (let i = 0; i < n; i++) await secret.del('keep-' + i).catch(() => {}); }
  async function around(wipe) {
    const ls = all(), fs = await files(); if (secret) await stash(ls);
    localStorage.setItem(SENT, '1'); let err = null, res = null; try { res = await wipe(); } catch (e) { err = e; }
    const wiped = !(res && res.wiped === false);   // newer phones: Tor pages have their own profile, so nothing was cleared
    // The engine wipes in the background: wait until our marker is gone (or long enough that it clearly isn't touching us).
    for (let i = 0; wiped && i < 40 && localStorage.getItem(SENT); i++) await new Promise(r => setTimeout(r, 100));
    if (wiped) await new Promise(r => setTimeout(r, 400)); localStorage.removeItem(SENT);
    put(ls); if (wiped && window.HUSH_SAFE) await HUSH_SAFE.rewrite(); await putFiles(fs).catch(() => {}); if (secret) await drop(); if (err) throw err; }
  /** Start-up: finish a wipe that was interrupted. Returns true if something was put back (then reload). */
  async function init(s) { secret = s; try { const o = await unstash(); if (!o) return false; const missing = Object.keys(o).some(k => localStorage.getItem(k) == null); put(o); if (window.HUSH_SAFE) await HUSH_SAFE.flush(); localStorage.removeItem(SENT); await drop(); return missing; } catch { return false; } }
  return { init, around };
})();
