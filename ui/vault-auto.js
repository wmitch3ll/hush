// Vault on the page: offer to fill or save a login, and keep vaults on linked devices in step.
// HXVA.init({ tab():{id,url}|null, query():Promise<json>, fill(entry), show(card), hide(id), open(), toast(msg), murmur })
// card = { id:'vault', title, text, action, ms, onAction }
(function (G) {
  const V = G.HXV, on = (k, d) => (localStorage.getItem('hush.vault.' + k) || d) === '1';
  const hostOf = u => { try { const x = new URL(u); return x.protocol === 'https:' || /^(localhost|127\.0\.0\.1)$/.test(x.hostname) ? x.hostname.replace(/^www\./, '').toLowerCase() : ''; } catch { return ''; } };
  function init(o) {
    let tabId = null, seen = null, busy = false, miss = 0, timer = 0; const offered = new Set();
    // The site name always comes from the browser's own address for the tab, never from anything the page says about itself.
    const current = () => { const t = o.tab(); const host = t && hostOf(t.url); return host ? { id: t.id, url: t.url, host } : null; };
    async function fillNow(host, item) { const t = current(); if (!t || t.host !== host) return o.toast('The page changed — nothing was filled'); o.fill(item, host); }
    function offerFill(t) {
      if (!V.unlocked()) { const k = 'lock ' + t.host; if (offered.has(k)) return; offered.add(k);
        return o.show({ id: 'vault', title: 'Sign in with Vault', text: 'Unlock to fill or save this login', action: 'Unlock', ms: 8000, onAction: o.open }); }
      const mine = V.forPage(t.host); const k = 'fill ' + t.id + ' ' + t.url; if (!mine.length || offered.has(k)) return; offered.add(k);
      o.show({ id: 'vault', title: 'Sign in to ' + t.host, text: (mine[0].user || 'Saved login') + (mine[0].host !== t.host ? ' · saved for ' + mine[0].host : ''), action: 'Fill', ms: 15000, onAction: () => fillNow(t.host, mine[0]) });
    }
    function offerSave(s) {
      const save = async () => { if (!V.unlocked()) { pending = s; return o.open(); } await V.add({ host: s.host, user: s.user, pass: s.pass }); o.toast('Saved to Vault'); };
      if (V.unlocked()) { const same = V.forHost(s.host).find(x => x.user === s.user); if (same && same.pass === s.pass) return;
        return o.show({ id: 'vault', title: same ? 'Update saved password?' : 'Save this login?', text: (s.user || '(no username)') + ' · ' + s.host, action: same ? 'Update' : 'Save', ms: 20000, onAction: save }); }
      o.show({ id: 'vault', title: 'Save this login?', text: s.host, action: 'Unlock', ms: 20000, onAction: save });
    }
    let pending = null;
    async function look() {
      if (busy || document.visibilityState === 'hidden' || !on('offer', '1')) return; const t = current(); if (!t) return;
      if (!V.exists() && localStorage.getItem('hush.vault.hinted')) return;
      if (t.id !== tabId) { tabId = t.id; seen = null; miss = 0; o.hide('vault'); }
      busy = true;
      try { const f = JSON.parse(await o.query()); const now = current(); if (!now || now.id !== t.id || now.url !== t.url) return;
        if (!V.exists()) { if (f && f.has && f.pass) { localStorage.setItem('hush.vault.hinted', '1'); o.show({ id: 'vault', title: 'Save your logins?', text: 'Vault keeps them encrypted on this device', action: 'Set up', ms: 15000, onAction: o.open }); } return; }
        if (f && f.has) { miss = 0;
          if (f.pass) seen = { host: t.host, user: String(f.user || '').slice(0, 200), pass: String(f.pass).slice(0, 500), at: Date.now() };
          else offerFill(t);
        } else { miss++; if (seen && Date.now() - seen.at < 60000 && (seen.host === t.host || seen.host.endsWith('.' + t.host) || t.host.endsWith('.' + seen.host))) offerSave(seen); seen = null; } }
      catch {} finally { busy = false; }
    }
    // Look often while a password is being typed, rarely on pages without a sign-in form.
    (function loop() { look().finally(() => { timer = setTimeout(loop, seen ? 600 : miss > 4 ? 3000 : 1500); }); })();

    // ---- linked devices
    const M = o.murmur; if (!M || !M.onSync) return;
    V.syncSalt(() => M.me());
    const queue = () => { try { return JSON.parse(localStorage.getItem('hush.vault.in') || '[]'); } catch { return []; } };
    const keep = q => { try { localStorage.setItem('hush.vault.in', JSON.stringify(q.slice(-60))); } catch {} };
    let working = false, again = false, warned = false, deb = 0;
    async function sync() {
      if (working) { again = true; return; } if (!on('sync', '0') || !V.unlocked() || !V.canSync()) return; working = true;
      try { const left = []; const q = queue(); for (const b of q) if (!(await V.incoming(b))) left.push(b); keep([...left, ...queue().slice(q.length)]);
        if (left.length && !warned) { warned = true; o.toast('Vault sync: use the same master password on both devices'); }
        if (M.hasId()) for (const b of await V.outgoing()) { if (!M.syncSend({ t: 'vault', b: b.box })) break; await V.markSent(b.done); } }
      catch {} finally { working = false; if (again) { again = false; sync(); } }
    }
    M.onSync(j => { if (j && j.t === 'vault' && j.b && typeof j.b.ct === 'string' && j.b.ct.length < 60000) { keep([...queue(), { iv: String(j.b.iv), ct: j.b.ct }]); sync(); } });
    V.sub(() => { if (V.unlocked() && pending) { const s = pending; pending = null; setTimeout(() => offerSave(s), 500); } clearTimeout(deb); deb = setTimeout(sync, 800); });
  }
  G.HXVA = { init };
})(window);
