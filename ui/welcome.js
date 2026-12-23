// First run: two short screens about private browsing. Everything else stays out of the way until it is wanted:
// the Murmur, Echo and assistant buttons appear after their first use (they are always in the menu).
// HUSH_WELCOME.show({ engine, setEngine(v), importStuff(), tour(), done() });  HUSH_WELCOME.used('msg'|'echo'|'ai')
window.HUSH_WELCOME = (() => {
  const SEL = { msg: '#msgb,#msg-btn,#tb-msg', echo: '#echob', ai: '#aib,#tb-ai' };
  const read = () => { try { return JSON.parse(localStorage.getItem('hush.quiet') || '[]'); } catch { return []; } };
  function apply() { let s = document.getElementById('quiet-css'); if (!s) { s = document.createElement('style'); s.id = 'quiet-css'; document.head.append(s); }
    const q = read().filter(k => SEL[k]).map(k => SEL[k]).join(','); s.textContent = q ? q + '{display:none!important}' : ''; }
  function used(...keys) { const before = read(), after = before.filter(k => !keys.includes(k)); if (after.length === before.length) return; try { localStorage.setItem('hush.quiet', JSON.stringify(after)); } catch {} apply(); }
  const CSS = `#wl{position:fixed;inset:0;z-index:2000;background:var(--bg,#f5f5f4);color:var(--ink,#161616);display:grid;place-items:center;padding:calc(env(safe-area-inset-top,0px) + 20px) 20px calc(env(safe-area-inset-bottom,0px) + 20px);overflow:auto;font:15px/1.45 system-ui,sans-serif}
#wl>div{width:100%;max-width:400px;display:grid;gap:16px}#wl h1{font:700 28px/1.15 system-ui;letter-spacing:-.02em;margin:0}#wl p{margin:0;color:var(--mute,#6b6b68)}
#wl button{all:unset;box-sizing:border-box;cursor:pointer;text-align:center;padding:13px 16px;border-radius:99px;font:600 15px system-ui}#wl button:focus-visible{box-shadow:0 0 0 2px var(--ink,#161616)}
#wl .p{background:var(--ink,#161616);color:var(--bg,#f5f5f4)}#wl .g{background:color-mix(in srgb,var(--ink,#161616) 8%,transparent)}#wl .l{color:var(--mute,#6b6b68);padding:6px}
#wl .e{display:grid;grid-template-columns:1fr 1fr;gap:8px}#wl .e button{border:1px solid var(--line,#e4e4e2);border-radius:14px;padding:11px}#wl .e button[aria-pressed=true]{border-color:var(--ink,#161616);box-shadow:0 0 0 1px var(--ink,#161616)}
#wl ul{list-style:none;margin:0;padding:0;display:grid;gap:10px}#wl li{padding:12px 14px;border:1px solid var(--line,#e4e4e2);border-radius:14px;background:var(--card,#fff)}#wl li b{display:block}#wl li span{color:var(--mute,#6b6b68);font-size:13.5px}`;
  const ENGINES = [['duckduckgo', 'DuckDuckGo'], ['brave', 'Brave'], ['startpage', 'Startpage'], ['ecosia', 'Ecosia']];
  function show(o) {
    if (!localStorage.getItem('hush.quiet')) { try { localStorage.setItem('hush.quiet', JSON.stringify(Object.keys(SEL))); } catch {} apply(); }
    const c = document.createElement('style'); c.textContent = CSS; const root = document.createElement('div'); root.id = 'wl'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Welcome to Hush'); document.head.append(c); document.body.append(root);
    const close = () => { root.remove(); c.remove(); o.done(); };
    let engine = o.engine || 'duckduckgo';
    const one = () => { root.innerHTML = `<div><h1>Private from the start</h1><p>Hush blocks ads, trackers and cookie pop-ups on every site. No account, and nothing to set up.</p>
        <p style="color:inherit;font-weight:600">Search with</p><div class=e>${ENGINES.map(([k, n]) => `<button data-e=${k} aria-pressed=${k === engine}>${n}</button>`).join('')}</div>
        <button class=p data-next>Continue</button></div>`;
      root.querySelectorAll('[data-e]').forEach(b => b.onclick = () => { engine = b.dataset.e; o.setEngine(engine); one(); });
      root.querySelector('[data-next]').onclick = two; };
    const two = () => { root.innerHTML = `<div><h1>More when you want it</h1><p>All of this is in the menu. Skip it for now if you like.</p>
        <ul><li><b>Tor</b><span>Hide where you are connecting from.</span></li><li><b>Vault</b><span>Logins kept encrypted on your devices.</span></li><li><b>Murmur</b><span>Private messages and calls. No phone number.</span></li></ul>
        <button class=p data-go>Start browsing</button><button class=g data-imp>Bring over bookmarks and passwords</button><button class=l data-tour>Show me around</button></div>`;
      root.querySelector('[data-go]').onclick = close;
      root.querySelector('[data-imp]').onclick = () => { close(); o.importStuff(); };
      root.querySelector('[data-tour]').onclick = () => { close(); used(...Object.keys(SEL)); o.tour(); }; };
    one();
  }
  apply();
  return { show, used };
})();
