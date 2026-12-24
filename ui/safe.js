// Encrypted storage for everything private that Hush's own screens keep: Murmur chats, contacts and files, Echo, notes, synced tabs, the AI key.
// It sits underneath localStorage: other scripts keep calling localStorage as before, but for the names in SENS the value lives in memory and only
// an AES-256-GCM copy is written to disk (IndexedDB "hush-safe"). The key is kept by the system's secure store (Windows DPAPI / Android Keystore).
// The rest of the interface is loaded only after this is open:  <script src="safe.js" data-then="a.js b.js …">
window.HUSH_SAFE = (() => {
  const me = document.currentScript, mobile = !!(me && me.dataset.mobile !== undefined), files = ((me && me.dataset.then) || '').split(/\s+/).filter(Boolean);
  // Everything of Hush's, except the marker keep.js needs in the engine's own storage and the Vault (already encrypted with your master password).
  const SENS = /^hush[.-](?!keep\.sentinel$|vault$|vault\.(?!in$))/;
  const LS = window.localStorage, P = Storage.prototype, get0 = P.getItem, set0 = P.setItem, del0 = P.removeItem;
  const mem = new Map(), dirty = new Set(), enc = new TextEncoder(), dec = new TextDecoder();
  let key = null, on = false, dbp = null, busy = null, retryT = 0;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const inv = (c, a) => window.__TAURI__.core.invoke(c, a);
  const sec = mobile
    ? { get: n => inv('native_call', { cmd: 'secretGet', args: { name: n } }).then(r => r && typeof r.value === 'string' ? r.value : null), set: (n, v) => inv('native_call', { cmd: 'secretSet', args: { name: n, value: v } }) }
    : { get: n => inv('secret_get', { name: n }), set: (n, v) => inv('secret_set', { name: n, value: v }) };
  const db = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open('hush-safe', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => { const d = r.result; d.onclose = d.onversionchange = () => { try { d.close(); } catch {} dbp = null; }; res(d); }; r.onerror = () => { dbp = null; rej(r.error); }; r.onblocked = () => {}; }));
  const tx = async (mode, f) => { for (let i = 0; ; i++) { try { const d = await db(); return await new Promise((res, rej) => { const t = d.transaction('kv', mode, { durability: 'strict' }), out = f(t.objectStore('kv')); t.oncomplete = () => res(out && out.result); t.onerror = t.onabort = () => rej(t.error || new Error('storage')); }); }
      catch (e) { dbp = null; if (i) throw e; } } };
  // The name is authenticated with the data, so one record can't be swapped for another.
  const seal = async (bytes, name) => { const iv = crypto.getRandomValues(new Uint8Array(12)); return { iv, ct: await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(name) }, key, bytes) }; };
  const open = (r, name) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: r.iv, additionalData: enc.encode(name) }, key, r.ct);

  function flush() { if (!on) return Promise.resolve(); if (busy) return busy;
    busy = (async () => { while (dirty.size) { const ks = [...dirty]; dirty.clear();
      try { const recs = await Promise.all(ks.map(async k => [k, mem.has(k) ? await seal(enc.encode(mem.get(k)), k) : null]));
        await tx('readwrite', s => { for (const [k, r] of recs) r ? s.put(r, k) : s.delete(k); }); }
      catch (e) { ks.forEach(k => dirty.add(k)); console.warn('safe', e); clearTimeout(retryT); retryT = setTimeout(flush, 3000); break; } } })().finally(() => { busy = null; });
    return busy.then(() => { if (dirty.size && !retryT) return flush(); }); }
  const mine = (o, k) => on && o === LS && SENS.test(k);
  P.getItem = function (k) { k = String(k); return mine(this, k) ? (mem.has(k) ? mem.get(k) : null) : get0.call(this, k); };
  P.setItem = function (k, v) { k = String(k); if (!mine(this, k)) return set0.call(this, k, v); v = String(v); if (mem.get(k) === v) return; mem.set(k, v); dirty.add(k); flush(); };
  P.removeItem = function (k) { k = String(k); if (!mine(this, k)) return del0.call(this, k); if (mem.delete(k)) { dirty.add(k); flush(); } };

  const hex = u => [...u].map(b => b.toString(16).padStart(2, '0')).join('');
  async function readKey() { let err = null;
    for (let i = 0; i < 5; i++) { try { for (const n of ['data-key', 'data-key-2']) { const k = await sec.get(n); if (/^[0-9a-f]{64}$/.test(k || '')) return k; } return null; } catch (e) { err = e; await wait(300 * (i + 1)); } }
    throw err; }
  const use = async h => { key = await crypto.subtle.importKey('raw', Uint8Array.from(h.match(/../g), x => parseInt(x, 16)), 'AES-GCM', false, ['encrypt', 'decrypt']); };
  /** The data is there but can't be opened. Never overwrite it by accident: ask. */
  function locked() { return new Promise(res => { const d = document.createElement('div'); d.setAttribute('role', 'alertdialog');
      d.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#111;color:#fff;display:grid;place-items:center;padding:24px;font:16px/1.5 system-ui';
      const c = document.createElement('div'); c.style.cssText = 'max-width:380px;display:grid;gap:14px'; const h = document.createElement('b'); h.style.fontSize = '22px'; h.textContent = 'Hush can’t open your private data';
      const t = document.createElement('div'); t.textContent = 'Your chats and notes are still here, encrypted, but this device’s secure store didn’t give Hush the key. Restarting the device often fixes it.';
      const b = (txt, v, css) => { const x = document.createElement('button'); x.textContent = txt; x.style.cssText = 'all:unset;cursor:pointer;text-align:center;padding:13px;border-radius:99px;font-weight:600;' + css; x.onclick = () => { if (v === 'new' && !confirm('Delete the encrypted chats, contacts and notes on this device? This can’t be undone.')) return; d.remove(); res(v); }; return x; };
      c.append(h, t, b('Try again', 'retry', 'background:#fff;color:#111'), b('Continue without it for now', 'skip', 'background:#333'), b('Start fresh', 'new', 'color:#f87171')); d.append(c); document.body.append(d); }); }

  async function start() {
    if (!window.__TAURI__ || !window.indexedDB || !crypto.subtle) return;
    const rows = await tx('readonly', s => { const out = {}; s.openCursor().onsuccess = e => { const c = e.target.result; if (c) { out[c.key] = c.value; c.continue(); } }; return { get result() { return out; } }; });
    const names = Object.keys(rows); let h = null, failed = null; try { h = await readKey(); } catch (e) { failed = e; }
    if (h) await use(h);
    if (names.length) { let good = 0;
      if (h) for (const k of names) { try { mem.set(k, dec.decode(await open(rows[k], k))); good++; } catch (e) { console.warn('safe: unreadable', k); } }
      if (!good) { mem.clear(); const a = await locked(); if (a === 'retry') { location.reload(); return new Promise(() => {}); }
        if (a === 'skip') { on = true; dirty.add = () => dirty; return; }   // work in memory only; the sealed data is left alone
        await tx('readwrite', s => s.clear()); h = failed ? null : h; } }
    else if (failed) return;   // no secure store and nothing sealed yet: carry on as before
    if (!h) { h = hex(crypto.getRandomValues(new Uint8Array(32))); await sec.set('data-key', h); await sec.set('data-key-2', h);
      if (await sec.get('data-key') !== h) { key = null; return; }   // the store doesn't keep things: don't seal what couldn't be opened again
      await use(h); }
    // Move anything still lying about unencrypted. The plain copy is removed only after the sealed one has been written and read back.
    const plain = []; for (let i = 0; i < LS.length; i++) { const k = LS.key(i); if (SENS.test(k)) plain.push(k); }
    for (const k of plain) if (!mem.has(k)) { mem.set(k, get0.call(LS, k)); dirty.add(k); }
    on = true; await flush();
    if (plain.length && !dirty.size) for (const k of plain) { try { const r = await tx('readonly', s => s.get(k)); if (r && dec.decode(await open(r, k)) === mem.get(k)) del0.call(LS, k); } catch (e) { console.warn('safe', e); } }
  }
  const ready = start().catch(e => { console.warn('safe: not available', e); });
  ready.then(() => { for (const f of files) { const s = document.createElement('script'); s.src = f; s.async = false; document.body.append(s); } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

  return { ready, flush, on: () => on && !!key, sensitive: k => SENS.test(k),
    entries: () => Object.fromEntries(mem),
    /** After a wipe of the engine's storage: write everything again. */
    async rewrite() { if (!on || !key) return; dbp = null; for (const k of mem.keys()) dirty.add(k); await flush(); },
    /** Forget every private value whose name starts with p. */
    async forget(p) { for (const k of [...mem.keys()]) if (k.startsWith(p)) { mem.delete(k); dirty.add(k); } for (const k of Object.keys(LS)) if (k.startsWith(p)) del0.call(LS, k); await flush(); },
    /** Files and other large values. Without a key they pass through unchanged. */
    async sealBlob(b, name) { if (!on || !key) return b; const r = await seal(await b.arrayBuffer(), 'blob:' + name); return { hs: 1, iv: r.iv, ct: r.ct, type: b.type }; },
    async openBlob(r, name) { return r && r.hs === 1 ? new Blob([await open(r, 'blob:' + name)], { type: r.type }) : r; },
    async sealText(t, name) { if (!on || !key) return t; const r = await seal(enc.encode(t), 'text:' + name); return { hs: 1, iv: r.iv, ct: r.ct }; },
    async openText(r, name) { return r && r.hs === 1 ? dec.decode(await open(r, 'text:' + name)) : r; } };
})();
