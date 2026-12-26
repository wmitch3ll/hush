// Shared by the desktop (index.html) and Android (mobile.html) UIs:
// custom start page, Boosts, auto-archive, Listen controls and the screenshot markup editor.
// Each UI calls HushX(adapter) once; the adapter hides the platform differences.
//   A = { inv, pref(k), setPref(k,v), toast(msg), open(url), state(), reload(), mobile }
window.HushX = function (A) {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } };
  const LS = { get(k, d) { try { const v = localStorage.getItem('hush.' + k); return v == null ? d : JSON.parse(v) } catch { return d } },
               set(k, v) { try { localStorage.setItem('hush.' + k, JSON.stringify(v)) } catch {} } };

  // ---------------------------------------------------------------- start page
  const WALLS = { none: '', dusk: 'linear-gradient(160deg,#2b2440,#c86b5a)', sea: 'linear-gradient(160deg,#0f2a3a,#3f8f9a)', moss: 'linear-gradient(160deg,#1d2a1f,#7d9461)',
                  sand: 'linear-gradient(160deg,#e9dfcf,#b99c7a)', ink: 'linear-gradient(160deg,#0a0a0a,#2a2a2a)', rose: 'linear-gradient(160deg,#f3d9dc,#b9788a)' };
  const css = `
.hx-home{position:relative;min-height:100%;width:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:40px 16px;background-size:cover;background-position:center}
.hx-home.walled{color:#fff;text-shadow:0 1px 8px #0006}.hx-home.walled .hx-mute{color:#ffffffcc}
.hx-time{display:flex;flex-direction:column;align-items:center;gap:6px}.hx-clock{font:200 60px/1.05 ui-sans-serif,system-ui,"Segoe UI",sans-serif;letter-spacing:-1px;font-variant-numeric:tabular-nums;margin:0}.hx-date{font-size:13px;opacity:.75;margin:0}
.hx-home .wordmark,.hx-home h1.wordmark{font:300 58px/1.1 ui-serif,"Times New Roman",Times,Georgia,serif;letter-spacing:-1.5px;margin:0;padding:0}
.hx-home p,.hx-home .hx-mute{margin:0!important;color:var(--mute);line-height:1.45}.hx-home .stats{font-size:12px;margin:0!important;font-variant-numeric:tabular-nums}.hx-home .stats b{color:var(--ink)}.hx-home.walled .stats b{color:#fff}
.wordmark{position:relative;width:fit-content;margin-left:auto;margin-right:auto;padding-right:.04em;text-align:center}.wm-dot{position:absolute;left:100%;bottom:0;font-style:normal;margin-left:-.04em}.hx-brand{display:flex;flex-direction:column;align-items:center;gap:8px}.hx-home .hint{font-size:11.5px;text-align:center;max-width:520px}
.hx-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(84px,96px));justify-content:center;gap:12px;width:min(640px,100%)}
.hx-tile{position:relative;display:flex;flex-direction:column;align-items:center;gap:6px;padding:10px 4px;border-radius:14px;cursor:pointer;min-width:0;touch-action:none}
.hx-tile:hover{background:#8881}.hx-tile i{width:46px;height:46px;border-radius:14px;display:grid;place-items:center;font:600 18px system-ui;font-style:normal;background:var(--card);color:var(--ink);border:1px solid var(--line);background-size:60%;background-position:center;background-repeat:no-repeat}
.hx-tile span{font-size:11.5px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hx-tile .hx-x{display:none;position:absolute;top:2px;right:8px;width:20px;height:20px;border-radius:50%;background:var(--ink);color:var(--bg);font-size:11px;align-items:center;justify-content:center;text-shadow:none}
.hx-edit .hx-tile .hx-x{display:flex}.hx-edit .hx-tile{animation:hxw .25s ease-in-out infinite alternate}.hx-tile.hx-drag{opacity:.3}.hx-tile.hx-over{outline:2px dashed var(--acc)}
@keyframes hxw{from{transform:rotate(-1.2deg)}to{transform:rotate(1.2deg)}}@media (prefers-reduced-motion:reduce){.hx-edit .hx-tile{animation:none}}
.hx-row{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
.hx-tour{max-width:440px;margin:0 auto;padding:20px 8px;display:flex;flex-direction:column;gap:18px;min-height:60vh;justify-content:center}.hx-tc{position:relative;min-height:240px}
.hx-ts{position:absolute;inset:0;text-align:center;opacity:0;transform:translateX(24px);transition:opacity .25s,transform .25s;pointer-events:none}.hx-ts.on{opacity:1;transform:none;pointer-events:auto}
.hx-ts .e{font-size:64px;margin-bottom:14px}.hx-ts h2{display:block!important;text-align:center;font:700 24px system-ui;margin:0 0 10px;color:var(--ink)}.hx-ts p{color:var(--mute);font-size:15px;line-height:1.55;margin:0}
.hx-dots{display:flex;gap:6px;justify-content:center}.hx-dots i{width:7px;height:7px;border-radius:50%;background:var(--line)}.hx-dots i.on{background:var(--ink);width:20px;border-radius:99px}
.hx-b{all:unset;cursor:pointer;padding:6px 12px;border-radius:99px;background:var(--card);color:var(--ink);border:1px solid var(--line);font-size:12px;text-shadow:none}
.hx-notes{width:min(640px,100%);min-height:70px;resize:vertical;border-radius:14px;border:1px solid var(--line);background:color-mix(in srgb,var(--card) 88%,transparent);color:var(--ink);padding:10px 12px;font:13px/1.45 system-ui;text-shadow:none}
.hx-pop{width:min(640px,100%);background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:14px;padding:12px;display:grid;gap:10px;text-shadow:none;font-size:12.5px}
.hx-sw{width:30px;height:30px;border-radius:50%;border:2px solid var(--line);cursor:pointer}.hx-sw.on{border-color:var(--acc)}
.hx-note{font-size:12px;color:var(--mute);text-align:center;margin-top:6px}.hx-add{display:flex;gap:6px;width:min(640px,100%)}.hx-add input,.hx-in{flex:1;min-width:0;padding:8px 10px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:13px system-ui}
.hx-list{display:grid;gap:6px}.hx-item{display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:var(--card)}
.hx-item div{flex:1;min-width:0}.hx-item b{display:block;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.hx-item small{color:var(--mute)}
.hx-seg{display:flex;gap:4px;flex-wrap:wrap}.hx-seg .hx-b.on{background:var(--ink);color:var(--bg)}
.hx-lbl{color:var(--mute);font-size:11.5px;text-transform:uppercase;letter-spacing:.06em;margin-top:6px}
.hx-shot{position:fixed;inset:0;z-index:50;background:#000d;display:flex;flex-direction:column}
.hx-shot .hx-tools{display:flex;gap:6px;align-items:center;padding:10px;flex-wrap:wrap;background:#111;color:#eee}
.hx-shot .hx-tools .hx-b{background:#222;color:#eee;border-color:#333}.hx-shot .hx-tools .hx-b.on{background:#eee;color:#111}
.hx-shot .hx-wrap{flex:1;overflow:auto;display:flex;justify-content:center;align-items:flex-start;padding:12px}
.hx-shot canvas{max-width:100%;height:auto;touch-action:none;box-shadow:0 8px 40px #000;cursor:crosshair;background:#fff}
.hx-col{width:22px;height:22px;border-radius:50%;border:2px solid #555;cursor:pointer}.hx-col.on{border-color:#fff}`;
  if (!document.getElementById('hx-css')) { const s = document.createElement('style'); s.id = 'hx-css'; s.textContent = css; document.head.append(s); }

  let editing = false, customizing = false, clockT;
  let wallStyle = function () {
    const w = A.pref('sp_bg') || 'none';
    if (w === 'image') { const img = LS.get('wall', ''); return img ? `url("${img}")` : ''; }
    if (/^#[0-9a-f]{6}$/i.test(w)) return w;
    return WALLS[w] || '';
  }
  function home(el, opts = {}) {
    const st = A.state(), bms = (st.bookmarks || []).filter(b => b.folder !== 'reading'), bg = wallStyle(), priv = !!opts.priv;
    const gm = ['buddy', 'pet'].includes(A.pref('ghost_mode')) && window.HUSH_GHOST ? A.pref('ghost_mode') : 'off';
    const scoresOn = A.pref('sp_scores') === 'on' && !priv && !!window.HUSH_SCORES;
    const clock = A.pref('sp_clock') !== 'off', notes = A.pref('sp_notes') === 'on' && !priv;
    el.innerHTML = `<div class="hx-home ${bg && !priv ? 'walled' : ''}" style="${bg && !priv ? 'background:' + esc(bg) + ';background-size:cover;background-position:center' : ''}">
      ${clock ? '<div class=hx-time><div class=hx-clock></div><div class=hx-date></div></div>' : ''}
      <div class=hx-brand>${opts.top || ''}</div>
      <div class="hx-grid ${editing ? 'hx-edit' : ''}">${bms.slice(0, 24).map(b => { const ic = opts.icon && opts.icon(b.url);
        return `<div class=hx-tile draggable=${editing} data-u="${esc(b.url)}" title="${esc(b.title || host(b.url))}"><i style="${favStyle(b.url)}">${esc((host(b.url) || '?')[0].toUpperCase())}</i><span>${esc(b.title || host(b.url))}</span><b class=hx-x data-rm="${esc(b.url)}">✕</b></div>` }).join('')}</div>
      ${gm !== 'off' && !priv ? '<div class=hx-ghost></div>' : ''}
      ${scoresOn ? '<div class=hx-scores style="width:100%;display:flex;justify-content:center"></div>' : ''}
      ${editing ? `<form class=hx-add><input name=u placeholder="Add a site — example.com" autocomplete=off><button class=hx-b>Add</button></form><div class=hx-note>Drag to rearrange. Double-tap empty space or tap Done to finish.</div>` : ''}
      ${notes ? `<textarea class=hx-notes placeholder="Quick notes — saved on this device">${esc(LS.get('notes', ''))}</textarea>` : ''}
      ${customizing ? customizer() : ''}
      <div class=hx-row>${priv ? '' : `<button class=hx-b data-a=edit>${editing ? 'Done' : 'Edit shortcuts'}</button><button class=hx-b data-a=custom>${customizing ? 'Close' : 'Customize'}</button>`}</div>
      ${opts.bottom || ''}</div>`;
    const tick = () => { const c = el.querySelector('.hx-clock'); if (!c) return clearInterval(clockT); const d = new Date();
      c.textContent = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); el.querySelector('.hx-date').textContent = d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }); };
    clearInterval(clockT); if (clock) { tick(); clockT = setInterval(tick, 15000); }
    const redraw = () => home(el, opts);
    el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { if (b.dataset.a === 'edit') editing = !editing; else customizing = !customizing; redraw(); });
    const n = el.querySelector('.hx-notes'); if (n) n.oninput = () => LS.set('notes', n.value.slice(0, 20000));
    const f = el.querySelector('.hx-add'); if (f) f.onsubmit = async e => { e.preventDefault(); let v = f.u.value.trim(); if (!v) return;
      if (!/^https?:\/\//.test(v)) v = 'https://' + v; if (!host(v)) return A.toast('That isn’t a web address');
      try { await A.inv('bookmark_add', { title: host(v), url: v }); await A.reload(); redraw(); } catch (err) { A.toast(String(err)); } };
    el.querySelectorAll('[data-rm]').forEach(x => x.onclick = async e => { e.stopPropagation(); await A.inv('bookmark_remove', { url: x.dataset.rm, reading: false }); await A.reload(); redraw(); });
    // Tap opens; in edit mode drag to rearrange (mouse: HTML drag; touch: pointer drag over tiles).
    const tiles = [...el.querySelectorAll('.hx-tile')];
    const order = async (from, to) => { const urls = bms.map(b => b.url), i = urls.indexOf(from), j = urls.indexOf(to); if (i < 0 || j < 0 || i === j) return;
      urls.splice(j, 0, urls.splice(i, 1)[0]); await A.inv('bookmarks_reorder', { urls }); await A.reload(); redraw(); };
    tiles.forEach(t => {
      t.onclick = () => { if (!editing) A.open(t.dataset.u); };
      if (!editing) { if (opts.long) { let lt; t.addEventListener('pointerdown', () => lt = setTimeout(() => { editing = true; redraw(); }, 550)); ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => t.addEventListener(ev, () => clearTimeout(lt))); } return; }
      t.ondragstart = e => { e.dataTransfer.setData('text/hx', t.dataset.u); t.classList.add('hx-drag'); };
      t.ondragend = () => t.classList.remove('hx-drag');
      t.ondragover = e => { e.preventDefault(); t.classList.add('hx-over'); }; t.ondragleave = () => t.classList.remove('hx-over');
      t.ondrop = e => { e.preventDefault(); t.classList.remove('hx-over'); order(e.dataTransfer.getData('text/hx'), t.dataset.u); };
      t.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' || e.target.closest('[data-rm]')) return; t.classList.add('hx-drag'); t.setPointerCapture(e.pointerId);
        let over = null; t.onpointermove = m => { const o = document.elementFromPoint(m.clientX, m.clientY)?.closest('.hx-tile'); tiles.forEach(x => x.classList.toggle('hx-over', x === o && x !== t)); over = o; };
        t.onpointerup = () => { t.onpointermove = t.onpointerup = null; t.classList.remove('hx-drag'); tiles.forEach(x => x.classList.remove('hx-over')); if (over && over !== t) order(t.dataset.u, over.dataset.u); }; });
    });
    // Like iOS: double-tap empty space to leave rearrange mode.
    let lastUp = 0, lx = 0, ly = 0;
    el.onpointerup = e => { if (!editing) return; if (e.target.closest('.hx-tile,button,input,textarea,form,a,.hx-scores,.hx-notes')) { lastUp = 0; return; }
      const n = Date.now(); if (n - lastUp < 450 && Math.hypot(e.clientX - lx, e.clientY - ly) < 45) { lastUp = 0; editing = false; redraw(); } else { lastUp = n; lx = e.clientX; ly = e.clientY; } };
    if (customizing) wireCustomizer(el, redraw);
    if (scoresOn) HUSH_SCORES.mount(el.querySelector('.hx-scores'), A); else if (window.HUSH_SCORES) HUSH_SCORES.stop();
    if (gm !== 'off' && !priv) HUSH_GHOST.mount(el.querySelector('.hx-ghost'), gm); else if (window.HUSH_GHOST) HUSH_GHOST.stop();
    if (opts.after) opts.after();
  }
  const leagueList = () => String(A.pref('sp_leagues') || 'nfl,cfb,nba,cbb,nhl').split(',').filter(Boolean);
  const leagueOn = k => leagueList().includes(k);
  function customizer() {
    const w = A.pref('sp_bg') || 'none';
    return `<div class=hx-pop><div class=hx-lbl>Background</div><div class=hx-row style="justify-content:flex-start">
      ${Object.entries(WALLS).map(([k, v]) => `<div class="hx-sw ${w === k ? 'on' : ''}" data-w="${k}" title="${k}" style="background:${v || 'var(--bg)'}"></div>`).join('')}
      <label class="hx-sw ${/^#/.test(w) ? 'on' : ''}" title="Pick a color" style="background:${/^#/.test(w) ? w : 'conic-gradient(red,yellow,lime,cyan,blue,magenta,red)'};position:relative"><input type=color data-c style="opacity:0;position:absolute;inset:0;width:100%;height:100%"></label>
      <label class=hx-b>Your photo…<input type=file accept="image/*" data-img hidden></label></div>
      <div class=hx-lbl>Hush the ghost</div><div class=hx-seg>${[['off', 'Off'], ['buddy', 'Buddy'], ['pet', 'Pocket pet']].map(([v, l]) => `<button class="hx-b ${(A.pref('ghost_mode') || 'off') === v ? 'on' : ''}" data-gm="${v}">${l}</button>`).join('')}</div>
      <div class=hx-lbl>Show</div><div class=hx-seg>
      <button class="hx-b ${A.pref('sp_clock') !== 'off' ? 'on' : ''}" data-t=sp_clock>Clock</button><button class="hx-b ${A.pref('sp_notes') === 'on' ? 'on' : ''}" data-t=sp_notes>Quick notes</button>
      <button class="hx-b ${A.pref('sp_stats') !== 'off' ? 'on' : ''}" data-t=sp_stats>Blocked count</button><button class="hx-b ${A.pref('sp_scores') === 'on' ? 'on' : ''}" data-t=sp_scores>Sports scores</button>${A.pref('sp_scores') === 'on' ? `<button class="hx-b ${A.pref('sp_alerts') === 'on' ? 'on' : ''}" data-t=sp_alerts>Game alerts</button>` : ''}</div>
      ${A.pref('sp_scores') === 'on' && window.HUSH_SCORES ? `<div class=hx-lbl>Leagues</div><div class=hx-seg style="flex-wrap:wrap">${Object.entries(HUSH_SCORES.LEAGUES).map(([k, v]) => `<button class="hx-b ${leagueOn(k) ? 'on' : ''}" data-lg2="${k}">${v}</button>`).join('')}</div><div class=hint style="margin-top:6px">Scores come from ESPN, so ESPN can see your IP address when the widget loads.</div>` : ''}</div>`;
  }
  function wireCustomizer(el, redraw) {
    el.querySelectorAll('[data-w]').forEach(s => s.onclick = async () => { await A.setPref('sp_bg', s.dataset.w); redraw(); });
    el.querySelectorAll('[data-gm]').forEach(b => b.onclick = async () => { await A.setPref('ghost_mode', b.dataset.gm); redraw(); });
    el.querySelectorAll('[data-lg2]').forEach(b => b.onclick = async () => { const k = b.dataset.lg2, l = leagueList(), n = l.includes(k) ? l.filter(x => x !== k) : l.concat(k); await A.setPref('sp_leagues', (n.length ? n : [k]).join(',')); redraw(); });
    const c = el.querySelector('[data-c]'); if (c) c.onchange = async () => { await A.setPref('sp_bg', c.value); redraw(); };
    el.querySelectorAll('[data-t]').forEach(b => b.onclick = async () => { const k = b.dataset.t, on = k === 'sp_notes' || k === 'sp_scores' || k === 'sp_alerts' ? A.pref(k) === 'on' : A.pref(k) !== 'off';
      await A.setPref(k, on ? 'off' : 'on'); if (k === 'sp_alerts' && !on) { try { A.askNotify && A.askNotify(); } catch {} A.toast('Tap the star on a team to follow it. You get an alert when its game starts and ends.'); } if (window.HUSH_SCORES && /^sp_(scores|alerts)$/.test(k)) HUSH_SCORES.watch(A); redraw(); });
    const f = el.querySelector('[data-img]'); if (f) f.onchange = () => { const file = f.files[0]; if (!file) return;
      const img = new Image(); img.onload = async () => { const s = Math.min(1, 1920 / Math.max(img.width, img.height)), cv = document.createElement('canvas');
        cv.width = img.width * s; cv.height = img.height * s; cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        LS.set('wall', cv.toDataURL('image/jpeg', 0.82)); URL.revokeObjectURL(img.src); await A.setPref('sp_bg', 'image'); redraw(); };
      img.src = URL.createObjectURL(file); };
  }

  // ---------------------------------------------------------------- Boosts
  const FONTS = [['', 'Site font'], ['serif', 'Serif'], ['sans', 'Sans'], ['mono', 'Mono'], ['readable', 'Easy-read']];
  const TONES = [['', 'Site colors'], ['sepia', 'Sepia'], ['contrast', 'High contrast'], ['gray', 'Grayscale']];
  function boost(el, h, done) {
    const st = A.state(), b = Object.assign({ font: '', scale: 100, tone: '', hide_images: false, css: '' }, (st.site_boost || {})[h] || {});
    const zaps = (st.filters || []).filter(f => f.startsWith(h + '##') || f.startsWith('www.' + h + '##'));
    el.innerHTML = `<div class=hx-lbl>Font</div><div class=hx-seg>${FONTS.map(([v, l]) => `<button class="hx-b ${b.font === v ? 'on' : ''}" data-font="${v}">${l}</button>`).join('')}</div>
      <div class=hx-lbl>Text size · <span data-sv>${b.scale}%</span></div><input type=range min=70 max=200 step=10 value="${b.scale}" data-scale style="width:100%">
      <div class=hx-lbl>Colors</div><div class=hx-seg>${TONES.map(([v, l]) => `<button class="hx-b ${b.tone === v ? 'on' : ''}" data-tone="${v}">${l}</button>`).join('')}</div>
      <div class=hx-lbl>Images</div><div class=hx-seg><button class="hx-b ${b.hide_images ? 'on' : ''}" data-img>Hide images</button></div>
      <div class=hx-lbl>Zap elements</div><div class=hx-seg><button class=hx-b data-zap>Pick something to remove…</button></div>
      <div class=hx-list style="margin-top:6px">${zaps.map(z => `<div class=hx-item><div><b>${esc(z.split('##')[1])}</b><small>hidden on ${esc(h)}</small></div><button class=hx-b data-unzap="${esc(z)}">Bring back</button></div>`).join('') || '<small style="color:var(--mute)">Nothing zapped on this site yet.</small>'}</div>
      <div class=hx-lbl>Your own CSS (advanced)</div><textarea class=hx-notes data-css placeholder="e.g. .sidebar{display:none}" style="width:100%;font-family:ui-monospace,monospace">${esc(b.css)}</textarea>
      <div class=hx-row style="justify-content:flex-start;margin-top:8px"><button class=hx-b data-save>Apply</button><button class=hx-b data-reset>Reset this site</button></div>
      <small style="color:var(--mute);display:block;margin-top:8px">Boosts are saved for ${esc(h)} and applied every time it loads.</small>`;
    const save = async (again = true) => { b.scale = +b.scale; const empty = !b.font && b.scale === 100 && !b.tone && !b.hide_images && !b.css.trim();
      try { await A.inv('boost_set', { host: h, boost: empty ? null : b }); await A.reload(); if (done) done(); if (again) boost(el, h, done); } catch (e) { A.toast(String(e)); } };
    el.querySelectorAll('[data-font]').forEach(x => x.onclick = () => { b.font = x.dataset.font; save(); });
    el.querySelectorAll('[data-tone]').forEach(x => x.onclick = () => { b.tone = x.dataset.tone; save(); });
    const r = el.querySelector('[data-scale]'); r.oninput = () => el.querySelector('[data-sv]').textContent = r.value + '%'; r.onchange = () => { b.scale = +r.value; save(); };
    el.querySelector('[data-img]').onclick = () => { b.hide_images = !b.hide_images; save(); };
    el.querySelector('[data-save]').onclick = () => { b.css = el.querySelector('[data-css]').value.slice(0, 4000); save(); A.toast('Boost applied'); };
    el.querySelector('[data-reset]').onclick = async () => { Object.assign(b, { font: '', scale: 100, tone: '', hide_images: false, css: '' }); await save(); A.toast('Site reset'); };
    el.querySelector('[data-zap]').onclick = () => A.zap();
    el.querySelectorAll('[data-unzap]').forEach(x => x.onclick = async () => { await A.inv('remove_custom_filter', { filter: x.dataset.unzap }); await A.reload(); boost(el, h, done); A.toast('Restored — reload to see it'); });
  }

  // ---------------------------------------------------------------- auto-archive
  const archived = () => LS.get('archive', []);
  function archiveSweep(tabs, cur, close) {
    const hrs = +(A.pref('archive') || 0); if (!hrs) return;
    const cutoff = Date.now() - hrs * 3600e3, list = archived();
    for (const t of tabs) {
      if (t.id === cur || t.priv || t.tor || (A.torOn && A.torOn()) || t.audio || t.pinned || !t.url || !/^https?:/.test(t.url)) continue;
      if ((t.last || t.opened || Date.now()) > cutoff) continue;
      list.unshift({ url: t.url, title: t.title || host(t.url), ws: t.ws, at: Date.now() }); close(t.id);
    }
    LS.set('archive', list.slice(0, 500));
  }
  function archivePanel(el, restore) {
    const draw = q => { const all = archived(), ql = (q || '').toLowerCase(), list = all.filter(a => !ql || (a.title + ' ' + a.url).toLowerCase().includes(ql));
      el.querySelector('.hx-list').innerHTML = list.slice(0, 200).map(a => `<div class=hx-item><div><b>${esc(a.title)}</b><small>${esc(host(a.url))} · archived ${esc(ago(a.at))}</small></div>
        <button class=hx-b data-open="${esc(a.url)}">Restore</button><button class=hx-b data-del="${esc(a.url)}" aria-label="Remove">✕</button></div>`).join('') || '<small style="color:var(--mute)">Nothing archived.</small>';
      el.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { LS.set('archive', archived().filter(a => a.url !== b.dataset.open)); restore(b.dataset.open); });
      el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { LS.set('archive', archived().filter(a => a.url !== b.dataset.del)); draw(el.querySelector('.hx-in').value); }); };
    const v = A.pref('archive') || '0';
    el.innerHTML = `<div class=hx-lbl>Archive tabs you haven’t opened in</div><div class=hx-seg>${[['0', 'Never'], ['12', '12 hours'], ['24', '1 day'], ['72', '3 days'], ['168', '1 week']].map(([k, l]) => `<button class="hx-b ${v === k ? 'on' : ''}" data-ar="${k}">${l}</button>`).join('')}</div>
      <p style="color:var(--mute);font-size:12px;margin:8px 0">Archived tabs close quietly and wait here. Private tabs, playing tabs and the tab you’re on are never archived.</p>
      <input class=hx-in placeholder="Search archived tabs" style="width:100%;margin-bottom:8px"><div class=hx-list></div>
      <div class=hx-row style="justify-content:flex-start;margin-top:8px"><button class=hx-b data-clear>Clear archive</button></div>`;
    el.querySelectorAll('[data-ar]').forEach(b => b.onclick = async () => { await A.setPref('archive', b.dataset.ar); archivePanel(el, restore); });
    el.querySelector('.hx-in').oninput = e => draw(e.target.value);
    el.querySelector('[data-clear]').onclick = () => { LS.set('archive', []); draw(''); };
    draw('');
  }
  const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };

  // ---------------------------------------------------------------- screenshot markup
  function markup(dataUrl, { save, name = 'Hush screenshot' }) {
    const box = document.createElement('div'); box.className = 'hx-shot';
    const COLORS = ['#ff3b30', '#ffcc00', '#34c759', '#0a84ff', '#ffffff', '#111111'];
    box.innerHTML = `<div class=hx-tools>${[['pen', 'Pen'], ['mark', 'Highlighter'], ['arrow', 'Arrow'], ['box', 'Box'], ['blur', 'Hide']].map(([k, l]) => `<button class="hx-b ${k === 'pen' ? 'on' : ''}" data-tool=${k}>${l}</button>`).join('')}
      ${COLORS.map((c, i) => `<span class="hx-col ${i ? '' : 'on'}" data-col="${c}" style="background:${c}"></span>`).join('')}
      <span style="flex:1"></span><button class=hx-b data-undo>Undo</button><button class=hx-b data-copy>Copy</button>${navigator.canShare ? '<button class=hx-b data-share>Share</button>' : ''}<button class=hx-b data-save>Save</button><button class=hx-b data-close>✕</button></div>
      <div class=hx-wrap><canvas></canvas></div>`;
    document.body.append(box);
    const cv = box.querySelector('canvas'), g = cv.getContext('2d'), img = new Image(), hist = [];
    let tool = 'pen', col = COLORS[0], down = null, snap = null;
    img.onload = () => { cv.width = img.width; cv.height = img.height; g.drawImage(img, 0, 0); };
    img.src = dataUrl;
    const pt = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
    const lw = () => Math.max(3, cv.width / 300);
    cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); hist.push(g.getImageData(0, 0, cv.width, cv.height)); if (hist.length > 30) hist.shift();
      down = pt(e); snap = hist.at(-1); g.beginPath(); g.moveTo(...down); };
    cv.onpointermove = e => { if (!down) return; const p = pt(e);
      g.lineCap = g.lineJoin = 'round'; g.strokeStyle = col; g.fillStyle = col;
      if (tool === 'pen' || tool === 'mark') { g.globalAlpha = tool === 'mark' ? 0.35 : 1; g.lineWidth = tool === 'mark' ? lw() * 5 : lw(); g.lineTo(...p); g.stroke(); g.globalAlpha = 1; if (tool === 'mark') { g.putImageData(snap, 0, 0); g.globalAlpha = .35; g.stroke(); g.globalAlpha = 1; } return; }
      g.putImageData(snap, 0, 0); const [x0, y0] = down, [x1, y1] = p; g.lineWidth = lw();
      if (tool === 'box') g.strokeRect(x0, y0, x1 - x0, y1 - y0);
      else if (tool === 'blur') { g.fillStyle = '#111'; g.fillRect(x0, y0, x1 - x0, y1 - y0); }
      else { const a = Math.atan2(y1 - y0, x1 - x0), L = lw() * 5; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1);
        g.moveTo(x1, y1); g.lineTo(x1 - L * Math.cos(a - .5), y1 - L * Math.sin(a - .5)); g.moveTo(x1, y1); g.lineTo(x1 - L * Math.cos(a + .5), y1 - L * Math.sin(a + .5)); g.stroke(); } };
    cv.onpointerup = cv.onpointercancel = () => { down = null; };
    box.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => { tool = b.dataset.tool; box.querySelectorAll('[data-tool]').forEach(x => x.classList.toggle('on', x === b)); });
    box.querySelectorAll('[data-col]').forEach(b => b.onclick = () => { col = b.dataset.col; box.querySelectorAll('[data-col]').forEach(x => x.classList.toggle('on', x === b)); });
    box.querySelector('[data-undo]').onclick = () => { const h = hist.pop(); if (h) g.putImageData(h, 0, 0); };
    const close = () => { box.remove(); removeEventListener('keydown', key); };
    const key = e => { if (e.key === 'Escape') close(); else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') box.querySelector('[data-undo]').click(); };
    addEventListener('keydown', key);
    box.querySelector('[data-close]').onclick = close;
    const blob = () => new Promise(r => cv.toBlob(r, 'image/png'));
    box.querySelector('[data-copy]').onclick = async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': await blob() })]); A.toast('Copied'); } catch (e) { A.toast('Copy isn’t available here — use Save'); } };
    const sh = box.querySelector('[data-share]'); if (sh) sh.onclick = async () => { try { const f = new File([await blob()], name + '.png', { type: 'image/png' }); await navigator.share({ files: [f], title: name }); } catch (e) {} };
    box.querySelector('[data-save]').onclick = async () => { try { const where = await save(cv.toDataURL('image/png')); A.toast(where ? 'Saved to ' + where : 'Saved'); close(); } catch (e) { A.toast(String(e)); } };
    return close;
  }

  // ---------------------------------------------------------------- actions, gestures, quick wheel
  // A.act(id) runs an action on the current platform; ids are shared with tools.js (the in-page wheel).
  const ACTIONS = { none: 'Do nothing', back: 'Back', forward: 'Forward', reload: 'Reload', newtab: 'New tab', closetab: 'Close tab', reopen: 'Reopen closed tab',
    nexttab: 'Next tab', prevtab: 'Previous tab', top: 'Scroll to top', bottom: 'Scroll to bottom', find: 'Find in page', reader: 'Reader view', summarize: 'Summarize this page', privacy: 'Privacy check of this site', gameday: 'Game day', memory: 'Search my memory', vault: 'Open the vault', listen: 'Listen to page',
    screenshot: 'Screenshot', tor: A.mobile ? 'Tor mode on/off' : 'Open in Tor tab', newid: 'New Tor identity', bookmark: 'Bookmark page', copylink: 'Copy link', dark: 'Dark mode on/off',
    alltabs: 'All tabs', home: 'Start page', private: 'New private tab', mute: 'Mute tab', boosts: 'Boosts', destruct: 'Self-destruct tab…', panic: 'Panic: close private & Tor tabs, lock Murmur' };
  const SLOTS = A.mobile
    ? [['TL', 'Two fingers ←', 'nexttab'], ['TR', 'Two fingers →', 'prevtab'], ['TD', 'Two fingers ↓', 'reload'], ['TU', 'Two fingers ↑', 'alltabs']]
    : [['L', 'Right-drag ←', 'back'], ['R', 'Right-drag →', 'forward'], ['D', 'Right-drag ↓', 'closetab'], ['U', 'Right-drag ↑', 'newtab'],
       ['DR', 'Right-drag ↓ then →  (L shape)', 'reopen'], ['UD', 'Right-drag ↑ then ↓', 'reload'], ['RL', 'Right-drag → then ←', 'top'], ['LR', 'Right-drag ← then →', 'bottom'],
       ['TL', 'Touchscreen: two fingers ←', 'back'], ['TR', 'Touchscreen: two fingers →', 'forward']];
  const slotPref = g => 'g_' + g.toLowerCase();
  let GEST = [];
  function gesture(ev) {
    const id = ev.action || (() => { const sl = SLOTS.find(x => x[0] === ev.g); return sl ? (A.pref(slotPref(sl[0])) || sl[2]) : null; })();
    // Any page can imitate a gesture, so an action asked for by name must be on your quick wheel (or be the reader's Summary button),
    // and a page can't fire them in a stream.
    if (ev.action && ev.action !== 'summarize' && !(A.pref('wheel') || WHEEL_DEF).split(',').includes(ev.action)) return;
    const t = Date.now(); GEST = GEST.filter(x => t - x < 4000); if (GEST.length >= 4) return; GEST.push(t);
    if (id === 'tor' && A.torOn && A.torOn() && !confirm('Turn off Tor mode? Sites will see your real address again.')) return;   // a page could have asked for this
    if (id && id !== 'none' && ACTIONS[id]) { A.toast(ACTIONS[id]); A.act(id); }
  }
  const WHEEL_DEF = 'back,forward,reload,newtab,closetab,screenshot';
  function gesturePanel(el) {
    const wheel = (A.pref('wheel') || WHEEL_DEF).split(',').filter(Boolean), opts = sel => Object.entries(ACTIONS).map(([k, l]) => `<option value=${k} ${k === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
    el.innerHTML = `<div class=hx-lbl>Gestures</div><div class=hx-seg><button class="hx-b ${A.pref('gestures') !== 'off' ? 'on' : ''}" data-gon>${A.pref('gestures') !== 'off' ? 'On' : 'Off'}</button></div>
      <p style="color:var(--mute);font-size:12px;margin:6px 0">${A.mobile ? 'Swipe on a page with two fingers. Two-finger touch-and-hold opens your quick wheel.' : 'Hold the right mouse button on a page and draw. A quick right-click still opens the normal menu; right-click and hold opens your quick wheel.'}</p>
      <div class=hx-list>${SLOTS.map(([g, l, d]) => `<div class=hx-item><div><b>${esc(l)}</b></div><select class=hx-in style="flex:0 1 170px;min-width:0;width:170px;max-width:55%" data-slot="${g}">${opts(A.pref(slotPref(g)) || d)}</select></div>`).join('')}</div>
      <div class=hx-lbl>Quick wheel · up to 8, in order clockwise from the top</div>
      <div class=hx-list>${[0, 1, 2, 3, 4, 5, 6, 7].map(i => `<div class=hx-item><div><b>${i + 1}</b></div><select class=hx-in style="flex:0 1 170px;min-width:0;width:170px;max-width:55%" data-w=${i}>${opts(wheel[i] || 'none')}</select></div>`).join('')}</div>
      <small style="color:var(--mute);display:block;margin-top:8px">Changes apply to pages you open or reload after this.</small>`;
    el.querySelector('[data-gon]').onclick = async () => { await A.setPref('gestures', A.pref('gestures') !== 'off' ? 'off' : 'on'); gesturePanel(el); };
    el.querySelectorAll('[data-slot]').forEach(x => x.onchange = () => A.setPref(slotPref(x.dataset.slot), x.value));
    el.querySelectorAll('[data-w]').forEach(x => x.onchange = () => A.setPref('wheel', [...el.querySelectorAll('[data-w]')].map(y => y.value).filter(v => v !== 'none').join(',')));
  }

  // ---------------------------------------------------------------- looks (themes)
  const LOOKS = {
    default: null,
    midnight: { bg: '#0b1020', card: '#131a2e', line: '#222b45', ink: '#e7ebf7', mute: '#8590b0', acc: '#7aa2ff', dark: true, wall: 'linear-gradient(160deg,#0b1020,#24305a)' },
    paper: { bg: '#f4efe6', card: '#fbf8f2', line: '#e3dacb', ink: '#2b2620', mute: '#8b8172', acc: '#9a4f2c', dark: false, wall: 'linear-gradient(160deg,#f4efe6,#e2d3b8)' },
    neon: { bg: '#0a0a0f', card: '#14141d', line: '#262638', ink: '#f2f2ff', mute: '#8a8aa8', acc: '#ff3df2', dark: true, wall: 'linear-gradient(160deg,#120022,#002a3a)' },
    forest: { bg: '#101612', card: '#18211b', line: '#26332a', ink: '#e4efe6', mute: '#83998a', acc: '#6fcf8c', dark: true, wall: 'linear-gradient(160deg,#0f1a12,#3a5a3f)' },
    ocean: { bg: '#eef5f8', card: '#ffffff', line: '#d5e5ec', ink: '#0f2a36', mute: '#6b8794', acc: '#0b84a5', dark: false, wall: 'linear-gradient(160deg,#dff0f6,#7fbcd2)' } };
  function applyLook() {
    const L = LOOKS[A.pref('look')] || null, r = document.documentElement.style;
    for (const k of ['bg', 'card', 'line', 'ink', 'mute', 'acc']) { if (L) r.setProperty('--' + k, L[k]); else r.removeProperty('--' + k); }
    if (L) { r.setProperty('--glow', L.acc + '33'); r.colorScheme = L.dark ? 'dark' : 'light'; document.documentElement.dataset.theme = L.dark ? 'dark' : 'light'; }
    else { r.removeProperty('--glow'); r.colorScheme = ''; }
    return !!L;
  }
  function lookPicker(el, after) {
    const cur = A.pref('look') || 'default';
    el.innerHTML = `<div class=hx-row style="justify-content:flex-start">${Object.entries(LOOKS).map(([k, L]) => `<button class="hx-b ${cur === k ? 'on' : ''}" data-look=${k} style="${L ? `background:${L.bg};color:${L.ink};border-color:${L.acc}` : ''}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>`;
    el.querySelectorAll('[data-look]').forEach(b => b.onclick = async () => { await A.setPref('look', b.dataset.look);
      const L = LOOKS[b.dataset.look]; if (L && (!A.pref('sp_bg') || A.pref('sp_bg') === 'none' || A.pref('sp_bg').startsWith('look:'))) await A.setPref('sp_bg', 'look:' + b.dataset.look);
      if (!L && (A.pref('sp_bg') || '').startsWith('look:')) await A.setPref('sp_bg', 'none');
      applyLook(); lookPicker(el, after); after && after(); });
  }
  const _wall = wallStyle;
  wallStyle = () => { const w = A.pref('sp_bg') || ''; if (w.startsWith('look:')) { const L = LOOKS[w.slice(5)]; return L ? L.wall : ''; } return _wall(); };

  // ---------------------------------------------------------------- self-destruct tabs
  const destructLabel = t => { if (!t.destruct) return ''; const m = Math.max(0, Math.ceil((t.destruct - Date.now()) / 60000)); return m >= 60 ? Math.round(m / 60) + ' h' : m + ' min'; };
  function destructSweep(tabs, close) { const now = Date.now(); for (const t of tabs) if (t.destruct && t.destruct <= now) { t.destruct = 0; close(t.id); } }
  const DESTRUCT = [['5 minutes', 5], ['15 minutes', 15], ['1 hour', 60], ['Never', 0]];

  // ---------------------------------------------------------------- change watch
  const watches = () => LS.get('watch', []);
  function watchAdd(w) { const list = watches().filter(x => !(x.url === w.url && x.sel === w.sel)); list.unshift({ ...w, last: w.text, at: Date.now(), changed: false }); LS.set('watch', list.slice(0, 40)); }
  let watching = false;
  async function watchSweep(force) {
    if (watching) return; watching = true; const list = watches(); let n = 0;
    for (const w of list) { if (!force && Date.now() - (w.checked || 0) < 30 * 60e3) continue;
      try { const now = await A.inv('watch_check', { url: w.url, sel: w.sel, tor: !!(w.tor || (A.torOn && A.torOn())) }); w.checked = Date.now();
        if (now == null) w.missing = true;
        else { w.missing = false; if (now !== w.last) { w.prev = w.last; w.last = now; w.changed = true; w.at = Date.now(); n++; A.toast('Changed on ' + host(w.url) + ': ' + now.slice(0, 60)); } } } catch (e) { w.err = String(e); } }
    LS.set('watch', list); watching = false; return n; }
  const watchCount = () => watches().filter(w => w.changed).length;
  function watchPanel(el, open) {
    const draw = () => { const list = watches();
      el.innerHTML = `<p style="color:var(--mute);font-size:12px;margin:0 0 10px">Hush checks these every 30 minutes while it’s open and tells you when they change. Pages that build their content with scripts may not be readable — those show “not found”.</p>
        <div class=hx-row style="justify-content:flex-start;margin-bottom:10px"><button class=hx-b data-add>Watch something on this page…</button><button class=hx-b data-now>Check now</button></div>
        <div class=hx-list>${list.map((w, i) => `<div class=hx-item style="${w.changed ? 'border-color:var(--acc)' : ''}"><div><b>${esc(w.last || '—')}</b><small>${esc(host(w.url))}${w.changed ? ` · changed${w.prev ? ' from “' + esc(w.prev.slice(0, 40)) + '”' : ''} · ${ago(w.at)}` : w.missing ? ' · not found on the page' : ' · no change'}</small></div>
          <button class=hx-b data-open=${i}>Open</button><button class=hx-b data-rm=${i} aria-label=Remove>✕</button></div>`).join('') || '<small style="color:var(--mute)">Nothing watched yet. Open a product page, then tap “Watch something on this page” and tap the price.</small>'}</div>`;
      el.querySelector('[data-add]').onclick = () => A.watchPick();
      el.querySelector('[data-now]').onclick = async () => { A.toast('Checking…'); const n = await watchSweep(true); A.toast(n ? n + ' changed' : 'No changes'); draw(); };
      el.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { const l = watches(); l[b.dataset.open].changed = false; LS.set('watch', l); open(l[b.dataset.open].url); });
      el.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { const l = watches(); l.splice(+b.dataset.rm, 1); LS.set('watch', l); draw(); }); };
    draw(); }

  // ---------------------------------------------------------------- sync by QR (desktop -> phone)
  function syncLink(tabs, maxLen = 2300) {
    const st = A.state(), bms = (st.bookmarks || []).filter(b => /^https?:/.test(b.url)), ui = st.settings.ui || {};
    const keep = ['color', 'look', 'theme', 'search', 'force_dark', 'fp', 'clean_links', 'video_bar', 'gestures', 'wheel', 'archive', 'sp_bg', 'sp_clock', 'sp_notes', 'bangs'].filter(k => ui[k] != null && !(k === 'sp_bg' && ui[k] === 'image'));
    const s = Object.fromEntries(keep.map(k => [k, ui[k]])); if (st.settings.search) s.search = st.settings.search;
    const t = tabs.filter(x => !x.priv && !x.tor && /^https:/.test(x.url)).map(x => x.url);
    const enc = o => 'hush://import#' + btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    let nb = bms.length, nt = t.length, link = enc({ v: 2, s, t, b: bms.map(b => [b.title.slice(0, 40), b.url, b.folder || '']) });
    while (link.length > maxLen && (nt > 0 || nb > 0)) { if (nt > nb / 2 && nt > 0) nt--; else nb--; link = enc({ v: 2, s, t: t.slice(0, nt), b: bms.slice(0, nb).map(b => [b.title.slice(0, 40), b.url, b.folder || '']) }); }
    return { link, tabs: nt, totalTabs: t.length, bookmarks: nb, totalBookmarks: bms.length, settings: Object.keys(s).length };
  }

  // ---------------------------------------------------------------- leaving a tab that's playing
  // A slim bar over the address bar: "Video from youtube.com — Mini player · Keep playing · Stop", with "Always".
  function mediaPrompt(parent, site, done) {
    document.getElementById('hx-mp')?.remove();
    const el = document.createElement('div'); el.id = 'hx-mp';
    el.innerHTML = `<style>#hx-mp{position:absolute;inset:4px 6px;z-index:20;display:flex;align-items:center;gap:6px;padding:0 6px 0 12px;border-radius:12px;background:var(--ink);color:var(--bg);font:12.5px system-ui;box-shadow:0 6px 24px #0004;animation:hxmp .18s ease-out}
      @keyframes hxmp{from{transform:translateY(-6px);opacity:0}}#hx-mp b{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:1}
      #hx-mp button{all:unset;cursor:pointer;padding:6px 10px;border-radius:9px;background:color-mix(in srgb,var(--bg) 16%,transparent);white-space:nowrap;font-weight:600}#hx-mp button:hover{background:color-mix(in srgb,var(--bg) 28%,transparent)}
      #hx-mp label{display:flex;align-items:center;gap:4px;opacity:.8;white-space:nowrap;cursor:pointer}#hx-mp .x{background:none;padding:6px}
      @media (max-width:520px){#hx-mp{font-size:11.5px;gap:4px;padding-left:10px}#hx-mp button{padding:6px 7px}#hx-mp b .p{display:none}}</style>
      <b>▶ ${esc(site || 'Video')}<span class=p> is playing</span></b><button data-c=mini>Mini player</button><button data-c=background>Keep playing</button><button data-c=pause>Stop</button>
      <label title="Always do what I pick"><input type=checkbox><span>Always</span></label><button class=x data-c=dismiss aria-label="Keep playing">✕</button>`;
    parent.append(el);
    let t = setTimeout(() => finish('background', false, true), 9000);
    el.addEventListener('pointerenter', () => clearTimeout(t));
    function finish(c, remember, quiet) { clearTimeout(t); el.remove(); done(c === 'dismiss' ? 'background' : c, remember, quiet); }
    el.querySelectorAll('[data-c]').forEach(b => b.onclick = () => finish(b.dataset.c, el.querySelector('input').checked));
  }
  // Privacy report card: what Hush did for you this week (counted only on this device).
  const weekKey = () => Math.floor(Date.now() / 604800e3);
  function bump(k, n = 1) { try { const r = JSON.parse(localStorage.getItem('hush.report') || '{}'); if (r.w !== weekKey()) { r.w = weekKey(); r.c = {}; } r.c[k] = (r.c[k] || 0) + n; localStorage.setItem('hush.report', JSON.stringify(r)); } catch (e) {} }
  function report(blockedWeek, M) { let c = {}; try { const r = JSON.parse(localStorage.getItem('hush.report') || '{}'); if (r.w === weekKey()) c = r.c || {}; } catch (e) {}
    const f = n => n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(n);
    const items = [[blockedWeek, 'ads & trackers blocked'], [c.tor || 0, 'pages opened through Tor'], [c.pop || 0, 'popup ads stopped'], [c.meta || 0, 'photos cleaned of location data']].filter(x => x[0] > 0);
    if (!items.length) return 'Ads, trackers and cookie banners are blocked automatically.';
    return `<div style="display:block;width:100%;flex:0 0 100%;text-align:center;font-weight:600;margin:0 0 2px">Your week with Hush</div><div style="display:block;width:100%;flex:0 0 100%;text-align:center">` + items.map(([n, l]) => `<b>${f(n)}</b> ${l}`).join(' · ') + '</div>'; }
  // Tab notes: a private note pinned to a page, kept only on this device.
  const noteKey = u => { try { const x = new URL(u); x.hash = ''; return x.origin + x.pathname.replace(/\/$/, '') + x.search; } catch (e) { return ''; } };
  const tabNote = { get: u => { try { return JSON.parse(localStorage.getItem('hush.tabnotes') || '{}')[noteKey(u)] || ''; } catch (e) { return ''; } },
    set: (u, t) => { try { const all = JSON.parse(localStorage.getItem('hush.tabnotes') || '{}'), k = noteKey(u); if (!k) return; if (t.trim()) all[k] = t.slice(0, 2000); else delete all[k]; localStorage.setItem('hush.tabnotes', JSON.stringify(all)); } catch (e) {} } };
  // ---------------- On-device assistant (Gemma 4). Off until you turn it on; then everything runs on this device.
  // kind: 'lm' = text-only model (small, light on memory); 'mm' = Gemma 4 (also loads its image/audio parts, so it needs a lot of memory).
  // Your assistant's name — like a Siri or a Jarvis, but yours. "AI Assistant" until you pick one.
  const aiName = () => { try { return (localStorage.getItem('hush.ai.name') || '').trim().slice(0, 24) || 'AI Assistant'; } catch (e) { return 'AI Assistant'; } };
  const aiNamed = () => { try { return !!(localStorage.getItem('hush.ai.name') || '').trim(); } catch (e) { return false; } };
  const aiRename = v => { try { localStorage.setItem('hush.ai.name', String(v || '').replace(/[<>"&]/g, '').trim().slice(0, 24)); } catch (e) {} try { window.dispatchEvent(new Event('hush-ai-name')); } catch (e) {} };
  // Cloud option: Groq, with the user's own free key (console.groq.com). Fast and much smarter than a phone model;
  // requests go through Tor so Groq never sees your IP, but Groq does see what you ask.
  // Groq changes its model line-up often, so Hush asks Groq which models this key can use and picks the best chat
  // models from that list (preferring big, smart ones) instead of hard-coding names that get retired.
  const GROQ_PREF = [/gpt-oss-120b/, /llama-4-maverick/, /qwen.*(32b|27b|235b)/, /70b/, /llama-4/, /gpt-oss/, /qwen/, /llama/, /gemma/, /mistral|mixtral/, /./];
  const groqModelsCache = () => { try { const c = JSON.parse(localStorage.getItem('hush.ai.groqModels') || 'null'); return c && Date.now() - c.at < 86400e3 ? c.list : null; } catch (e) { return null; } };
  async function groqModels() {
    const c = groqModelsCache(); if (c && c.length) return c;
    const w = await window.__TAURI__.core.invoke('groq_chat', { key: groqKey(), path: 'models', direct: groqVia === 'direct' && !torNow() || undefined, onlyTor: torNow() }); groqVia = w.via || groqVia;
    const ids = ((JSON.parse(w.body || '{}').data) || []).filter(m => m && m.id && m.active !== false).map(m => m.id)
      .filter(id => !/whisper|tts|guard|embed|playai|distil|orpheus|compound|safeguard|prompt/i.test(id));
    const list = ids.map(id => [GROQ_PREF.findIndex(r => r.test(id)), id]).sort((a, b) => a[0] - b[0]).map(x => x[1]).slice(0, 3);
    try { localStorage.setItem('hush.ai.groqModels', JSON.stringify({ at: Date.now(), list })); } catch (e) {}
    return list; }
  const torNow = () => !!(A.torOn && A.torOn());   // while Tor is in use the assistant may not fall back to a direct connection
  let groqVia = '';
  const groqKey = () => { try { return localStorage.getItem('hush.ai.groq') || ''; } catch (e) { return ''; } };
  async function groqAsk(prompt, on, max) {
    let last = '', models = [];
    try { models = await groqModels(); } catch (e) { const m = String(e && e.message || e); if (/key|limit|reach/i.test(m)) throw new Error(m); }
    if (!models.length) models = ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile'];
    for (const model of models) {
      try { const w = await window.__TAURI__.core.invoke('groq_chat', { key: groqKey(), direct: groqVia === 'direct' && !torNow() || undefined, onlyTor: torNow(), body: JSON.stringify({ model, max_tokens: Math.min(2048, max || 700), temperature: 0.4,
          messages: [{ role: 'system', content: 'You are ' + aiName() + ', a helpful, concise assistant inside the Hush privacy browser. Answer clearly; use short paragraphs or bullet points.' }, { role: 'user', content: String(prompt).slice(0, 60000) }] }) });
        // Groq's firewall often blocks Tor; then Hush goes direct. Remember that for this session (saves a slow failed try each time).
        groqVia = w.via || 'tor'; const r = JSON.parse(w.body || '{}'); try { localStorage.setItem('hush.ai.groqModel', model); } catch (e) {}
        const t = (((r.choices || [])[0] || {}).message || {}).content || ''; on && on(t); return t.trim(); }
      catch (e) { last = String(e && e.message || e); if (/key|limit|reach/i.test(last)) break; try { localStorage.removeItem('hush.ai.groqModels'); } catch (_) {} } }
    throw new Error(last || 'Groq didn’t answer');
  }
  const AI_MODELS = { lite: { id: 'onnx-community/gemma-3-1b-it-ONNX', kind: 'lm', name: 'Gemma 3 1B (Lite)', size: 'about 1 GB', mem: 3, note: 'Light on memory — the one for phones' },
    e2b: { id: 'onnx-community/gemma-4-E2B-it-ONNX', kind: 'mm', name: 'Gemma 4 E2B', size: 'about 1.5 GB download', mem: 8, note: 'Smarter; needs a phone or PC with 8 GB+ of memory' },
    e4b: { id: 'onnx-community/gemma-4-E4B-it-ONNX', kind: 'mm', name: 'Gemma 4 E4B', size: 'about 3 GB download', mem: 16, note: 'Smartest; for a desktop or laptop with 16 GB+' } };
  const MOBILE = /Android|iPhone|iPad/i.test(navigator.userAgent);
  // Crash guard: loading a model too big for the device's memory can close the whole app. A marker is set while
  // loading and cleared when it finishes; if it's still there at the next start, the app died while loading, so the
  // assistant is NOT loaded again automatically (that would crash on every start) and you're offered the Lite model.
  const BOOT = 'hush.ai.loading';
  const lsg = k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, lss = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} };
  const ai = (() => { let w = null, st = 'off', err = '', prog = {}, seq = 0, crash = false; const waits = {}, subs = new Set();
    const cfg = () => { try { return JSON.parse(localStorage.getItem('hush.ai') || '{}'); } catch (e) { return {}; } };
    const tell = () => subs.forEach(f => { try { f(); } catch (e) {} });
    let gotBytes = 0, wantBytes = 0, pct = 0;
    async function load() { if (w || !navigator.gpu) { if (!navigator.gpu) { st = 'error'; err = 'This device’s graphics chip can’t run the assistant (no WebGPU).'; tell(); } return; }
      st = 'loading'; err = ''; prog = {}; pct = 0; lss(BOOT, String(Date.now())); tell(); let ort = '1.22.0'; try { ort = (await (await fetch('vendor/ort/VERSION')).text()).trim() || ort; } catch (e) {}
      try { w = new Worker('assistant-worker.js', { type: 'module' }); } catch (e) { st = 'error'; err = 'Couldn’t start the assistant: ' + e.message; lss(BOOT, null); return tell(); }
      const fail = e => { st = 'error'; err = e; lss(BOOT, null); try { w.terminate(); } catch (_) {} w = null; tell(); };
      w.onerror = e => fail('The assistant stopped: ' + (e.message || 'out of memory?') + (MOBILE ? ' Try the Lite model.' : ''));
      w.onmessage = e => { const m = e.data; if (m.t === 'progress') { prog[m.file] = [m.loaded, m.total];
          // One steady bar: files arrive one after another, so the overall percent never jumps backwards.
          let a = 0, b = 0; for (const [l, t] of Object.values(prog)) { a += l; b += t; } pct = Math.max(pct, b ? Math.min(0.97, a / b) : 0); tell(); }
        else if (m.t === 'stage') { if (m.s === 'warm' && stage !== 'warm') { warmAt = Date.now(); clearTimeout(dog);
            // Watchdog: setting the model up should take a minute or two; if it never finishes, say so instead of sitting at 97%.
            dog = setTimeout(() => { if (st === 'loading') fail('Setting up the model is taking too long — this phone’s graphics chip may not handle it. Try again, or use a cloud assistant.'); }, 6 * 60e3); }
          stage = m.s; tell(); }
        else if (m.t === 'ready') { clearTimeout(dog); st = 'ready'; pct = 1; lss(BOOT, null); tell(); } else if (m.t === 'error' && !m.id) fail(m.e);
        else if (m.id && waits[m.id]) { const q = waits[m.id]; if (m.t === 'tok') { q.out += m.x; q.on && q.on(q.out); } else if (m.t === 'done') { delete waits[m.id]; q.res(q.out.trim()); } else if (m.t === 'error') { delete waits[m.id]; q.rej(new Error(m.e)); } } };
      const md = AI_MODELS[cfg().model] || AI_MODELS.lite; w.postMessage({ t: 'load', model: md.id, kind: md.kind, ort }); }
    let stage = '', warmAt = 0, dog = 0;
    return { cfg, on: () => !!cfg().on, status: () => (cfg().mode === 'groq' && groqKey() ? 'ready' : st), error: () => err, sub: f => (subs.add(f), () => subs.delete(f)),
      progress: () => pct, stage: () => stage,
      crashed: () => !!lsg(BOOT),
      // Try a key (one tiny request through Tor); on success switch the assistant to Groq.
      async connectGroq(key) { const prevK = groqKey(), prev = localStorage.getItem('hush.ai'); try { localStorage.removeItem('hush.ai.groqModels'); } catch (e) {} groqVia = '';
        try { localStorage.setItem('hush.ai.groq', key); localStorage.setItem('hush.ai', JSON.stringify({ on: true, mode: 'groq' })); await groqAsk('Reply with: ready', null, 10); this.useGroq(key); return true; }
        catch (e) { localStorage.setItem('hush.ai.groq', prevK); localStorage.setItem('hush.ai', prev || '{}'); throw e; } },
      useGroq(key) { localStorage.setItem('hush.ai.groq', key); localStorage.setItem('hush.ai', JSON.stringify({ on: true, mode: 'groq' })); if (w) { w.terminate(); w = null; } lss(BOOT, null); st = 'ready'; tell(); },
      cloud: () => cfg().mode === 'groq', groqVia: () => groqVia,
      enable(model) { localStorage.setItem('hush.ai', JSON.stringify({ on: true, model })); load(); },
      disable() { localStorage.setItem('hush.ai', JSON.stringify({ on: false })); if (w) w.terminate(); w = null; st = 'off'; tell(); },
      start() { if (cfg().mode === 'groq') { st = groqKey() ? 'ready' : 'off'; return tell(); } if (!cfg().on || w) return;
        if (lsg(BOOT)) { lss(BOOT, null); st = 'error'; err = 'Hush closed while loading the assistant last time — this device probably doesn’t have enough memory for ' + ((AI_MODELS[cfg().model] || {}).name || 'that model') + '. Pick the Lite model below.'; crash = true; return tell(); }
        load(); },
      wasCrash: () => crash,
      ask(prompt, on, max) { if (cfg().mode === 'groq') return groqAsk(prompt, on, max); return new Promise((res, rej) => { if (st !== 'ready') return rej(new Error('The assistant isn’t ready yet')); const id = ++seq; waits[id] = { res, rej, on, out: '' }; w.postMessage({ t: 'ask', id, prompt, max }); }); } }; })();
  function assistant(el, o) { // o: { pageText():Promise<string>, pageInfo():{host}?, close(), run? }
    // Setup screens (naming, choosing Groq / on-device, downloading) get a close button when shown full-screen.
    const xbtn = () => { if (o.close && !el.querySelector('.ax') && !el.querySelector('[data-xclose]')) el.insertAdjacentHTML('afterbegin', '<div style="display:flex;justify-content:flex-end;padding:8px 10px 0"><button data-xclose aria-label="Close" style="all:unset;cursor:pointer;width:36px;height:36px;border-radius:10px;display:grid;place-items:center;color:var(--mute);font-size:18px">✕</button></div>'); };
    el.addEventListener('click', e => { if (e.target.closest('[data-xclose]')) o.close(); });
    new MutationObserver(xbtn).observe(el, { childList: true });
    // First time: give it a name.
    if (!aiNamed()) { el.innerHTML = `<style>${AX_CSS}</style><div style="padding:18px;display:grid;gap:12px"><div class=ax-hi style="margin:0;padding:6px 0 0"><div class=ax-av>✦</div><h3>Name your AI assistant</h3></div>
      <p style="margin:0;color:var(--mute)">It’s yours — it runs on this device and helps you read, summarize and reply. Give it a name, like you would a Siri or a Jarvis.</p>
      <input class=txt id=ai-nm maxlength=24 placeholder="e.g. Nova, Jarvis, Echo, Sage" style="margin:0;font-size:16px">
      <div style="display:flex;gap:8px;flex-wrap:wrap">${['Nova', 'Jarvis', 'Sage', 'Atlas', 'Luna', 'Max'].map(n => `<button class=btn data-nm="${n}">${n}</button>`).join('')}</div>
      <div style="display:flex;gap:8px"><button class=btn data-skip>Keep “AI Assistant”</button><span style="flex:1"></span><button class=btn data-ok style="background:var(--ink);color:var(--bg)">Continue</button></div></div>`;
      const inp = el.querySelector('#ai-nm'), done = v => { aiRename(v || 'AI Assistant'); assistant(el, o); };
      el.querySelectorAll('[data-nm]').forEach(b => b.onclick = () => { inp.value = b.dataset.nm; inp.focus(); });
      el.querySelector('[data-ok]').onclick = () => done(inp.value.trim()); el.querySelector('[data-skip]').onclick = () => done('AI Assistant');
      inp.onkeydown = e => { if (e.key === 'Enter') done(inp.value.trim()); }; setTimeout(() => inp.focus(), 60); return; }
    el.addEventListener('click', e => { if (e.target.closest('[data-switch]')) { ai.disable(); view = ''; draw(); return; } const b = e.target.closest('[data-rename]'); if (!b) return; const v = prompt('Rename your assistant', aiName()); if (v && v.trim()) { aiRename(v); draw(); } });
    let view = '';
    const draw = () => { const st = ai.status(), c = ai.cfg();
      if (view === 'groq') { el.innerHTML = `<div style="padding:16px;display:grid;gap:12px;line-height:1.5"><h2 style="margin:0">Set up ${esc(aiName())} with Groq</h2>
        <p style="margin:0;color:var(--mute)">Groq runs big open AI models in the cloud — answers in about a second and much smarter than a phone model. The free plan gives <b>about 1,000 requests a day</b> (roughly 60 page summaries or hundreds of questions), just for you.</p>
        <ol style="margin:0;padding-left:20px;display:grid;gap:8px">
          <li>Tap <b>Get my free key</b> below — Groq’s key page opens in a Hush tab.</li>
          <li>Sign in with Google, GitHub or email. Free — no card needed.</li>
          <li>Tap <b>Create API Key</b>, name it “Hush”, and tap <b>Submit</b>.</li>
          <li>Hush spots the new key and shows <b>Use this key in Hush</b> — tap it. Done: you’ll land back here, ready to go.</li></ol>
        <p style="margin:0;font-size:12.5px;color:var(--mute)">Hush tries Tor first so Groq can’t see your IP. Groq’s firewall often blocks Tor, and then Hush connects directly — Groq then sees your IP address. Either way Groq sees what you ask. For fully private answers, use the on-device model.</p>
        <button class=btn data-gopen style="background:var(--ink);color:var(--bg);padding:12px;font-size:15px;justify-self:stretch;text-align:center">Get my free key →</button>
        <details><summary style="cursor:pointer;color:var(--mute);font-size:13px">Already have a key? Paste it</summary>
        <input class=txt id=gk placeholder="gsk_…" autocomplete=off spellcheck=false style="margin:0;font-family:ui-monospace,monospace" value="${esc(groqKey())}">
        <p style="margin:0;font-size:12px;color:var(--mute)">Your key stays on this device.</p>
        <div style="display:flex;gap:8px;margin-top:8px"><span style="flex:1"></span><button class=btn data-gsave>Save key</button></div></details>
        <button class=btn data-back style="justify-self:start">Back</button></div>`;
        el.querySelector('[data-back]').onclick = () => { view = ''; draw(); };
        el.querySelector('[data-gopen]').onclick = () => { try { localStorage.setItem('hush.ai.groqWait', String(Date.now())); A.open('https://console.groq.com/keys'); } catch (e) { A.toast('Go to console.groq.com/keys'); } };
        el.querySelector('[data-gsave]').onclick = async () => { const k = el.querySelector('#gk').value.trim(); if (!/^gsk_[A-Za-z0-9]{20,}$/.test(k)) return A.toast('That doesn’t look like a Groq key — it starts with gsk_');
          A.toast('Checking the key through Tor…');
          try { await ai.connectGroq(k); view = ''; A.toast(aiName() + ' is ready'); draw(); } catch (e) { A.toast(String(e && e.message || e)); } };
        return; }
      if (!c.on) { el.innerHTML = `<div style="padding:16px;display:grid;gap:12px">${axHead('Set up your AI assistant')}<p style="margin:0;color:var(--mute)">Summarize pages, explain things and draft replies. Pick how it runs — you can change it any time.</p>
        <button class=row data-groq style="all:unset;cursor:pointer;box-sizing:border-box;text-align:left;display:block;width:100%;padding:14px;border:1.5px solid var(--acc);border-radius:16px;background:var(--card);line-height:1.45"><b>Cloud — Groq</b> <small style="color:var(--acc)">· fastest &amp; smartest</small> · free key<br><small style="color:var(--mute)">Instant answers from big AI models. Free (about 1,000 requests a day). Groq sees what you ask. About 2 minutes to set up.</small></button>
        <div style="font:600 12px system-ui;color:var(--mute);margin-top:4px">OR ON THIS DEVICE — fully private</div>
        ${Object.entries(AI_MODELS).map(([k, m]) => { const rec = false && k, tight = (navigator.deviceMemory || (MOBILE ? 4 : 8)) < m.mem && m.mem > 3;
          return `<button class=row data-m=${k} style="all:unset;cursor:pointer;box-sizing:border-box;text-align:left;display:block;width:100%;padding:14px;border:1px solid var(--line);border-radius:16px;background:var(--card);line-height:1.45"><b>${m.name}</b>${rec ? ' <small style="color:var(--acc)">· recommended</small>' : ''} · ${m.size}<br><small style="color:var(--mute)">${m.note}${tight ? ' — <b>may be too big for this device and close Hush while loading</b>' : ''}</small></button>`; }).join('')}
        <p style="margin:0;font-size:12px;color:var(--mute)">The model is downloaded once from Hugging Face (Google’s open Gemma models) and kept on this device. ${navigator.gpu ? '' : '<b>This device can’t run it: no WebGPU support.</b>'}</p></div>`;
        el.querySelector('[data-groq]').onclick = () => { view = 'groq'; draw(); };
        el.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { if (!navigator.gpu) return A.toast('This device can’t run the assistant'); if (confirm('Download ' + AI_MODELS[b.dataset.m].name + ' (' + AI_MODELS[b.dataset.m].size + ')? Use Wi-Fi.')) { ai.enable(b.dataset.m); draw(); } }); return; }
      if (st !== 'ready') { el.innerHTML = `<div style="padding:16px;display:grid;gap:10px">${axHead('Set up your AI assistant')}${st === 'error' ? `<p>${esc(ai.error())}</p>${c.model !== 'lite' ? '<button class=btn data-lite>Switch to the Lite model</button>' : ''}<button class=btn data-retry>Try again</button>` : `<p>${ai.stage() === 'warm' ? 'Setting it up on your graphics chip — almost there… (first time can take 1–3 minutes; keep Hush open)' : 'Downloading… ' + Math.round(ai.progress() * 100) + '%'}</p><div style="height:6px;border-radius:3px;background:var(--line);overflow:hidden"><i style="display:block;height:100%;width:${Math.round(ai.progress() * 100)}%;background:var(--acc)"></i></div><p style="font-size:12px;color:var(--mute)">First time only — it’s kept on this device afterwards.</p>`}<button class=btn data-off>Turn off & remove</button></div>`;
        el.querySelector('[data-retry]')?.addEventListener('click', () => { ai.disable(); ai.enable(c.model); draw(); });
        el.querySelector('[data-lite]')?.addEventListener('click', () => { ai.disable(); ai.enable('lite'); draw(); }); el.querySelector('[data-off]').onclick = () => { ai.disable(); try { caches.keys().then(k => k.forEach(n => caches.delete(n))); } catch (e) {} draw(); }; return; }
      chat(el, o); };
    const un = ai.sub(() => { if (!el.isConnected) return un(); if (ai.status() !== 'ready' || !el.querySelector('.ax')) draw(); }); draw(); }

  // ---------- The assistant's chat screen ----------
  // One conversation per session (kept in memory, never saved). Messages stream in; the page you're on can be
  // used as context with one tap. Works the same in the phone sheet and the desktop dock.
  const AX_CSS = `.ax{display:flex;flex-direction:column;height:100%;min-height:420px;box-sizing:border-box;color:var(--ink);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
  .ax-h{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid var(--line)}
  .ax-av{width:38px;height:38px;border-radius:50%;flex:none;display:grid;place-items:center;font:700 16px system-ui;color:#fff;background:linear-gradient(135deg,#6d5efc,#22b8cf)}
  .ax-h b{display:block;font-size:16px}.ax-h small{display:block;color:var(--mute);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .ax-ib{all:unset;cursor:pointer;width:34px;height:34px;border-radius:10px;display:grid;place-items:center;color:var(--mute);flex:none}.ax-ib:hover{background:var(--card);color:var(--ink)}
  .ax-ib svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
  .ax-m{flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:12px;scroll-behavior:smooth}
  .ax-hi{margin:auto 0;text-align:center;padding:10px 4px}.ax-hi .ax-av{width:60px;height:60px;font-size:24px;margin:0 auto 10px}.ax-hi h3{margin:0 0 4px;font:700 20px system-ui}.ax-hi p{margin:0 0 16px;color:var(--mute);font-size:14px}
  .ax-sg{display:grid;grid-template-columns:1fr 1fr;gap:8px;text-align:left}
  .ax-sg button{all:unset;cursor:pointer;padding:12px;border:1px solid var(--line);border-radius:14px;background:var(--card);font-size:13.5px;line-height:1.35}.ax-sg button:hover{border-color:var(--acc)}
  .ax-sg button b{display:block;font-size:14px;margin-bottom:2px}.ax-sg button span{color:var(--mute)}
  .ax-u{align-self:flex-end;max-width:85%;background:var(--ink);color:var(--bg);padding:9px 13px;border-radius:18px 18px 4px 18px;white-space:pre-wrap;word-wrap:break-word}
  .ax-a{align-self:flex-start;max-width:92%;display:flex;gap:8px}.ax-a .ax-av{width:26px;height:26px;font-size:12px;margin-top:2px}
  .ax-a .t{background:var(--card);border:1px solid var(--line);padding:10px 13px;border-radius:4px 18px 18px 18px;white-space:pre-wrap;word-wrap:break-word;user-select:text}
  .ax-a .t.err{border-color:#d33;color:#d33}.ax-a .t:empty::after{content:"";display:inline-block;width:28px;height:8px;background:radial-gradient(circle,var(--mute) 35%,transparent 40%) 0 0/10px 8px repeat-x;animation:axd 1s steps(3) infinite}
  @keyframes axd{from{width:8px}to{width:30px}}
  .ax-tools{display:flex;gap:4px;margin-top:4px}.ax-tools button{all:unset;cursor:pointer;color:var(--mute);font-size:12px;padding:2px 8px;border-radius:8px}.ax-tools button:hover{background:var(--card);color:var(--ink)}
  .ax-c{border-top:1px solid var(--line);padding:10px 12px calc(10px + env(safe-area-inset-bottom,0px))}
  .ax-ctx{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:var(--mute);padding:4px 10px;border:1px solid var(--line);border-radius:999px;margin-bottom:8px;cursor:pointer;user-select:none;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  .ax-ctx.on{color:var(--ink);border-color:var(--acc);background:color-mix(in srgb,var(--acc) 10%,transparent)}
  .ax-row{display:flex;gap:8px;align-items:flex-end}.ax-row textarea{flex:1;resize:none;border:1px solid var(--line);border-radius:20px;padding:10px 14px;background:var(--card);color:var(--ink);font:15px/1.4 system-ui;max-height:140px;min-height:22px;outline:none}
  .ax-row textarea:focus{border-color:var(--acc)}
  .ax-send{all:unset;cursor:pointer;width:42px;height:42px;border-radius:50%;background:var(--ink);color:var(--bg);display:grid;place-items:center;flex:none}.ax-send:disabled{opacity:.35;cursor:default}
  .ax-send svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}`;
  const AX_SUGG = [['sum', 'Summarize', 'this page in a few lines', 'Summarize this web page in 4–6 short sentences.', true],
    ['key', 'Key points', 'as quick bullets', 'List the key points of this web page as short bullet points.', true],
    ['simple', 'Explain simply', 'no jargon', 'Explain what this web page says in simple words.', true],
    ['sumdoc', 'Summarize this PDF', 'the document you were reading', 'Summarize this document in 5–8 short bullet points, then list any important dates, numbers or action items.', true],
    ['ask', 'Ask anything', 'not about the page', '', false]];
  // Header used on the setup screens too (same look as the chat).
  const axHead = sub => `<style>${AX_CSS}</style><div class=ax-h style="padding:6px 0 14px;border:0"><div class=ax-av>${esc((aiName().trim()[0] || 'A').toUpperCase())}</div><div style="flex:1;min-width:0"><b>${esc(aiName())}</b><small>${esc(sub)}</small></div><button class=ax-ib data-rename title="Rename"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button></div>`;
  let axLog = [];   // [{r:'u'|'a', t, err}]
  function chat(el, o) {
    const name = aiName(), ini = esc(name.trim()[0] || 'A').toUpperCase(), sub = ai.cloud() ? (ai.groqVia() === 'direct' ? 'Groq · direct' : 'Groq · through Tor') : 'On this device · private';
    let ctx = o.ctx !== false;
    el.innerHTML = `<style>${AX_CSS}</style><div class=ax><div class=ax-h><div class=ax-av>${ini}</div><div style="flex:1;min-width:0"><b>${esc(name)}</b><small>${sub}</small></div>
      <button class=ax-ib data-new title="New chat"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
      <button class=ax-ib data-rename title="Rename"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button>
      <button class=ax-ib data-switch title="Change how it runs (Groq / on this device)"><svg viewBox="0 0 24 24"><circle cx=12 cy=12 r=3 /><path d="M19 12a7 7 0 0 0-.1-1l2-1.6-2-3.4-2.4 1a7 7 0 0 0-1.7-1L14.5 3h-4l-.4 2.6a7 7 0 0 0-1.7 1l-2.4-1-2 3.4L6 10.9a7 7 0 0 0 0 2.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 1.7 1l.4 2.6h4l.4-2.6a7 7 0 0 0 1.7-1l2.4 1 2-3.4-2-1.6c.1-.4.1-.7.1-1.1z"/></svg></button>
      ${o.close ? '<button class=ax-ib data-close title="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' : ''}</div>
      <div class=ax-m></div>
      <div class=ax-c><div class=ax-ctx></div><div class=ax-row><textarea rows=1 placeholder="Message ${esc(name)}…" enterkeyhint=send></textarea><button class=ax-send aria-label=Send disabled><svg viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button></div></div></div>`;
    const M = el.querySelector('.ax-m'), ta = el.querySelector('textarea'), send = el.querySelector('.ax-send'), cx = el.querySelector('.ax-ctx');
    let host = ''; Promise.resolve(o.pageInfo ? o.pageInfo() : null).then(p => { host = p && p.host || ''; paintCtx(); });
    const paintCtx = () => { cx.className = 'ax-ctx' + (ctx && host ? ' on' : ''); cx.style.display = host ? '' : 'none';
      cx.innerHTML = ctx ? `Using this page · ${esc(host)} <span style="opacity:.6">✕</span>` : `Use this page (${esc(host)})`; };
    cx.onclick = () => { ctx = !ctx; paintCtx(); };
    const bubble = m => m.r === 'u' ? `<div class=ax-u>${esc(m.t)}</div>`
      : `<div class=ax-a><div class=ax-av>${ini}</div><div><div class="t${m.err ? ' err' : ''}">${esc(m.t)}</div>${m.t && !m.err && !m.live ? '<div class=ax-tools><button data-copy>Copy</button></div>' : ''}</div></div>`;
    const paint = () => { M.innerHTML = axLog.length ? axLog.map(bubble).join('') : `<div class=ax-hi><div class=ax-av>${ini}</div><h3>Hi, I’m ${esc(name)}</h3><p>${ai.cloud() ? 'Fast answers from Groq.' : 'I run on this device — nothing you ask leaves it.'} What can I help with?</p>
        <div class=ax-sg>${AX_SUGG.filter(s => s[0] !== 'sumdoc' || window.__pdfText).map(([k, a, b]) => `<button data-sg=${k}><b>${a}</b><span>${b}</span></button>`).join('')}</div></div>`;
      M.querySelectorAll('[data-copy]').forEach((b, k) => b.onclick = () => { const txt = axLog.filter(m => m.r === 'a')[k]?.t || ''; try { navigator.clipboard.writeText(txt); A.toast('Copied'); } catch (e) {} });
      M.querySelectorAll('[data-sg]').forEach(b => b.onclick = () => { const s = AX_SUGG.find(x => x[0] === b.dataset.sg); if (!s[3]) { ta.focus(); return; } ask(s[1], s[3], true); });
      M.scrollTop = M.scrollHeight; };
    let busy = false;
    async function ask(shown, q, usePage) {
      if (busy) return; busy = true; send.disabled = true;
      axLog.push({ r: 'u', t: shown }); const a = { r: 'a', t: '', live: true }; axLog.push(a); paint();
      const tEl = () => M.querySelectorAll('.ax-a .t')[M.querySelectorAll('.ax-a .t').length - 1];
      let page = ''; if (usePage) { try { page = window.__pdfText || (await o.pageText()) || ''; } catch (e) {} if (!page.trim()) { a.t = 'I couldn’t read this page — open a website first, or turn off “Use this page”.'; a.err = true; a.live = false; busy = false; paint(); return; } }
      // Recent turns give follow-up questions context.
      const hist = axLog.slice(0, -2).slice(-6).map(m => (m.r === 'u' ? 'User: ' : name + ': ') + m.t.slice(0, 1500)).join('\n');
      const prompt = (hist ? 'Conversation so far:\n' + hist + '\n\n' : '') + (usePage ? `${q}\n\nWeb page${host ? ' (' + host + ')' : ''}:\n${page.slice(0, ai.cloud() ? 40000 : 12000)}` : q);
      try { await ai.ask(prompt, t => { a.t = t; const e = tEl(); if (e) { e.textContent = t; M.scrollTop = M.scrollHeight; } }, 900); }
      catch (e) { a.t = String(e && e.message || e); a.err = true; }
      a.live = false; busy = false; paint(); send.disabled = !ta.value.trim(); }
    const go = () => { const q = ta.value.trim(); if (!q || busy) return; ta.value = ''; ta.style.height = ''; send.disabled = true;
      ask(q, q, ctx && !!host); };
    ta.oninput = () => { send.disabled = !ta.value.trim() || busy; ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; };
    ta.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } };
    send.onclick = go;
    el.querySelector('[data-new]').onclick = () => { axLog = []; paint(); ta.focus(); };
    el.querySelector('[data-close]')?.addEventListener('click', () => o.close());
    paint(); paintCtx(); if (!A.mobile) setTimeout(() => ta.focus(), 80);
    if (o.run !== 'sumdoc' && window.__pdfText) window.__pdfText = '';
    if (o.run) { const s = AX_SUGG.find(x => x[0] === o.run); if (s && s[3]) setTimeout(() => ask(s[1], s[3], true), 120); }
  }
  // ---------- Report a problem ----------
  // Reports go straight to the Hush developer as an end-to-end encrypted Murmur message, through Tor — no accounts,
  // no third-party servers, and the developer can reply in the same chat. You choose what extra detail to include.
  // The developer's Hush ID (public, like a username). Reports are sent here.
  const DEV_ID = 'npub1etfs344sd8jvfkeq8uuetxjvx337xewx2j9qw940csxg8zst5qaqpsed64';
  const errLog = [];
  try { addEventListener('error', e => { errLog.push(new Date().toISOString().slice(11, 19) + ' ' + String(e.message || e.error || 'error').slice(0, 160)); if (errLog.length > 15) errLog.shift(); });
    addEventListener('unhandledrejection', e => { errLog.push(new Date().toISOString().slice(11, 19) + ' ' + String(e.reason && e.reason.message || e.reason || 'rejection').slice(0, 160)); if (errLog.length > 15) errLog.shift(); }); } catch (e) {}
  const REPORT_KINDS = [['bug', 'Something broke'], ['video', 'Video / split screen'], ['murmur', 'Murmur'], ['echo', 'Echo'], ['ai', 'AI assistant'], ['idea', 'Idea / request']];
  function reportForm(el, o) { // o: { send(text):Promise<bool>, info():object, site():string|null, close(), setup() }
    let kind = 'bug';
    const draw = () => { el.innerHTML = `<style>${AX_CSS}</style><div style="padding:16px 16px 24px;display:grid;grid-template-columns:minmax(0,1fr);gap:14px;max-width:560px;margin:0 auto;box-sizing:border-box;width:100%;font:15px/1.45 system-ui">
      <div class=ax-h style="padding:0;border:0"><div class=ax-av style="background:linear-gradient(135deg,#2bb3a3,#1e8f83)">!</div><div style="flex:1;min-width:0"><b>Report a problem</b><small>Goes straight to the developer · encrypted · through Tor</small></div>${o.close ? '<button class=ax-ib data-x title="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' : ''}</div>
      <div><div style="font-weight:650;margin-bottom:8px">What’s it about?</div><div style="display:flex;flex-wrap:wrap;gap:8px">${REPORT_KINDS.map(([k, l]) => `<button data-k=${k} style="all:unset;cursor:pointer;padding:8px 14px;border-radius:999px;border:1px solid ${k === kind ? 'var(--mur-d,#17796e)' : 'var(--line)'};background:${k === kind ? 'var(--mur-d,#17796e)' : 'var(--card)'};color:${k === kind ? '#fff' : 'var(--ink)'};font-size:14px">${l}</button>`).join('')}</div></div>
      <label style="display:grid;gap:8px"><span style="font-weight:650">What happened?</span>
        <textarea id=rp-t rows=6 maxlength=3000 placeholder="What you were doing, what you expected, and what happened instead. The more detail, the faster it gets fixed." style="box-sizing:border-box;width:100%;resize:vertical;border:1px solid var(--line);border-radius:14px;padding:12px;background:var(--card);color:var(--ink);font:15px/1.45 system-ui"></textarea></label>
      <div style="display:grid;gap:10px;font-size:14px">
        <label style="display:flex;gap:10px;align-items:flex-start"><input type=checkbox id=rp-dev checked style="margin-top:3px"><span>Include device details<br><small style="color:var(--mute)">Hush version, phone or PC, screen size, Tor on/off, split screen state</small></span></label>
        <label style="display:flex;gap:10px;align-items:flex-start"><input type=checkbox id=rp-err checked style="margin-top:3px"><span>Include recent error messages<br><small style="color:var(--mute)">${errLog.length ? errLog.length + ' recorded this session' : 'none recorded this session'}</small></span></label>
        ${o.site && o.site() ? `<label style="display:flex;gap:10px;align-items:flex-start"><input type=checkbox id=rp-site style="margin-top:3px"><span>Include the site I’m on<br><small style="color:var(--mute)">${esc(o.site())} — only if the problem is on this site</small></span></label>` : ''}
      </div>
      <button data-send style="all:unset;cursor:pointer;text-align:center;padding:13px;border-radius:14px;background:var(--mur-d,#17796e);color:#fff;font-weight:700">Send report</button>
      <p style="margin:0;color:var(--mute);font-size:12.5px">It arrives as a Murmur message, so the developer can reply to you right there. It carries your Hush ID and Murmur name, and what is ticked above. Error messages can mention a page you had open.</p></div>`;
      el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { const t = el.querySelector('#rp-t').value; kind = b.dataset.k; draw(); el.querySelector('#rp-t').value = t; });
      el.querySelector('[data-x]')?.addEventListener('click', () => o.close());
      el.querySelector('[data-send]').onclick = async () => {
        const t = el.querySelector('#rp-t').value.trim(); if (t.length < 5) return A.toast('Tell us a little about what happened');
        const lines = ['Hush report — ' + (REPORT_KINDS.find(x => x[0] === kind) || [0, kind])[1], '', t];
        if (el.querySelector('#rp-dev')?.checked) { const i = (await Promise.resolve(o.info()).catch(() => ({}))) || {}; lines.push('', '— Device —', ...Object.entries(i).map(([k, v]) => k + ': ' + v)); }
        if (el.querySelector('#rp-site')?.checked) lines.push('', 'Site: ' + o.site());
        if (el.querySelector('#rp-err')?.checked && errLog.length) lines.push('', '— Recent errors —', ...errLog.slice(-10));
        const b = el.querySelector('[data-send]'); b.textContent = 'Sending through Tor…'; b.style.opacity = '.7';
        let ok = false; try { ok = await o.send(lines.join('\n').slice(0, 3900)); } catch (e) {}
        if (ok === 'setup') { b.textContent = 'Send report'; b.style.opacity = ''; return; }
        if (!ok) { b.textContent = 'Send report'; b.style.opacity = ''; return A.toast('Couldn’t send — check your connection and try again'); }
        el.innerHTML = `<style>${AX_CSS}</style><div class=ax-hi style="padding:40px 20px"><div class=ax-av style="background:linear-gradient(135deg,#2bb3a3,#1e8f83)">✓</div><h3>Report sent — thank you</h3><p>It went straight to the developer. Any reply shows up in Murmur.</p>${o.close ? '<button class=hm-btn data-x style="all:unset;cursor:pointer;padding:11px 20px;border-radius:14px;background:var(--mur-d,#17796e);color:#fff;font-weight:650">Done</button>' : ''}</div>`;
        el.querySelector('[data-x]')?.addEventListener('click', () => o.close()); };
    };
    draw(); }
  const SEC = [['', 'Standard'], ['safer', 'Safer'], ['safest', 'Safest']];
  const LEAVE = [['ask', 'Ask me'], ['mini', 'Mini player'], ['background', 'Keep playing'], ['pause', 'Stop']];

  // Plain-language explainer for the ⓘ next to Tor.
  const TOR_INFO = `<div style="line-height:1.55;font-size:14px">
    <p style="margin:0 0 10px"><b>Tor</b> is a free, volunteer-run network that hides where you are on the internet. Normally every site you visit sees your IP address — which reveals your rough location and internet provider.</p>
    <p style="margin:0 0 10px">With Tor, your connection bounces through <b>three random relays</b> around the world, wrapped in three layers of encryption. The site only sees the last relay, and no single relay knows both who you are and what you’re visiting.</p>
    <p style="margin:0 0 6px"><b>Good for</b></p><ul style="margin:0 0 10px;padding-left:20px"><li>Hiding your location and IP from sites and trackers</li><li>Keeping your internet provider from seeing which sites you visit</li><li>Getting past some network blocks</li></ul>
    <p style="margin:0 0 6px"><b>Keep in mind</b></p><ul style="margin:0 0 10px;padding-left:20px"><li>Pages load slower — your traffic travels further</li><li>If you sign in to a site, that site still knows it’s you</li><li>Some sites show extra captchas or block Tor</li></ul>
    <p style="margin:0;color:var(--mute);font-size:12.5px">Hush has Tor built in (the Tor Project’s Arti engine), so there’s nothing to install. Hush Messenger always uses it.</p></div>`;
  // Settings search: filter rows by text; hide section titles with nothing left under them.
  function settingsSearch(root, input, rowSel) {
    const run = () => { const q = input.value.trim().toLowerCase(), re = q ? new RegExp('(^|[^a-z0-9])' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : null; let h = null, any = false;
      [...root.children].forEach(el => { if (el.tagName === 'H3') { if (h) h.style.display = any || !q ? '' : 'none'; h = el; any = false; return; }
        if (!el.matches(rowSel)) return; const ok = !q || re.test(el.textContent); el.style.display = ok ? '' : 'none'; if (ok) any = true; });
      if (h) h.style.display = any || !q ? '' : 'none'; };
    input.oninput = run; run();
  }
  // First-run tour: a few swipeable cards that show off what Hush can do.
  function tour(el, mobile, done) {
    const S = [
      ['', 'Private by default', 'Ads, trackers, cookie banners and fingerprinting are blocked on every site. Tap the shield for per-site settings.'],
      mobile ? ['', 'Built for your thumbs', 'Swipe the address bar ← → to switch tabs, swipe it down for all tabs, hold it for commands. Two-finger swipes and the quick wheel are customizable in Settings.']
             : ['', 'Gestures & the quick wheel', 'Hold the right mouse button and draw to go back, close tabs and more. Right-click and hold for your quick wheel. Ctrl+K finds anything.'],
      ['', 'Peek & floating video', mobile ? 'Hold a link to peek at it without leaving the page. Leave a playing video and it keeps going in a mini player.' : 'Shift-click a link to peek at it. Leave a playing video and it keeps going in a small player you can drag and resize.'],
      ['', 'Tor, built in', 'Hide your IP and location with one tap — the onion. No extra app, nothing to install.'],
      ['', 'Murmur', 'Private messages, photos, voice and video with other Hush users — end-to-end encrypted and always through Tor. No phone number.'],
      ['', 'Echo', 'Share with friends privately, or make a public profile if you want to be found. Your choice, post by post.']];
    let i = 0;
    const draw = () => { el.innerHTML = `<div class=hx-tour><div class=hx-tc>${S.map((s, k) => `<div class="hx-ts ${k === i ? 'on' : ''}"><div class=e>${k + 1}</div><h2>${s[1]}</h2><p>${s[2]}</p></div>`).join('')}</div>
      <div class=hx-dots>${S.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div>
      <div class=hx-row><button class=hx-b data-t=skip>Skip</button><span style="flex:1"></span>${i ? '<button class=hx-b data-t=back>Back</button>' : ''}<button class="hx-b on" data-t=next style="background:var(--ink);color:var(--bg)">${i === S.length - 1 ? 'Start browsing' : 'Next'}</button></div></div>`;
      el.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { const t = b.dataset.t; if (t === 'skip' || (t === 'next' && i === S.length - 1)) return done(); i += t === 'next' ? 1 : -1; draw(); });
      let x0 = null; const c = el.querySelector('.hx-tc'); c.ontouchstart = e => x0 = e.touches[0].clientX;
      c.ontouchend = e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (dx < -50 && i < S.length - 1) { i++; draw(); } else if (dx > 50 && i) { i--; draw(); } }; };
    draw();
  }

  // ---------- Privacy report + site permissions (one panel, desktop and phone) ----------
  // Per-site tally of what Hush blocked this week (kept only on this device, only hostnames and counts).
  function siteHit(host, n) { if (!host || !(n > 0)) return; try { const r = JSON.parse(localStorage.getItem('hush.sites') || '{}'); if (r.w !== weekKey()) { r.w = weekKey(); r.h = {}; } r.h = r.h || {};
      r.h[host] = (r.h[host] || 0) + n; const ks = Object.keys(r.h); if (ks.length > 140) ks.sort((a, b) => r.h[a] - r.h[b]).slice(0, ks.length - 110).forEach(k => delete r.h[k]);
      localStorage.setItem('hush.sites', JSON.stringify(r)); } catch (e) {} }
  function privacyReport(el, o = {}) {
    const wk = weekKey(); let c = {}, h = {};
    try { const r = JSON.parse(localStorage.getItem('hush.report') || '{}'); if (r.w === wk) c = r.c || {}; } catch (e) {}
    try { const r = JSON.parse(localStorage.getItem('hush.sites') || '{}'); if (r.w === wk) h = r.h || {}; } catch (e) {}
    const total = Object.values(h).reduce((a, b) => a + b, 0), top = Object.entries(h).sort((a, b) => b[1] - a[1]).slice(0, 8), max = top.length ? top[0][1] : 1;
    const f = n => n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(n);
    const stat = (n, l) => `<div class=pv-s><b>${f(n)}</b><span>${l}</span></div>`;
    el.innerHTML = `<style>
      .pv{display:grid;gap:14px}.pv h3{margin:6px 2px 0;font-size:14px;font-weight:650}.pv-g{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
      .pv-s{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px}.pv-s b{display:block;font-size:26px;letter-spacing:-.02em;font-weight:650}.pv-s span{font-size:12px;color:var(--mute)}
      .pv-hero{background:linear-gradient(135deg,color-mix(in srgb,var(--acc,#4da3ff) 18%,var(--card)),var(--card));border:1px solid var(--line);border-radius:20px;padding:18px}.pv-hero b{font-size:40px;letter-spacing:-.03em;font-weight:650;display:block;line-height:1}
      .pv-hero span{color:var(--mute);font-size:13px}.pv-bar{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 10px;align-items:center;font-size:13px}.pv-bar i{grid-column:1/-1;height:6px;border-radius:6px;background:color-mix(in srgb,var(--ink) 8%,transparent);overflow:hidden}
      .pv-bar i u{display:block;height:100%;border-radius:6px;background:var(--acc,#4da3ff)}.pv-bar em{font-style:normal;color:var(--mute)}.pv-bar span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .pv-p{display:flex;align-items:center;gap:10px;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:10px 12px;font-size:13px}.pv-p div{flex:1;min-width:0}.pv-p b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pv-p small{color:var(--mute)}
      .pv-p button{all:unset;cursor:pointer;padding:6px 10px;border-radius:10px;border:1px solid var(--line);font-size:12px;font-weight:600}.pv-note{color:var(--mute);font-size:12px;margin:0 2px}</style>
      <div class=pv>
        <div class=pv-hero><b>${f(total)}</b><span>ads, trackers and cookie banners blocked this week</span></div>
        <div class=pv-g>${stat(c.pop || 0, 'popup ads stopped')}${stat(c.tor || 0, 'pages through Tor')}${stat(c.meta || 0, 'photos cleaned of location data')}${stat(top.length, 'sites that tried to track you')}</div>
        <h3>Most blocked sites</h3>
        ${top.length ? `<div style="display:grid;gap:10px">${top.map(([k, n]) => `<div class=pv-bar><span>${esc(k)}</span><em>${f(n)}</em><i><u style="width:${Math.max(4, Math.round(n / max * 100))}%"></u></i></div>`).join('')}</div>` : '<p class=pv-note>Nothing blocked yet this week — browse a little and it fills in.</p>'}
        <div id=pv-perms></div>
        <p class=pv-note>Everything here stays on this device. Counts reset every week.</p></div>`;
    if (o.perms) o.perms().then(list => { const box = el.querySelector('#pv-perms'); if (!box) return; list = list || [];
      box.innerHTML = `<h3>Site permissions</h3>` + (list.length ? list.map(x => `<div class=pv-p><div><b>${esc(x.host)}</b><small>${Object.entries(x.kinds).map(([k, v]) => k + (v ? ' allowed' : ' blocked')).join(' · ')}</small></div><button data-h="${esc(x.host)}">Reset</button></div>`).join('') + (list.length > 1 ? `<button class=pv-all style="all:unset;cursor:pointer;color:var(--mute);font-size:12px;margin:6px 2px;text-decoration:underline">Reset all sites</button>` : '') : '<p class=pv-note>No site has been given a saved camera, microphone or location choice. Sites ask each time.</p>');
      box.querySelectorAll('[data-h]').forEach(b => b.onclick = async () => { await o.resetPerm(b.dataset.h); privacyReport(el, o); });
      box.querySelector('.pv-all')?.addEventListener('click', async () => { for (const x of list) await o.resetPerm(x.host); privacyReport(el, o); }); }).catch(() => {});
  }


  // ---------------- Downloads: a live drop-down (like other browsers) and a clear, detailed list ----------------
  // Kept for this session only. Android reports progress; Windows reports start/finish (the bar then just moves).
  const DLK = 'hush.dl';
  const dlSave = () => { try { localStorage.setItem(DLK, JSON.stringify(DL.items.filter(d => !d.priv && (d.state === 'done' || d.state === 'failed' || d.state === 'cancelled')).slice(0, 100).map(d => ({ key: d.key, name: d.name, host: d.host, path: d.path, mime: d.mime, total: d.total, bytes: d.bytes, state: d.state, t0: d.t0, t1: d.t1, id: d.id, error: d.error })))); } catch {} };
  const dlLoad = () => { try { const a = JSON.parse(localStorage.getItem(DLK) || '[]'); return Array.isArray(a) ? a.filter(d => d && d.name && d.state).map(d => Object.assign({ speed: 0, _b: 0, _t: 0 }, d)) : []; } catch { return []; } };
  const DL = { items: dlLoad(), filter: 'all', q: '', hover: false, hideT: 0, dismissed: false, box: null, o: null };
  const dlBytes = n => { n = +n || 0; if (n < 1024) return n + ' B'; const u = ['KB', 'MB', 'GB', 'TB']; let i = -1; do { n /= 1024; i++; } while (n >= 1024 && i < 3); return (n >= 100 ? n.toFixed(0) : n.toFixed(1)) + ' ' + u[i]; };
  const dlTime = s => { s = Math.max(0, Math.round(s)); return s < 60 ? s + ' s' : s < 3600 ? Math.round(s / 60) + ' min' : (s / 3600).toFixed(1) + ' h'; };
  const DLT = [[/^(pdf)$/, '#ef4444'], [/^(zip|rar|7z|tar|gz|xz|iso)$/, '#f59e0b'], [/^(png|jpe?g|gif|webp|avif|svg|heic|bmp)$/, '#22c55e'], [/^(mp4|mkv|mov|webm|avi|m4v)$/, '#a855f7'],
    [/^(mp3|m4a|flac|wav|ogg|opus|aac)$/, '#ec4899'], [/^(apk|exe|msi|dmg|deb|appx|msix)$/, '#3b82f6'], [/^(docx?|xlsx?|pptx?|txt|csv|rtf|odt|epub)$/, '#0ea5e9']];
  const dlExt = n => ((String(n || '').match(/\.([A-Za-z0-9]{1,5})$/) || [])[1] || 'file').toLowerCase();
  const dlColor = e => (DLT.find(([r]) => r.test(e)) || [0, '#71717a'])[1];
  const dlRisky = n => /^(exe|msi|bat|cmd|com|scr|ps1|vbs|js|jse|wsf|hta|lnk|reg|dll|jar|appx|msix|app|sh|command|pkg|dmg|apk)$/.test(dlExt(n));
  function dlEvent(p) {
    const key = p.id != null ? 'i' + p.id : p.url ? 'u' + p.url : 'n' + (p.name || '');
    let d = DL.items.find(x => x.key === key && x.state !== 'done' && x.state !== 'failed' && x.state !== 'cancelled') || (p.state !== 'started' ? null : null);
    if (!d && p.state !== 'started') d = DL.items.find(x => x.key === key);
    const now = Date.now();
    if (!d) { d = { key, t0: now, bytes: 0, total: 0, speed: 0, _b: 0, _t: now }; DL.items.unshift(d); DL.dismissed = false; }
    if (p.priv) d.priv = true;   // from a private or Tor tab: listed until Hush closes, never saved
    if (p.name) d.name = p.name; else if (!d.name) d.name = 'download';
    if (p.url) { d.url = p.url; d.host = host(p.url); }
    if (p.path) d.path = p.path; if (p.mime) d.mime = p.mime; if (p.id != null) d.id = String(p.id);
    if (p.total) d.total = +p.total; if (p.size) { d.total = +p.size; d.bytes = +p.size; }
    if (p.bytes != null) { const dt = (now - d._t) / 1000; if (dt > 0.25 && p.bytes >= d._b) { const inst = (p.bytes - d._b) / dt; d.speed = d.speed ? d.speed * 0.6 + inst * 0.4 : inst; d._b = p.bytes; d._t = now; } d.bytes = +p.bytes; }
    d.state = p.state === 'progress' || p.state === 'started' ? 'active' : p.state === 'paused' ? 'paused' : p.state; if (p.error) { const c = (String(p.error).match(/reason (\d+)/) || [])[1]; d.error = ({ 1006: 'not enough storage', 1007: 'no storage found', 1009: 'file already exists', 1008: 'could not resume', 1004: 'network error', 1002: 'server refused it', 1001: 'could not save the file', 1005: 'too many redirects' })[c] || String(p.error).slice(0, 120); }
    if (d.state === 'done' || d.state === 'failed' || d.state === 'cancelled') { d.t1 = now; d.speed = 0; dlSave(); }
    dlDrop(); if (DL.list) DL.list();
  }
  const dlKind = (n, m) => { const e = dlExt(n), k = { pdf: 'PDF document', zip: 'ZIP archive', rar: 'RAR archive', '7z': '7-Zip archive', apk: 'Android app', exe: 'Windows program', msi: 'Windows installer', mp4: 'MP4 video', mkv: 'MKV video', webm: 'WebM video', mov: 'QuickTime video', mp3: 'MP3 audio', m4a: 'M4A audio', wav: 'WAV audio', flac: 'FLAC audio', ogg: 'Ogg audio', jpg: 'JPEG image', jpeg: 'JPEG image', png: 'PNG image', gif: 'GIF image', webp: 'WebP image', svg: 'SVG image', txt: 'Text file', csv: 'CSV spreadsheet', xlsx: 'Excel spreadsheet', xls: 'Excel spreadsheet', docx: 'Word document', doc: 'Word document', pptx: 'PowerPoint', epub: 'E-book', torrent: 'Torrent', iso: 'Disc image', json: 'JSON file', html: 'Web page' }[e];
    return k || (m ? String(m).split(';')[0].split('/').pop().toUpperCase() + ' file' : e ? e.toUpperCase() + ' file' : 'File'); };
  const dlWhen = t => { const d = new Date(t), n = new Date(), tm = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === n.toDateString() ? 'Today ' + tm : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + tm; };
  const dlActive = () => DL.items.filter(d => d.state === 'active' || d.state === 'paused');
  const dlMeta = d => { const pct = d.total ? Math.min(100, Math.round(d.bytes / d.total * 100)) : null, act = d.state === 'active' || d.state === 'paused';
    return act ? [pct != null ? pct + '%' : 'Downloading…', d.total ? dlBytes(d.bytes) + ' of ' + dlBytes(d.total) : d.bytes ? dlBytes(d.bytes) : '', d.speed > 1024 ? dlBytes(d.speed) + '/s' : '', d.speed > 1024 && d.total ? dlTime((d.total - d.bytes) / d.speed) + ' left' : '', d.state === 'paused' ? 'Paused' : ''].filter(Boolean).join(' · ')
      : d.state === 'done' ? [dlKind(d.name, d.mime), d.total ? dlBytes(d.total) : ''].filter(Boolean).join(' · ')
      : d.state === 'cancelled' ? 'Cancelled' : 'Failed' + (d.error ? ' · ' + d.error : '');
  };
  const dlRow = (d, compact) => { const e = dlExt(d.name), pct = d.total ? Math.min(100, Math.round(d.bytes / d.total * 100)) : null, act = d.state === 'active' || d.state === 'paused';
    const meta = dlMeta(d);
    return `<div class="dl-r ${esc(d.state)}" data-k="${esc(d.key)}"><i class=dl-c style="--c:${dlColor(e)}">${esc(e.slice(0, 4))}</i><div class=dl-t><b title="${esc(d.name)}">${esc(d.name)}</b>
      ${act ? `<div class=dl-bar><span style="width:${pct == null ? 38 : pct}%" class="${pct == null ? 'ind' : ''}"></span></div>` : ''}<small>${esc(meta)}</small></div>
      <div class=dl-a>${act ? (A.dlCancel && d.id ? `<button data-a=cancel title="Cancel" aria-label="Cancel">✕</button>` : '') : d.state === 'done' ? `<button data-a=open title="${dlRisky(d.name) && !A.mobile ? 'Show in folder' : 'Open'}">${dlRisky(d.name) && !A.mobile ? 'Folder' : 'Open'}</button>${!compact && !A.mobile ? '<button data-a=show title="Show in folder">Folder</button>' : ''}` : ''}${!act && !compact ? '<button data-a=rm title="Remove from list" aria-label="Remove">✕</button>' : ''}</div></div>`; };
  function dlAct(k, a) { const d = DL.items.find(x => x.key === k); if (!d) return;
    if (a === 'rm') { DL.items.splice(DL.items.indexOf(d), 1); dlSave(); dlDrop(); if (DL.list) DL.list(); return; }
    if (a === 'cancel') return A.dlCancel && A.dlCancel(d);
    if (a === 'show' || (a === 'open' && dlRisky(d.name) && !A.mobile)) return A.dlShow && A.dlShow(d);
    if (a === 'open') return A.dlOpen && A.dlOpen(d); }
  const DLCSS = `.dl-r{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:14px}.dl-r+.dl-r{margin-top:2px}.dl-c{width:42px;height:42px;border-radius:12px;display:grid;place-items:center;flex:none;font:700 11px/1 system-ui;font-style:normal;letter-spacing:.3px;text-transform:uppercase;color:var(--c);background:color-mix(in srgb,var(--c) 16%,transparent);border:1px solid color-mix(in srgb,var(--c) 30%,transparent)}
    .dl-t{flex:1;min-width:0;display:grid;gap:3px}.dl-t b{font:600 14px system-ui;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dl-t small{font:12px system-ui;color:var(--mute);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .dl-bar{height:5px;border-radius:99px;background:color-mix(in srgb,var(--ink) 12%,transparent);overflow:hidden}.dl-bar span{display:block;height:100%;border-radius:99px;background:var(--acc,var(--ink));transition:width .5s ease}.dl-bar span.ind{width:38%!important;animation:dlind 1.2s ease-in-out infinite alternate}@keyframes dlind{from{margin-left:0}to{margin-left:62%}}
    .dl-a{display:flex;gap:6px;flex:none}.dl-a button{all:unset;cursor:pointer;padding:6px 12px;border-radius:99px;font:600 12.5px system-ui;color:var(--ink);background:color-mix(in srgb,var(--ink) 10%,transparent)}.dl-a button:hover{background:color-mix(in srgb,var(--ink) 18%,transparent)}.dl-a button:active{transform:scale(.96)}
    .dl-r.failed .dl-t small,.dl-r.cancelled .dl-t small{color:#ef4444}.dl-r.failed .dl-c,.dl-r.cancelled .dl-c{filter:grayscale(1);opacity:.6}
    .dl-h{display:flex;align-items:center;gap:8px;padding:2px 4px 10px}.dl-h b{font:700 17px system-ui}.dl-h small{color:var(--mute);font:13px system-ui;flex:1}.dl-seg{display:flex;gap:6px;margin:0 0 10px}.dl-seg button{all:unset;cursor:pointer;padding:6px 14px;border-radius:99px;font:600 12.5px system-ui;color:var(--mute);border:1px solid var(--line)}.dl-seg button.on{background:var(--ink);color:var(--bg);border-color:var(--ink)}
    .dl-empty{text-align:center;color:var(--mute);padding:40px 16px;font:14px/1.5 system-ui}.dl-empty svg{width:42px;height:42px;stroke:currentColor;fill:none;stroke-width:1.5;opacity:.5;margin-bottom:8px}
    #dldrop{box-sizing:border-box;position:fixed;z-index:70;width:min(380px,calc(100vw - 20px));padding:8px;border-radius:20px;background:color-mix(in srgb,var(--card) 92%,transparent);backdrop-filter:blur(20px) saturate(1.4);-webkit-backdrop-filter:blur(20px) saturate(1.4);border:1px solid var(--line);box-shadow:0 18px 50px #0007;transform:translateY(-16px) scale(.97);opacity:0;pointer-events:none;transition:transform .3s cubic-bezier(.2,.9,.25,1),opacity .2s}
    #dldrop.on{transform:none;opacity:1;pointer-events:auto}#dldrop .dl-h{padding:6px 8px 6px}#dldrop .dl-h b{font-size:14px}#dldrop .dl-h button{all:unset;cursor:pointer;color:var(--mute);font:600 12.5px system-ui;padding:4px 8px;border-radius:99px}#dldrop .dl-h button:hover{background:color-mix(in srgb,var(--ink) 10%,transparent)}`;
  function dlList(el, o) { // full list, filter chips, remove / clear
    if (!document.getElementById('dl-css')) { const st = document.createElement('style'); st.id = 'dl-css'; st.textContent = DLCSS; document.head.append(st); }
    const draw = () => { const qq = (DL.q || '').toLowerCase(), items = DL.items.filter(d => (DL.filter === 'all' || (DL.filter === 'active' ? (d.state === 'active' || d.state === 'paused') : d.state === 'done')) && (!qq || ((d.name || '') + ' ' + (d.host || '')).toLowerCase().includes(qq))), act = dlActive().length, done = DL.items.filter(d => d.state === 'done').length;
      el.innerHTML = `<div class=dl-h><div style="flex:1">${o && o.title === false ? '' : '<b>Downloads</b><br>'}<small>${act ? act + ' in progress' : ''}</small></div>${DL.items.some(d => d.state !== 'active' && d.state !== 'paused') ? '<button data-clear style="all:unset;cursor:pointer;font:600 12.5px system-ui;color:var(--mute);padding:6px 10px;border-radius:99px">Clear</button>' : ''}</div>
        ${DL.items.length > 5 ? `<input data-dq type=search placeholder="Search downloads" value="${esc(DL.q || '')}" style="width:100%;box-sizing:border-box;padding:9px 13px;border-radius:99px;border:1px solid var(--line);background:var(--card);color:inherit;font:14px system-ui;margin:0 0 10px;outline:none">` : ''}
        <div class=dl-seg>${[['all', 'All'], ['active', 'Active'], ['done', 'Finished']].map(([k, l]) => `<button data-f=${k} class="${DL.filter === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        ${items.length ? items.map(d => dlRow(d, false)).join('') : `<div class=dl-empty><svg viewBox="0 0 24 24"><path d="M12 4v10m0 0l-4-4m4 4l4-4M5 19h14" stroke-linecap="round" stroke-linejoin="round"/></svg><br>${DL.filter === 'all' ? 'Nothing downloaded yet.<br>Files go to your Downloads folder.' : 'Nothing here.'}</div>`}
        ${o && o.footer ? `<div style="text-align:center;margin-top:10px"><button data-foot style="all:unset;cursor:pointer;color:var(--mute);font:600 13px system-ui;padding:8px 14px">${esc(o.footer)}</button></div>` : ''}`;
      el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { DL.filter = b.dataset.f; draw(); });
      const dq = el.querySelector('[data-dq]'); if (dq) dq.oninput = () => { DL.q = dq.value; const p = dq.selectionStart; draw(); const n = el.querySelector('[data-dq]'); if (n) { n.focus(); n.setSelectionRange(p, p); } };
      el.querySelector('[data-clear]')?.addEventListener('click', () => { DL.items.splice(0, DL.items.length, ...DL.items.filter(d => d.state === 'active' || d.state === 'paused')); dlSave(); draw(); dlDrop(); });
      el.querySelector('[data-foot]')?.addEventListener('click', () => o.onFooter && o.onFooter());
      el.querySelectorAll('.dl-r').forEach(r => r.querySelectorAll('[data-a]').forEach(b => b.onclick = e => { e.stopPropagation(); dlAct(r.dataset.k, b.dataset.a); }));
      el.querySelectorAll('.dl-r.done').forEach(r => r.onclick = () => dlAct(r.dataset.k, 'open')); };
    DL.list = () => { if (!el.isConnected) { DL.list = null; return; } draw(); }; draw(); }
  function dlDrop() { // the drop-down: appears on a new download, stays while something downloads, folds away after
    if (!DL.o) return; const o = DL.o;
    if (!document.getElementById('dl-css')) { const st = document.createElement('style'); st.id = 'dl-css'; st.textContent = DLCSS; document.head.append(st); }
    let b = DL.box; if (!b) { b = DL.box = document.createElement('div'); b.id = 'dldrop'; b.setAttribute('role', 'status'); document.body.append(b);
      b.addEventListener('pointerenter', () => { DL.hover = true; clearTimeout(DL.hideT); }); b.addEventListener('pointerleave', () => { DL.hover = false; dlDrop(); }); }
    const act = dlActive(), recent = DL.items.filter(d => Date.now() - (d.t1 || d.t0) < 9000 || d.state === 'active' || d.state === 'paused').sort((a, b) => (dlActive().includes(b) ? 1 : 0) - (dlActive().includes(a) ? 1 : 0)).slice(0, 3);
    const show = recent.length && !DL.dismissed && !(o.suppress && o.suppress());
    if (!show) { b.classList.remove('on'); o.over && o.over(null); return; }
    // A web page is in front: show it over the page instead (this box would be hidden behind it).
    if (o.over) { const d = recent[0], on = dlActive().includes(d), more = act.length > 1 ? ' · ' + act.length + ' files' : '';
      if (o.over({ title: d.name, text: (on ? '' : d.state === 'done' ? 'Downloaded · ' : '') + dlMeta(d) + more, progress: on ? (d.total ? Math.round(d.bytes / d.total * 100) : -1) : undefined,
        action: d.state === 'done' ? (dlRisky(d.name) && !A.mobile ? 'Show' : 'Open') : 'See all', onAction: () => d.state === 'done' ? dlAct(d.key, 'open') : o.onAll && o.onAll(), onTap: () => o.onAll && o.onAll(),
        onClose: () => { DL.dismissed = true; }, ms: on ? 0 : 6000 })) { b.classList.remove('on'); return; } }
    const pos = o.pos || {}; b.style.top = pos.top || '12px'; if (pos.right != null) { b.style.right = pos.right; b.style.left = 'auto'; } else { b.style.left = '50%'; b.style.marginLeft = 'calc(min(380px,calc(100vw - 20px)) / -2)'; }
    b.innerHTML = `<div class=dl-h><b>${act.length ? 'Downloading' + (act.length > 1 ? ' ' + act.length + ' files' : '') : 'Download complete'}</b><span style="flex:1"></span><button data-all>See all</button><button data-x aria-label="Dismiss">✕</button></div>${recent.map(d => dlRow(d, true)).join('')}`;
    b.classList.add('on');
    b.querySelector('[data-all]').onclick = () => { b.classList.remove('on'); o.onAll && o.onAll(); };
    b.querySelector('[data-x]').onclick = () => { DL.dismissed = !!act.length; b.classList.remove('on'); };
    b.querySelectorAll('.dl-r').forEach(r => { r.querySelectorAll('[data-a]').forEach(x => x.onclick = e => { e.stopPropagation(); dlAct(r.dataset.k, x.dataset.a); }); r.onclick = () => dlAct(r.dataset.k, 'open'); });
    clearTimeout(DL.hideT); if (!act.length && !DL.hover) DL.hideT = setTimeout(() => b.classList.remove('on'), 5500);
  }

  // ---------------- Site icons (favicons) ----------------
  // Icons are captured from the pages you actually visit (nothing is fetched on the side) and kept on this device.
  const FAVK = 'hush.fav';
  const favAll = () => { try { return JSON.parse(localStorage.getItem(FAVK) || '{}'); } catch { return {}; } };
  function favSet(h, data) {
    h = String(h || '').replace(/^www\./, '').toLowerCase(); if (!h || !/^data:image\/png;base64,[A-Za-z0-9+\/=]{20,16000}$/.test(data || '')) return;
    const m = favAll(); m[h] = [data, Date.now()];
    const ks = Object.keys(m); if (ks.length > 250) ks.sort((a, b) => m[a][1] - m[b][1]).slice(0, ks.length - 250).forEach(k => delete m[k]);
    try { localStorage.setItem(FAVK, JSON.stringify(m)); } catch {}
  }
  const fav = u => { const h = host(u); if (!h) return ''; const m = favAll(); if (m[h]) return m[h][0];
    for (const k in m) if (k.endsWith('.' + h) || h.endsWith('.' + k)) return m[k][0];   // m.youtube.com <-> youtube.com
    favWant(h); return ''; };
  // Missing icons are fetched one at a time through Tor (see site_icon in msgnet.rs), then every shortcut using it updates.
  const FQ = { q: [], tried: new Set(), busy: false };
  function favWant(h) { if (!A.inv || A.noIconFetch || FQ.tried.has(h) || /^(\d+\.){3}\d+$/.test(h) || !h.includes('.')) return; FQ.tried.add(h); FQ.q.push(h); setTimeout(favPump, 1500); }
  async function favPump() { if (FQ.busy || !FQ.q.length) return; FQ.busy = true; const h = FQ.q.shift();
    try { const buf = await A.inv('site_icon', { host: h }); const bytes = new Uint8Array(buf); const head = String.fromCharCode(...bytes.slice(0, 5));
      const type = head.startsWith('<') ? 'image/svg+xml' : bytes[0] === 0x89 ? 'image/png' : bytes[0] === 0xFF ? 'image/jpeg' : head.startsWith('GIF') ? 'image/gif' : (bytes[0] === 0 && bytes[2] === 1) ? 'image/x-icon' : 'image/png';
      const url = URL.createObjectURL(new Blob([bytes], { type })); const im = new Image();
      await new Promise((ok, no) => { im.onload = ok; im.onerror = no; im.src = url; });
      const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = Math.min(64 / (im.naturalWidth || 64), 64 / (im.naturalHeight || 64)); const w = (im.naturalWidth || 64) * r, hh = (im.naturalHeight || 64) * r;
      g.drawImage(im, (64 - w) / 2, (64 - hh) / 2, w, hh); URL.revokeObjectURL(url); favSet(h, c.toDataURL('image/png'));
      document.querySelectorAll('.hx-tile[data-u]').forEach(t => { if (host(t.dataset.u) === h) { const i = t.querySelector('i'); if (i) i.style.cssText = favStyle(t.dataset.u); } });
    } catch (e) { /* no icon, or Tor not ready: the colored tile stays */ }
    FQ.busy = false; if (FQ.q.length) setTimeout(favPump, 800); }
  const tileBg = h => { let n = 0; for (const c of h || '?') n = (n * 31 + c.charCodeAt(0)) >>> 0; const a = n % 360; return `linear-gradient(135deg,hsl(${a} 55% 38%),hsl(${(a + 40) % 360} 60% 24%))`; };
  // style for a round/rounded icon box: the site's own icon on a soft tile, or its colored letter tile
  const favStyle = u => { const ic = fav(u); return ic ? `background:#fff center/62% no-repeat url('${ic}');color:transparent;border-color:transparent` : `background:${tileBg(host(u))};color:#fff;border-color:transparent`; };

  // ---------------- Device sync (PC <-> phone) ----------------
  // Rides on Murmur: encrypted messages from your Hush ID to itself, through Tor. Link the two devices once
  // (Murmur -> Your Hush ID -> Link another device) and they share bookmarks, the reading list, and "send this page".
  const SY = { on: false, snap: null, timer: 0 };
  const syKey = () => { try { return JSON.parse(localStorage.getItem('hush.sync.snap') || 'null'); } catch { return null; } };
  const sySave = m => { try { localStorage.setItem('hush.sync.snap', JSON.stringify(m)); } catch {} };
  const syMap = () => { const m = {}; for (const b of (A.state().bookmarks || [])) if (/^https?:/.test(b.url)) m[b.url] = [b.title || '', b.folder || '']; return m; };
  const syWho = () => A.mobile ? 'phone' : 'computer';
  function syncSendTab(url, title) {
    if (!SY.M || !SY.M.hasId()) { A.toast('Set up Murmur and link your other device first'); return false; }
    if (!/^https?:\/\//.test(url || '')) { A.toast('Only web pages can be sent'); return false; }
    SY.M.syncSend({ t: 'tab', u: url, n: String(title || '').slice(0, 120), d: syWho(), at: Date.now() });
    A.toast('Sent to your other device'); return true;
  }
  function syncInbox() { try { return JSON.parse(localStorage.getItem('hush.sync.in') || '[]'); } catch { return []; } }
  async function syncOnMsg(j, at) {
    if (!j || typeof j !== 'object') return;
    if (j.t === 'tab') {
      if (!/^https?:\/\/\S{3,2000}$/.test(j.u || '')) return;
      const seen = syncInbox(); if (seen.some(x => x.u === j.u && Math.abs(x.at - j.at) < 2000)) return;
      seen.unshift({ u: j.u, n: String(j.n || '').slice(0, 120), d: String(j.d || '').slice(0, 12), at: +j.at || Date.now() }); try { localStorage.setItem('hush.sync.in', JSON.stringify(seen.slice(0, 30))); } catch {}
      if (Date.now() - (+j.at || 0) < 6 * 3600e3) A.toast('From your ' + (j.d === 'phone' ? 'phone' : 'computer') + ': ' + (j.n || new URL(j.u).hostname).slice(0, 60), ['Open', () => A.open(j.u)]);
      return;
    }
    if (j.t === 'kv') return kvApply(j);
    if (j.t === 'tabs') return tabsOnMsg(j);
    if (j.t === 'bm' && Array.isArray(j.add || [])) {
      const have = syMap(), snap = syKey() || {}; let changed = false;
      for (const b of (j.add || []).slice(0, 400)) {
        if (!b || !/^https?:\/\/\S{3,2000}$/.test(b.u || '') || have[b.u]) continue;
        try { await A.inv('bookmark_add', { title: String(b.n || '').slice(0, 200), url: b.u, folder: b.f === 'reading' ? 'reading' : null }); snap[b.u] = [String(b.n || '').slice(0, 200), b.f || '']; changed = true; } catch {}
      }
      for (const u of (j.del || []).slice(0, 400)) { if (have[u]) { try { await A.inv('bookmark_remove', { url: u }); delete snap[u]; changed = true; } catch {} } }
      sySave(snap); if (changed) { try { await A.reload(); } catch {} }
    }
  }

  // ----- Everything else that should follow you: settings, themes, notes, watches, picks, and the tabs open on your other devices -----
  // Newest edit wins, per item. Nothing is overwritten the first time two devices meet: each side only sends what it changes afterwards.
  const KV_LS = ['hush.wall', 'hush.watch', 'hush.notes', 'hush.tabnotes', 'hush.scores.pins', 'hush.gd.picks', 'hush.gd.rec', 'hush.pdf.dark', 'hush.ai.name'];
  const KV_UI = ['color', 'look', 'theme', 'search', 'force_dark', 'fp', 'clean_links', 'video_bar', 'gestures', 'wheel', 'archive', 'sp_clock', 'sp_notes', 'bangs', 'workspaces', 'ws_colors', 'sessions', 'scenes'];
  const kvMeta = () => { try { return JSON.parse(localStorage.getItem('hush.sync.kv') || '{}'); } catch { return {}; } };
  const kvSave = m => { try { localStorage.setItem('hush.sync.kv', JSON.stringify(m)); } catch {} };
  const hash = str => { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return String(h); };
  const kvGet = k => k === 'ui.search' ? (A.state().settings || {}).search : k.startsWith('ui.') ? ((A.state().settings || {}).ui || {})[k.slice(3)] ?? undefined : localStorage.getItem(k);
  function kvTick() {
    const meta = kvMeta(); let dirty = false;
    for (const k of [...KV_LS, ...KV_UI.map(x => 'ui.' + x)]) {
      let v = null; try { v = kvGet(k); } catch {} if (v == null) continue; v = String(v); if (v.length > 40000) continue;
      const h = hash(v);
      if (!meta[k]) { meta[k] = [h, 0]; dirty = true; continue; }       // first time seen: remember, don't send
      if (meta[k][0] !== h) { meta[k] = [h, Date.now()]; dirty = true; SY.M.syncSend({ t: 'kv', k, v, at: meta[k][1] }); }
    }
    if (dirty) kvSave(meta);
  }
  async function kvApply(j) {
    const k = String(j.k || ''), v = j.v, at = +j.at || 0;
    if (!(KV_LS.includes(k) || (k.startsWith('ui.') && KV_UI.includes(k.slice(3)))) || typeof v !== 'string' || v.length > 40000 || at > Date.now() + 300000) return;
    const meta = kvMeta(), cur = meta[k] || [null, 0]; if (at <= cur[1] || cur[0] === hash(v)) return;
    try { if (k.startsWith('ui.')) { await A.inv('set_setting', { key: k === 'ui.search' ? 'search' : k, value: v }); await A.reload(); } else localStorage.setItem(k, v); } catch { return; }
    meta[k] = [hash(v), at]; kvSave(meta);
  }
  // Tabs open on your other devices (kept so you can pick up where you left off)
  const TB = { src: null, last: '' };
  const tabsAll = () => { try { return JSON.parse(localStorage.getItem('hush.sync.tabs') || '{}'); } catch { return {}; } };
  function tabsTick() {
    if (!TB.src) return; let l = []; try { l = TB.src().filter(x => /^https?:\/\/\S{3,1500}$/.test(x.u)).slice(0, 40).map(x => ({ u: x.u, n: String(x.n || '').slice(0, 80) })); } catch { return; }
    const sig = hash(JSON.stringify(l)); if (sig === TB.last) return; TB.last = sig; SY.M.syncSend({ t: 'tabs', d: syWho(), l, at: Date.now() });
  }
  function tabsOnMsg(j) {
    const d = j.d === 'phone' ? 'phone' : 'computer'; if (d === syWho() || !Array.isArray(j.l)) return;
    const all = tabsAll(); if (all[d] && all[d].at >= (+j.at || 0)) return;
    all[d] = { at: +j.at || Date.now(), l: j.l.filter(x => x && /^https?:\/\/\S{3,1500}$/.test(x.u)).slice(0, 40).map(x => ({ u: x.u, n: String(x.n || '').slice(0, 80) })) };
    try { localStorage.setItem('hush.sync.tabs', JSON.stringify(all)); } catch {}
  }
  function otherDevices() { const o = tabsAll(), d = syWho() === 'phone' ? 'computer' : 'phone'; return o[d] ? { name: d, at: o[d].at, tabs: o[d].l } : null; }
  function syncTabsSource(f) { TB.src = f; }

  function syncTick() {
    if (!SY.M || !SY.M.hasId()) return;
    try { kvTick(); tabsTick(); } catch {}
    const now = syMap(), old = syKey();
    if (!old) { sySave(now); const all = Object.entries(now).slice(0, 300).map(([u, [n, f]]) => ({ u, n, f })); if (all.length) SY.M.syncSend({ t: 'bm', add: all }); return; }   // first run: offer everything once, merged by URL
    const add = [], del = [];
    for (const u in now) if (!old[u]) add.push({ u, n: now[u][0], f: now[u][1] });
    for (const u in old) if (!now[u]) del.push(u);
    if (add.length || del.length) { sySave(now); SY.M.syncSend({ t: 'bm', add: add.slice(0, 100), del: del.slice(0, 100) }); }
  }
  function syncInit(M) {
    if (SY.on || !M || !M.onSync) return; SY.on = true; SY.M = M;
    M.onSync((j, at) => syncOnMsg(j, at));
    setTimeout(syncTick, 4000); SY.timer = setInterval(syncTick, 6000);
  }
  // ---------------- Privacy policy. Everything Hush can ever contact is listed here; tests/privacy.test.js fails if the code names a host that isn't.
  const NET = [
    ['Sites you visit', 'Directly, or through Tor in Tor tabs and Tor mode. They see your internet address unless Tor is on.'],
    ['Your search engine', 'Only what you search for. Nothing is sent while you type.'],
    ['Murmur and Echo', 'Relays (relay.damus.io, nos.lol, relay.primal.net, offchain.pub) and file hosts (blossom.band, blossom.primal.net, nostr.download), always through Tor. They hold sealed messages they can’t read, but they can see which Hush ID a message is for.'],
    ['Public posts in Echo', 'Bluesky (public.api.bsky.app) and public Mastodon servers (mastodon.social, mastodon.online, mstdn.social, mastodon.world, fosstodon.org, flipboard.social, newsie.social, mas.to, hachyderm.io, infosec.exchange, techhub.social, journa.host, press.coop), through Tor. A clock check also uses mastodon.social.'],
    ['Calls', 'Straight between the two devices, not through Tor. “Public helper server” also uses Google’s (stun.l.google.com).'],
    ['Site icons', 'Fetched from each site through Tor.'],
    ['GitHub', 'Once a day for the list of dangerous sites (not while Tor is on), and when you check for updates or download one. raw.githubusercontent.com, api.github.com, github.com.'],
    ['Ad-block lists', 'When you press Update: easylist.to, secure.fanboy.co.nz, ublockorigin.github.io.'],
    ['Scores and sports news', 'Only if you open Game Day or turn scores on: ESPN (site.api.espn.com) and hyperfeast.com, directly.'],
    ['AI assistant', 'On this device: the model is downloaded once, directly, from huggingface.co and cdn.jsdelivr.net, then nothing is sent. With Groq (api.groq.com): Groq sees what you ask.'],
    ['Password breach check', 'When you press it: five characters of a password’s fingerprint go to api.pwnedpasswords.com, directly. Never the password.'],
    ['Page watch and feeds', 'The pages and feeds you chose, in the background.']];
  const privacyHTML = () => `<p style="margin:0 0 10px">Hush has no servers, no accounts, no analytics and no crash reports of its own. Bookmarks, settings and (if you turn it on) history stay on this ${A.mobile ? 'phone' : 'computer'}, encrypted. Murmur also keeps an encrypted copy of your contacts and recent messages on its relays, so your 24 words can bring them back; you can turn that off under Back up your Hush ID.</p>
    <details><summary style="cursor:pointer;font-weight:650">Everything Hush connects to</summary><div style="display:grid;gap:9px;margin-top:10px">${NET.concat(A.mobile ? [] : [['Extensions', 'Google’s store (clients2.google.com), when you add or update one.']]).map(([a, b]) => `<div><b>${a}</b><br>${b}</div>`).join('')}</div></details>
    <details style="margin-top:8px"><summary style="cursor:pointer;font-weight:650">What ${A.mobile ? 'Android' : 'Windows'} itself may send</summary><div style="margin-top:10px">${A.mobile
      ? 'Pages are shown by Android’s own web engine, made by Google. Hush opts out of its usage statistics. Outside Tor mode, Google’s Safe Browsing stays on: if an address looks suspicious, a short piece of its fingerprint may be sent to Google.'
      : 'Pages are shown by Microsoft’s WebView2. Hush turns off its crash reports, its phishing service and its password saving. Microsoft still collects what it calls required diagnostic data, and more if “Optional diagnostic data” is on in Windows Settings › Privacy & security. No app can switch that off.'}</div></details>
    <p style="margin:10px 0 0">Hush makes you much harder to track, but not invisible. For the strongest anonymity use Tor Browser.</p>`;
  if (!A.alert) A.alert = (t, x) => A.toast(t + ': ' + x);
  if (window.HUSH_SCORES) setTimeout(() => { try { HUSH_SCORES.watch(A); } catch (e) {} }, 6000);

  // ---------------- The grouped menu (phone: Menu · PC: ⋯). One look, one icon set, everything Hush can do in one place. ----------------
  const MI = { back: 'M15 5l-7 7 7 7', fwd: 'M9 5l7 7-7 7', find: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4', reader: 'M4 5h7v14H4zM13 5h7v14h-7z', qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2M20 14v6h-6', later: 'M7 4h10v16l-5-4-5 4z', pdf: 'M7 3h7l5 5v13H7zM14 3v5h5', pip: 'M3 5h18v14H3zM12 12h7v5h-7z',
    listen: 'M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11', boost: 'M4 8h10M18 8h2M4 16h2M10 16h10M16 6v4M8 14v4', shot: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z', page: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h4', star: 'M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.85L12 16.9l-5.25 2.75 1-5.85L3.5 9.7l5.9-.9z',
    msg: 'M4 5h16v11H9l-5 4z', echo: 'M5 12a7 7 0 0 1 14 0M8.5 12a3.5 3.5 0 0 1 7 0M12 12v7', ai: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z', split: 'M3 5h18v14H3zM12 5v14', dock: 'M3 5h18v14H3zM15 5v14', hand: 'M6 4h12v16H6zM9 16l3 3 3-3M12 11v8', tor: 'M12 3c-4 5-6 7-6 11a6 6 0 0 0 12 0c0-4-2-6-6-11zM12 9v11', priv: 'M3 12h18M6 12l2-6h8l2 6M7.5 14a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM16.5 14a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
    shield: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z', check: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4', focus: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', vault: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', brain: 'M9 4a3 3 0 0 0-3 3 3 3 0 0 0-1 5.5A3.5 3.5 0 0 0 9 19V4zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 1 5.5A3.5 3.5 0 0 1 15 19V4z',
    hist: 'M12 4a8 8 0 1 1-7.4 5M4 4v5h5M12 8v4l3 2', dl: 'M12 4v10M8 10l4 4 4-4M5 19h14', arch: 'M4 5h16v4H4zM6 9v10h12V9M10 13h4', dev: 'M3 5h12v9H3zM17 9h4v10h-4zM6 18h6', game: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM4.5 9.5c5 1 10 1 15 0M4.5 14.5c5-1 10-1 15 0M12 4v16', watch: 'M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z', ws: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    cmd: 'M5 7l5 5-5 5M12 17h7', guide: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM9.7 9.5a2.4 2.4 0 1 1 3.4 2.2c-.8.4-1.1.9-1.1 1.8M12 16.5v.1', report: 'M12 4l9 16H3zM12 10v4M12 17v.1', set: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', about: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 11v5M12 8v.1', keys: 'M3 7h18v10H3zM7 11h.1M11 11h.1M15 11h.1M8 14h8', ext: 'M9 4h4v3h4v4h3v4h-3v4H5v-4H3v-4h2V7h4z', block: 'M6 6l12 12M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', imp: 'M12 4v10M8 10l4 4 4-4M4 15v5h16v-5', id: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7' };
  /** groups: [title, [[icon, label, note, run, {id, dis, on, n}], …]]. Empty groups are skipped. */
  function menu(el, groups) {
    el.innerHTML = groups.filter(g => g && g[1].some(Boolean)).map(([t, l], gi) => `${t ? `<h3>${esc(t)}</h3>` : ''}<div class=mg>${l.map((x, i) => !x ? '' : `<button data-m="${gi}.${i}" ${x[4] && x[4].id ? `id="${x[4].id}"` : ''} class="${x[4] && x[4].on ? 'on' : ''}" ${x[4] && x[4].on != null ? `aria-pressed="${!!x[4].on}"` : ''} ${x[4] && x[4].dis ? 'disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${MI[x[0]] || MI.page}"/></svg><span>${esc(x[1])}${x[2] ? `<small>${esc(x[2])}</small>` : ''}</span>${x[4] && x[4].n ? `<em>${x[4].n > 99 ? '99+' : x[4].n}</em>` : ''}</button>`).join('')}</div>`).join('');
    const G = groups.filter(g => g && g[1].some(Boolean));
    el.querySelectorAll('[data-m]').forEach(b => { const [g, i] = b.dataset.m.split('.'); b.onclick = () => G[g][1][i][3](); });
  }
  // Screen readers: a bare switch or field takes its name from the row it sits in. On the phone the whole row is tappable.
  function a11y(root) {
    const nameOf = e => { const r = e.closest('.item,.row,.hx-item'), d = r && [...r.children].find(c => !c.contains(e)); return d ? (d.firstChild && d.firstChild.nodeType === 3 ? d.firstChild.textContent : (d.querySelector('b') || d).textContent).trim().slice(0, 80) : ''; };
    root.querySelectorAll('.sw').forEach(b => { b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(b.classList.contains('on'))); if (!b.getAttribute('aria-label')) { const n = nameOf(b); if (n) b.setAttribute('aria-label', n); }
      const r = b.closest('.item'); if (A.mobile && r && !r.dataset.tap) { r.dataset.tap = 1; r.addEventListener('click', e => { if (!e.target.closest('button,a,input,select,textarea,label')) b.click(); }); } });
    root.querySelectorAll('select,textarea,input:not([type=hidden])').forEach(e => { if (e.getAttribute('aria-label') || e.placeholder || e.title || e.closest('label')) return; const n = nameOf(e); if (n) e.setAttribute('aria-label', n); });
  }
  return { menu, a11y, dl: { items: DL.items, event: dlEvent, list: dlList, drop: o => { DL.o = o; }, active: () => dlActive().length, get all() { return DL.items; } }, fav, favSet, favStyle, syncInit, privacyHTML, syncSendTab, syncInbox, otherDevices, syncTabsSource, siteHit, privacyReport, ai, aiName, aiRename, assistant, reportForm, devId: () => DEV_ID, errLog: () => errLog.slice(), settingsSearch, tour, TOR_INFO, mediaPrompt, LEAVE, SEC, bump, report, tabNote, home, boost, archiveSweep, archivePanel, markup, host, esc, gesture, gesturePanel, ACTIONS, applyLook, lookPicker, LOOKS,
    destructSweep, destructLabel, DESTRUCT, watchAdd, watchSweep, watchPanel, watchCount, syncLink, LS };
};
