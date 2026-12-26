//! Desktop shell: window + full-size "chrome" webview + one child webview per tab.
//! Commands are `async` on purpose: creating webviews from sync commands can deadlock on Windows.
use crate::{resolve_app, AppState};
use std::sync::atomic::Ordering;
/// One set of WebView2 browser flags for every view that shares the main profile (WebView2 requires them to match).
/// Tauri's defaults + videos may start playing without a click (autoplay).
// UserAgentClientHint off: WebView2 otherwise tells every site it's an embedded "Microsoft Edge WebView2", which makes
// Google sign-in refuse ("This browser or app may not be secure"); it also cuts a fingerprinting source.
#[cfg(not(feature = "device-tests"))]
const WV2_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,UserAgentClientHint --enable-features=OverlayScrollbar --autoplay-policy=no-user-gesture-required";
/// Only for .github/workflows/device-tests.yml: lets the test connect to the pages. Never part of a build that ships.
#[cfg(feature = "device-tests")]
const WV2_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,UserAgentClientHint --enable-features=OverlayScrollbar --autoplay-policy=no-user-gesture-required --remote-debugging-port=0";
/// Browser arguments for everything except Tor tabs. Sites that must always use Tor get no address here at all: the engine looks names up by itself while it
/// reads a page, before Hush is asked. The engine takes this only when it starts, so a change to the list counts fully from the next start (until then, and
/// always, `intercept_win` stops the requests themselves).
fn args() -> &'static str {
    static A: std::sync::LazyLock<String> = std::sync::LazyLock::new(|| args_for(&crate::PAGE_PREFS.read().tor_sites));
    &A
}
fn args_for(sites: &[String]) -> String {
    let ok = |s: &&String| (4..254).contains(&s.len()) && s.contains('.') && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-');
    let rules: Vec<String> = sites.iter().filter(ok).take(200).map(|s| format!("MAP {s} ~NOTFOUND , MAP *.{s} ~NOTFOUND")).collect();
    if rules.is_empty() { WV2_ARGS.into() } else { format!("{WV2_ARGS} --host-resolver-rules=\"{}\"", rules.join(" , ")) }
}
/// Sites the running engine can't open directly: taken off the list since it started, or still on it.
#[tauri::command]
pub fn tor_only_now() -> Vec<String> { static A: std::sync::LazyLock<Vec<String>> = std::sync::LazyLock::new(|| crate::PAGE_PREFS.read().tor_sites.clone()); A.clone() }
/// Browser arguments for Tor tabs. The proxy MUST be in here: on Windows, wry ignores `proxy_url` as soon as any arguments are given
/// (up to build 151 Tor tabs connected directly because of that). The resolver rule is the safety net: without the proxy no name resolves, so nothing loads.
fn tor_args(port: u16) -> String {
    format!("{WV2_ARGS} --proxy-server=socks5://127.0.0.1:{port} --proxy-bypass-list=<-loopback> --host-resolver-rules=\"MAP * ~NOTFOUND , EXCLUDE 127.0.0.1\" \
--force-webrtc-ip-handling-policy=disable_non_proxied_udp --webrtc-ip-handling-policy=disable_non_proxied_udp --lang=en-US --accept-lang=en-US,en")
}
#[cfg(test)]
mod tor_tests { #[test] fn always_tor_sites_have_no_address() { let a = super::args_for(&["example.net".into(), "bad\" --x".into(), "nodot".into()]);
        assert!(a.ends_with("--host-resolver-rules=\"MAP example.net ~NOTFOUND , MAP *.example.net ~NOTFOUND\""), "{a}"); assert_eq!(super::args_for(&[]), super::WV2_ARGS); }
    #[test] fn tor_tabs_carry_the_proxy_themselves() { let a = super::tor_args(4321); assert!(a.contains(" --proxy-server=socks5://127.0.0.1:4321 ") && a.contains("MAP * ~NOTFOUND")); } }
use std::path::{Path, PathBuf};
use tauri::{webview::{DownloadEvent, PageLoadEvent, WebviewBuilder}, window::WindowBuilder, AppHandle, Emitter, LogicalPosition,
            LogicalSize, Manager, WebviewUrl, Window};

// Layout: the chrome UI (ui/index.html) decides where its bars go and reports the space it uses via `set_layout`.
// Tab webviews fill whatever is left. Nothing here hard-codes bar sizes or positions any more.

pub fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    crate::init_state(app.handle());
    let _ = (args(), tor_only_now());   // what the list says at start
    let win = WindowBuilder::new(app, "main").title("Hush").inner_size(1200.0, 800.0).build()?;
    let s = win.inner_size()?.to_logical::<f64>(win.scale_factor()?);
    // Every webview shares one engine environment, so the chrome uses the same extension setting as the tabs.
    win.add_child(
        WebviewBuilder::new("chrome", WebviewUrl::App("index.html".into())).browser_extensions_enabled(true)
            .additional_browser_args(args())
            // Tauri's file-drop handler swallows HTML drag & drop on Windows; we need it for reordering tabs/shortcuts.
            .disable_drag_drop_handler(),
        LogicalPosition::new(0.0, 0.0), LogicalSize::new(s.width, s.height))?;
    // The tab bar is its own small view that slides OVER the page (the page never resizes when it shows or hides).
    win.add_child(
        WebviewBuilder::new("rail", WebviewUrl::App("rail.html".into())).browser_extensions_enabled(true)
            .additional_browser_args(args())
            // Tauri's file-drop handler swallows HTML drag & drop on Windows; we need it for reordering tabs/shortcuts.
            .disable_drag_drop_handler(),
        LogicalPosition::new(-4000.0, 0.0), LogicalSize::new(1.0, 1.0))?;
    #[cfg(windows)]
    if let Some(c) = win.app_handle().get_webview("chrome") { crate::intercept_win::quiet(&c, false); }   // the engine's own history goes at every start
    let w2 = win.clone();
    win.on_window_event(move |e| match e {
        tauri::WindowEvent::Resized(_) => relayout(&w2),
        // Only hide when there is a tray icon to bring the window back with.
        tauri::WindowEvent::CloseRequested { api, .. } if KEEP.load(std::sync::atomic::Ordering::SeqCst) && w2.app_handle().tray_by_id(TRAY).is_some() => { api.prevent_close(); let _ = w2.hide(); }
        _ => {}
    });
    Ok(())
}

/// Put the tab-bar view on top of every page view (each webview is its own native child window on Windows).
pub fn raise_rail(app: &AppHandle) {
    #[cfg(windows)]
    { if let Some(r) = app.get_webview("rail") { crate::intercept_win::raise(&r); }
      if let Some(p) = app.get_webview("pop") { crate::intercept_win::raise(&p); } }
    #[cfg(not(windows))]
    let _ = app;
}
/// Place the tab-bar view (logical px). The chrome UI animates this for the slide in/out.
#[tauri::command]
pub async fn set_rail(app: AppHandle, x: f64, y: f64, w: f64, h: f64, visible: bool) {
    let Some(r) = app.get_webview("rail") else { return };
    let ok = |v: f64| v.is_finite() && v.abs() < 20000.0;
    if !(ok(x) && ok(y) && ok(w) && ok(h)) { return; }
    // During a slide only the position changes: skip resize/raise when nothing else moved (smoother, no flicker).
    static LAST: parking_lot::Mutex<(f64, f64, bool)> = parking_lot::Mutex::new((0.0, 0.0, false));
    let _ = r.set_position(LogicalPosition::new(x, y));
    let mut last = LAST.lock();
    if (last.0 - w).abs() > 0.5 || (last.1 - h).abs() > 0.5 || last.2 != visible {
        let _ = r.set_size(LogicalSize::new(w.max(1.0), h.max(1.0)));
        if visible { let _ = r.show(); } else { let _ = r.hide(); }
        raise_rail(&app);
        *last = (w, h, visible);
    }
}
/// Pop-ups over the page (short notices, download progress, new messages). Web pages are native views drawn ABOVE the chrome UI,
/// so anything the chrome draws over the page area would be hidden behind the page. Like the tab bar, this is its own small view,
/// raised on top. Created the first time it's needed. Position and size in logical px.
#[tauri::command]
pub async fn set_pop(app: AppHandle, x: f64, y: f64, w: f64, h: f64, visible: bool) -> Result<(), String> {
    let ok = |v: f64| v.is_finite() && v.abs() < 20000.0;
    if !(ok(x) && ok(y) && ok(w) && ok(h)) { return Err("bad size".into()); }
    let (pos, size) = (LogicalPosition::new(x, y), LogicalSize::new(w.max(1.0), h.max(1.0)));
    if let Some(p) = app.get_webview("pop") {
        if !visible { let _ = p.hide(); return Ok(()); }
        let _ = p.set_position(pos); let _ = p.set_size(size); let _ = p.show();
    } else {
        if !visible { return Ok(()); }
        let win = app.get_window("main").ok_or("no window")?;
        win.add_child(WebviewBuilder::new("pop", WebviewUrl::App("pop.html".into())).browser_extensions_enabled(true)
            .additional_browser_args(args()).disable_drag_drop_handler(), pos, size).map_err(|e| e.to_string())?;
    }
    raise_rail(&app);
    Ok(())
}
/// Screenshot of the active tab (whole page or just what's visible) -> `screenshot {data}` event to the chrome UI.
#[tauri::command]
pub async fn screenshot(app: AppHandle, full: bool) -> Result<(), String> {
    let l = app.state::<AppState>().active.lock().clone().ok_or("no tab")?;
    #[cfg(windows)]
    { let w = app.get_webview(&l).ok_or("no tab")?; crate::intercept_win::screenshot(&w, full); return Ok(()); }
    #[cfg(not(windows))]
    { let _ = (l, full); Err("Screenshots are available on Windows".into()) }
}
/// Save a PNG (from the screenshot editor) to Downloads; returns the path (it can then be opened or revealed).
#[tauri::command]
pub async fn save_png(app: AppHandle, data: String, name: Option<String>) -> Result<String, String> {
    use base64::Engine;
    let b64 = data.strip_prefix("data:image/png;base64,").ok_or("not a PNG")?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|e| e.to_string())?;
    if bytes.len() > 60 << 20 { return Err("image too large".into()); }
    let dir = download_dir(&app); let _ = std::fs::create_dir_all(&dir);
    let p = unique_path(&dir, &safe_name(&name.unwrap_or_else(|| "Hush screenshot.png".into())));
    std::fs::write(&p, bytes).map_err(|e| e.to_string())?;
    app.state::<AppState>().downloads.lock().push(p.clone());
    Ok(p.to_string_lossy().to_string())
}
/// Page zoom for the active tab (1.0 = 100%).
#[tauri::command]
pub async fn set_zoom(app: AppHandle, factor: f64, tab: Option<String>) {
    let l = tab.or_else(|| app.state::<AppState>().active.lock().clone());
    if let Some(w) = l.and_then(|l| app.get_webview(&l)) { let _ = w.set_zoom(factor.clamp(0.25, 5.0)); }
}
/// Mute or unmute a tab (Windows).
#[tauri::command]
pub async fn set_muted(app: AppHandle, tab: String, muted: bool) {
    #[cfg(windows)]
    if let Some(w) = app.get_webview(&tab) { crate::intercept_win::mute(&w, muted); }
    #[cfg(not(windows))]
    let _ = (app, tab, muted);
}
#[tauri::command]
pub async fn toggle_fullscreen(app: AppHandle) {
    if let Some(w) = app.get_window("main") { let f = w.is_fullscreen().unwrap_or(false); let _ = w.set_fullscreen(!f); }
}
/// Ask for a fresh preview image of a tab (sent back as a `thumb` event to the tab bar).
#[tauri::command]
pub async fn capture_tab(app: AppHandle, tab: String) {
    #[cfg(windows)]
    if let Some(w) = app.get_webview(&tab) { crate::intercept_win::capture(&w); }
    #[cfg(not(windows))]
    let _ = (app, tab);
}

/// Page area (x, y, w, h) in logical px = window minus the insets the chrome reported.
fn content_rect(win: &Window) -> (f64, f64, f64, f64) {
    let s = win.inner_size().map(|z| z.to_logical::<f64>(win.scale_factor().unwrap_or(1.0)))
        .unwrap_or(tauri::LogicalSize::new(1200.0, 800.0));
    let [t, r, b, l] = *win.app_handle().state::<AppState>().layout.lock();
    (l, t, (s.width - l - r).max(1.0), (s.height - t - b).max(1.0))
}

// ---------- Floating video: a tab playing video shrinks to a corner and stays on top while you use other tabs ----------
#[derive(Clone)]
struct Float { label: String, x: f64, y: f64, w: f64, start: (f64, f64, f64), drag: i64 }   // position/width in the page area; free to drag and resize
static FLOAT: parking_lot::Mutex<Option<Float>> = parking_lot::Mutex::new(None);
fn float_rect(win: &Window, f: &Float) -> (f64, f64, f64, f64) {
    let (cx, cy, cw, ch) = content_rect(win);
    let w = f.w.clamp(200.0, (cw - 16.0).max(200.0));
    let h = (w * 9.0 / 16.0).min(ch - 16.0).max(1.0);
    // x/y < 0 mean "from the right/bottom edge" so the default corner survives window resizes.
    let x = if f.x < 0.0 { cx + cw - w + f.x } else { cx + f.x };
    let y = if f.y < 0.0 { cy + ch - h + f.y } else { cy + f.y };
    (x.clamp(cx, (cx + cw - w).max(cx)), y.clamp(cy, (cy + ch - h).max(cy)), w, h)
}
fn float_label() -> Option<String> { FLOAT.lock().as_ref().map(|f| f.label.clone()) }
fn raise_float(app: &AppHandle) {
    #[cfg(windows)]
    if let Some(w) = float_label().and_then(|l| app.get_webview(&l)) { crate::intercept_win::raise(&w); }
    #[cfg(not(windows))] let _ = app;
}
/// Float `tab` (it must be a tab that isn't the one being shown).
#[tauri::command]
pub async fn float_tab(app: AppHandle, tab: String, x: Option<f64>, y: Option<f64>, w: Option<f64>) -> Result<(), String> {
    let width = w;
    let w = app.get_webview(&tab).ok_or("no tab")?;
    if let Some(old) = float_label().filter(|l| *l != tab) { unfloat(&app, &old, false); }
    let ok = |v: Option<f64>, d: f64| v.filter(|v| v.is_finite() && v.abs() < 20000.0).unwrap_or(d);
    *FLOAT.lock() = Some(Float { label: tab, x: ok(x, -16.0), y: ok(y, -16.0), w: ok(width, 400.0), start: (0.0, 0.0, 0.0), drag: -1 });
    let _ = w.eval(&format!("{};__hushFloat(true);", include_str!("float.js")));
    let _ = w.show();
    if let Some(win) = app.get_window("main") { relayout(&win); }
    raise_float(&app);
    Ok(())
}
fn unfloat(app: &AppHandle, label: &str, stop: bool) {
    { let mut f = FLOAT.lock(); if f.as_ref().map(|f| f.label == label).unwrap_or(false) { *f = None; } else { return; } }
    if let Some(w) = app.get_webview(label) {
        let _ = w.eval(&format!("{};__hushFloat(false);{}", include_str!("float.js"), if stop { "document.querySelectorAll('video,audio').forEach(v=>v.pause());" } else { "" }));
        let st = app.state::<AppState>();
        if st.active.lock().as_deref() != Some(label) { let _ = w.hide(); }
    }
    if let Some(win) = app.get_window("main") { relayout(&win); }
}
#[tauri::command]
pub async fn float_close(app: AppHandle, stop: Option<bool>) {
    if let Some(l) = float_label() { unfloat(&app, &l, stop.unwrap_or(true)); }
}
/// hush-float://open | close | move?dx=..&dy=.. from the floating player's own controls.
fn handle_float(app: &AppHandle, tab: &str, u: &url::Url) {
    if float_label().as_deref() != Some(tab) { return; }
    match u.host_str().unwrap_or("") {
        "open" => { let _ = app.emit_to("chrome", "float-action", serde_json::json!({ "tab": tab, "a": "open" })); }
        "close" => { unfloat(app, tab, true); let _ = app.emit_to("chrome", "float-action", serde_json::json!({ "tab": tab, "a": "close" })); }
        // Live drag / resize: each drag has an id; its first message remembers where the player was, then offsets apply from there.
        "move" | "size" | "drop" => {
            let q = |k: &str| u.query_pairs().find(|(n, _)| n == k).and_then(|(_, v)| v.parse::<f64>().ok()).unwrap_or(0.0);
            let Some(win) = app.get_window("main") else { return };
            let (cx, cy, _, _) = content_rect(&win);
            let ev = {
                let mut g = FLOAT.lock(); let Some(f) = g.as_mut() else { return };
                let (x, y, w, _) = float_rect(&win, f);
                let id = q("id") as i64;
                if id != f.drag { f.drag = id; f.start = (x - cx, y - cy, w); }   // first message of a new drag
                match u.host_str().unwrap_or("") {
                    "move" => { f.x = f.start.0 + q("dx"); f.y = f.start.1 + q("dy"); }
                    "size" => { f.w = f.start.2 + q("dw"); f.x = f.start.0; f.y = f.start.1; }
                    _ => {}
                }
                let (x, y, w, _) = float_rect(&win, f);
                f.x = x - cx; f.y = y - cy; f.w = w;
                (u.host_str() == Some("drop")).then(|| serde_json::json!({ "tab": tab, "a": "moved", "x": f.x, "y": f.y, "w": f.w }))
            };
            relayout(&win);
            if let Some(ev) = ev { let _ = app.emit_to("chrome", "float-action", ev); }
        }
        _ => {}
    }
}

fn relayout(win: &Window) {
    let Ok(sz) = win.inner_size() else { return };
    let s = sz.to_logical::<f64>(win.scale_factor().unwrap_or(1.0));
    let (cx, cy, cw, ch) = content_rect(win);
    let st = win.app_handle().state::<AppState>();
    let split = st.split.lock().clone();
    // Split divider: a 6px gap the chrome draws a grab handle in; drag it to resize (snaps back to 50/50 near the middle).
    let gap = if split.is_some() { SPLIT_GAP } else { 1.0 };
    let ratio = SPLIT_RATIO.load(Ordering::Relaxed) as f64 / 1000.0;
    let lw = (((cw - gap) * ratio).round()).clamp(160.0_f64.min(cw / 3.0), (cw - gap - 160.0_f64.min(cw / 3.0)).max(1.0));
    let rw = (cw - gap - lw).max(1.0);
    let half = ((cw - 1.0) / 2.0).max(1.0);
    let flip = SPLIT_FLIP.load(Ordering::Relaxed);
    // 3–4 tab split: the active tab and the split tab on top, extra tabs below (a 2×2 grid, or one wide tab).
    let extra: Vec<String> = if split.is_some() { SPLIT_MORE.lock().iter().filter(|l| st.tabs.lock().contains(*l)).take(2).cloned().collect() } else { vec![] };
    let hh = if extra.is_empty() { ch } else { ((ch - 1.0) / 2.0).max(1.0) };
    // Spotlight: the focused tab big on the left, the other split tabs stacked on the right.
    let spot = SPLIT_SPOT.load(Ordering::Relaxed) && split.is_some();
    let ps = if spot { split_panes(win.app_handle()) } else { vec![] };
    let focus = SPLIT_FOCUS.lock().clone().filter(|f| ps.contains(f)).or_else(|| ps.first().cloned());
    let rest: Vec<String> = ps.iter().filter(|l| Some(*l) != focus.as_ref()).cloned().collect();
    let bw = (cw * 0.72).floor(); let sh = if rest.is_empty() { ch } else { ((ch - (rest.len() as f64 - 1.0)) / rest.len() as f64).max(1.0) };
    for wv in win.webviews() {
        let l = wv.label();
        if l == "rail" { continue; }                      // positioned by set_rail
        if let Some(f) = FLOAT.lock().clone().filter(|f| f.label == l) { let (x, y, w, h) = float_rect(win, &f); let _ = wv.set_position(LogicalPosition::new(x, y)); let _ = wv.set_size(LogicalSize::new(w, h)); continue; }
        if l.starts_with("peek") { let (px, py, pw, ph) = peek_rect(win); let _ = wv.set_position(LogicalPosition::new(px, py)); let _ = wv.set_size(LogicalSize::new(pw, ph)); continue; }
        let (x, y, w, h) = if l == "chrome" { (0.0, 0.0, s.width, s.height) }
            else if spot && focus.as_deref() == Some(l) { (cx, cy, bw, ch) }
            else if let Some(i) = rest.iter().position(|e| e == l).filter(|_| spot) { (cx + bw + 1.0, cy + i as f64 * (sh + 1.0), (cw - bw - 1.0).max(1.0), sh) }
            else if let Some(i) = extra.iter().position(|e| e == l) { if extra.len() == 1 { (cx, cy + hh + 1.0, cw, hh) } else { (cx + i as f64 * (half + 1.0), cy + hh + 1.0, half, hh) } }
            else if split.as_deref() == Some(l) { if flip { (cx, cy, lw, hh) } else { (cx + lw + gap, cy, rw, hh) } }   // split view: second pane
            else if split.is_some() { if flip { (cx + lw + gap, cy, rw, hh) } else { (cx, cy, lw, hh) } }                // split view: active pane
            else { (cx, cy, cw, ch) };
        let _ = wv.set_position(LogicalPosition::new(x, y));
        let _ = wv.set_size(LogicalSize::new(w, h));
    }
    let bar = split.is_some() && !spot && FLOAT.lock().as_ref().map_or(true, |f| Some(&f.label) != split.as_ref());
    let _ = win.app_handle().emit_to("chrome", "split-bar", serde_json::json!({ "on": bar, "x": cx + lw, "y": cy, "w": gap, "h": hh, "cx": cx, "cw": cw }));
}
const SPLIT_GAP: f64 = 6.0;
static SPLIT_RATIO: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(500);
static SPLIT_FLIP: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// Drag the split divider: `ratio` = left pane share (0.2–0.8); within 4% of the middle it snaps to 50/50.
#[tauri::command]
pub async fn set_split_ratio(app: AppHandle, ratio: f64) {
    let r = ratio.clamp(0.2, 0.8); let r = if (r - 0.5).abs() < 0.04 { 0.5 } else { r };
    SPLIT_RATIO.store((r * 1000.0).round() as u32, Ordering::Relaxed);
    if let Some(win) = app.get_window("main") { relayout(&win); }
}
/// Long-press a pane (split.js) or the chrome's swap button: the two halves trade places. Sound stays with its tab.
#[tauri::command]
pub async fn split_swap(app: AppHandle) { swap_panes(&app); }
fn swap_panes(app: &AppHandle) {
    if split_panes(app).is_empty() { return; }
    SPLIT_FLIP.fetch_xor(true, Ordering::Relaxed);
    SPLIT_RATIO.store(1000 - SPLIT_RATIO.load(Ordering::Relaxed), Ordering::Relaxed);   // each tab keeps its width
    if let Some(win) = app.get_window("main") { relayout(&win); }
}

fn show_only(app: &AppHandle, label: &str) {
    let st = app.state::<AppState>();
    let panel = st.panel_open.load(Ordering::Relaxed);
    let split = st.split.lock().clone().filter(|s| s != label);
    #[cfg(windows)] let prev = st.active.lock().clone();
    if float_label().as_deref() == Some(label) { unfloat(app, label, false); }   // opening the floating tab: back to full size
    let fl = float_label();
    for t in st.tabs.lock().iter() {
        let on = !panel && (t == label || split.as_deref() == Some(t.as_str()) || (split.is_some() && SPLIT_MORE.lock().contains(t))) || fl.as_deref() == Some(t.as_str());
        if let Some(w) = app.get_webview(t) {
            // Snapshot the tab we're leaving so the tab bar shows what it looked like.
            #[cfg(windows)]
            if !on && prev.as_deref() == Some(t.as_str()) && !panel { crate::intercept_win::capture(&w); }
            if on { let _ = w.show(); } else { let _ = w.hide(); }
        }
    }
    *st.active.lock() = Some(label.into());
    if let Some(win) = app.get_window("main") { relayout(&win); }
    raise_float(app);
    raise_rail(app);
    apply_split(app);
}

/// Split view panes: (focused tab, the other visible halves). Focus = highlight ring + sound.
static SPLIT_FOCUS: parking_lot::Mutex<Option<String>> = parking_lot::Mutex::new(None);
static SPLIT_PANES: parking_lot::Mutex<Vec<String>> = parking_lot::Mutex::new(Vec::new());
fn split_panes(app: &AppHandle) -> Vec<String> {
    let st = app.state::<AppState>();
    let (a, sp) = (st.active.lock().clone(), st.split.lock().clone());
    match (a, sp) { (Some(a), Some(s)) if a != s => { let mut v = vec![a, s]; v.extend(SPLIT_MORE.lock().iter().filter(|l| !v.contains(l)).cloned().collect::<Vec<_>>()); v } _ => vec![] }
}
/// Tell every split half whether split is on and which half has the focus; tabs that left the split go back to normal.
fn apply_split(app: &AppHandle) {
    let panes = split_panes(app);
    let focus = { let mut f = SPLIT_FOCUS.lock(); if !f.as_ref().map_or(false, |x| panes.contains(x)) { *f = panes.first().cloned(); } f.clone() };
    let old = std::mem::replace(&mut *SPLIT_PANES.lock(), panes.clone());
    keep_awake(!panes.is_empty() && SPLIT_AWAKE.load(Ordering::Relaxed));
    for l in old.iter().filter(|l| !panes.contains(l)) { if let Some(w) = app.get_webview(l) { let _ = w.eval(&format!("{};__hushSplit({{on:false}});", include_str!("split.js"))); } }
    // Mute the other panes first, then give the focused pane its sound a moment later (never two audible at once).
    let sw = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    for l in panes.iter().filter(|l| focus.as_deref() != Some(l.as_str())) { if let Some(w) = app.get_webview(l) { let _ = w.eval(&format!("{};__hushSplit({{on:true,focus:false,sw:{sw}}});", include_str!("split.js"))); } }
    if let Some(f) = focus.clone().filter(|f| panes.contains(f)) { let a = app.clone();
        std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_millis(180));
            if SPLIT_FOCUS.lock().as_deref() == Some(f.as_str()) { if let Some(w) = a.get_webview(&f) { let _ = w.eval(&format!("{};__hushSplit({{on:true,focus:true,sw:{sw}}});", include_str!("split.js"))); } } }); }
}
/// split.js: you clicked this half → it gets the highlight and the sound (and, in Spotlight, the big spot).
fn split_focus(app: &AppHandle, label: &str) {
    if !split_panes(app).iter().any(|l| l == label) { return; }
    *SPLIT_FOCUS.lock() = Some(label.to_string()); apply_split(app);
    if SPLIT_SPOT.load(Ordering::Relaxed) { if let Some(win) = app.get_window("main") { relayout(&win); } }
}
static SPLIT_SPOT: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static SPLIT_AWAKE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);
/// Split layout: "grid" or "spot" (spotlight), and whether the screen stays awake while a split is open.
#[tauri::command]
pub async fn set_split_mode(app: AppHandle, mode: String, awake: bool) {
    SPLIT_SPOT.store(mode == "spot", Ordering::Relaxed); SPLIT_AWAKE.store(awake, Ordering::Relaxed);
    if let Some(win) = app.get_window("main") { relayout(&win); }
    apply_split(&app);
}
/// Keep the display on while a split is open (Windows). Released as soon as the split closes.
/// Windows ties this to one thread, so a small helper thread owns it.
fn keep_awake(on: bool) {
    #[cfg(windows)] {
        static TX: std::sync::LazyLock<std::sync::mpsc::Sender<bool>> = std::sync::LazyLock::new(|| {
            let (tx, rx) = std::sync::mpsc::channel::<bool>();
            std::thread::spawn(move || { for on in rx { unsafe { use windows::Win32::System::Power::*;
                let _ = SetThreadExecutionState(if on { ES_CONTINUOUS | ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED } else { ES_CONTINUOUS }); } } });
            tx });
        static LAST: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
        if LAST.swap(on, Ordering::Relaxed) != on { let _ = TX.send(on); }
    }
    #[cfg(not(windows))] let _ = on;
}

/// The current tab's text, for the on-device assistant (summaries stay on this computer).
#[tauri::command]
pub async fn page_text(app: AppHandle) -> Result<String, String> { page_query(app, "text".into()).await }
/// Ask the active page one of the fixed read-only questions in `page_query_js` ("text", "forms").
#[tauri::command]
pub async fn page_query(app: AppHandle, q: String) -> Result<String, String> {
    let script = crate::page_query_js(&q).ok_or("unknown query")?;
    let l = app.state::<AppState>().active.lock().clone().ok_or("no tab")?;
    let w = app.get_webview(&l).ok_or("no tab")?;
    #[cfg(windows)] { let (tx, rx) = std::sync::mpsc::channel(); crate::intercept_win::page_text(&w, tx, script);
        return tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(std::time::Duration::from_secs(8)).map_err(|_| "The page didn’t answer".to_string())).await.map_err(|e| e.to_string())?; }
    #[cfg(not(windows))] { let _ = (w, script); Err("Not available on this system".into()) }
}
static SPLIT_MORE: std::sync::LazyLock<parking_lot::Mutex<Vec<String>>> = std::sync::LazyLock::new(Default::default);
/// Split view with 3–4 tabs: up to two more tabs below the first two (empty list = back to two).
#[tauri::command]
pub async fn set_split_more(app: AppHandle, labels: Vec<String>) {
    { let st = app.state::<AppState>(); let tabs = st.tabs.lock(); *SPLIT_MORE.lock() = labels.into_iter().filter(|l| tabs.contains(l)).take(2).collect(); }
    let a = app.state::<AppState>().active.lock().clone();
    if let Some(a) = a { show_only(&app, &a); }
}
/// Split view: show `label` on the right half next to the active tab (None = back to one tab).
#[tauri::command]
pub async fn set_split(app: AppHandle, label: Option<String>) {
    let st = app.state::<AppState>();
    if label.is_none() { SPLIT_MORE.lock().clear(); SPLIT_FLIP.store(false, Ordering::Relaxed); SPLIT_RATIO.store(500, Ordering::Relaxed); }
    *st.split.lock() = label.filter(|l| st.tabs.lock().contains(l));
    let active = st.active.lock().clone();
    if let Some(a) = active { show_only(&app, &a); }
}

/// Run a named page tool (dark mode, reader, find) in the active tab — or in `tab` if given.
#[tauri::command]
pub async fn page_action(app: AppHandle, action: String, arg: Option<String>, tab: Option<String>) -> Result<(), String> {
    let js = crate::page_action_js(&action, arg.as_deref().unwrap_or(""))?;
    let l = tab.or_else(|| app.state::<AppState>().active.lock().clone()).ok_or("no tab")?;
    app.get_webview(&l).ok_or("no tab")?.eval(&js).map_err(|e| e.to_string())
}

/// The chrome UI reports how much space its bars take on each side (logical px). Clamped so a bad value
/// can never hide the page entirely.
#[tauri::command]
pub async fn set_layout(app: AppHandle, top: f64, right: f64, bottom: f64, left: f64) {
    let c = |v: f64| if v.is_finite() { v.clamp(0.0, 400.0) } else { 0.0 };
    *app.state::<AppState>().layout.lock() = [c(top), c(right), c(bottom), c(left)];
    if let Some(win) = app.get_window("main") { relayout(&win); }
}

/// Hide the page (false) while a chrome panel such as Settings or Downloads is open; show it again (true).
#[tauri::command]
pub async fn show_content(app: AppHandle, visible: bool) {
    let st = app.state::<AppState>();
    st.panel_open.store(!visible, Ordering::Relaxed);
    let active = st.active.lock().clone();
    if let Some(a) = active { show_only(&app, &a); }
}

// ---------- downloads (R-38) ----------
/// Keep only a safe file name: no folders, no reserved characters, never empty.
fn safe_name(raw: &str) -> String {
    let n: String = raw.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '_' } else { c }).collect();
    // Windows drops dots and spaces at the end of a name, so "setup.exe ." would be saved as setup.exe while looking harmless: strip them all,
    // and invisible characters that can make a name read backwards. A long name is cut before its extension, never through it.
    let n: String = n.chars().filter(|c| !matches!(*c as u32, 0x200B..=0x200F | 0x202A..=0x202E | 0x2060..=0x2069 | 0xFEFF)).collect();
    let edge = |c: char| c == '.' || c.is_whitespace();
    let n = n.trim_matches(edge);
    let n = if n.chars().count() > 150 { let (stem, ext) = n.rsplit_once('.').filter(|(_, e)| e.chars().count() <= 12).unwrap_or((n, ""));
        let s: String = stem.chars().take(135).collect(); if ext.is_empty() { s } else { format!("{}.{ext}", s.trim_end_matches(edge)) } } else { n.to_string() };
    let base = n.split('.').next().unwrap_or("").trim().to_ascii_uppercase();
    let reserved = matches!(base.as_str(), "CON" | "PRN" | "AUX" | "NUL") || (base.len() == 4 && (base.starts_with("COM") || base.starts_with("LPT")) && base.ends_with(|c: char| c.is_ascii_digit()));
    if n.is_empty() { "download".into() } else if reserved { format!("_{n}") } else { n }
}
/// `name.ext`, `name (1).ext`, `name (2).ext`... — never overwrite an existing file.
fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let p = dir.join(name);
    if !p.exists() { return p; }
    let (stem, ext) = match name.rsplit_once('.') { Some((s, e)) if !s.is_empty() => (s, format!(".{e}")), _ => (name, String::new()) };
    (1..10_000).map(|i| dir.join(format!("{stem} ({i}){ext}"))).find(|p| !p.exists()).unwrap_or(p)
}
/// Give an extension-less download the right extension by looking at what the file actually is.
fn add_ext(p: &Path) -> PathBuf {
    if p.extension().is_some() { return p.to_path_buf(); }
    let mut head = [0u8; 8];
    let n = std::fs::File::open(p).and_then(|mut f| { use std::io::Read; f.read(&mut head) }).unwrap_or(0);
    let h = &head[..n];
    let ext = if h.starts_with(b"MZ") { "exe" } else if h.starts_with(b"%PDF") { "pdf" } else if h.starts_with(b"PK\x03\x04") { "zip" }
        else if h.starts_with(b"\x89PNG") { "png" } else if h.starts_with(&[0xFF, 0xD8, 0xFF]) { "jpg" } else if h.starts_with(b"GIF8") { "gif" }
        else if h.starts_with(&[0xD0, 0xCF, 0x11, 0xE0]) { "msi" } else if h.len() >= 8 && &h[4..8] == b"ftyp" { "mp4" } else { return p.to_path_buf(); };
    let name = p.file_name().map(|n| format!("{}.{ext}", n.to_string_lossy())).unwrap_or_else(|| format!("download.{ext}"));
    let to = unique_path(p.parent().unwrap_or(Path::new(".")), &name);
    if std::fs::rename(p, &to).is_ok() { to } else { p.to_path_buf() }
}
#[cfg(test)] mod dl_tests {
    #[test] fn tricky_download_names() {
        use super::{is_executable, safe_name}; use std::path::Path;
        for n in ["setup.exe .", "setup.exe. .", "setup.exe\u{a0}", " setup.exe...", "photo\u{202e}gpj.exe"] { let s = safe_name(n); assert!(s.ends_with(".exe") && is_executable(Path::new(&s)), "{n:?} -> {s:?}"); }
        for n in ["a.ISO", "a.lnk", "a.url", "a.search-ms", "a.msc", "a.appinstaller", "noext"] { assert!(is_executable(Path::new(n)), "{n}"); }
        for n in ["a.pdf", "a.jpg", "a.zip", "a.docx", "a.mp4"] { assert!(!is_executable(Path::new(n)), "{n}"); }
        assert_eq!(safe_name("../../x/..\\evil"), "_.._x_.._evil"); assert_eq!(safe_name("NUL.txt"), "_NUL.txt"); assert_eq!(safe_name(" . "), "download");
        assert!(safe_name(&format!("{}.pdf", "a".repeat(400))).ends_with("a.pdf"));
    }
    #[test] fn exe_without_extension_gets_one() {
        let d = std::env::temp_dir().join(format!("hush-dl-{}", std::process::id())); let _ = std::fs::create_dir_all(&d);
        let f = d.join("5f3a9c1e"); std::fs::write(&f, b"MZ\x90\x00rest").unwrap();
        let out = super::add_ext(&f); assert_eq!(out.extension().unwrap(), "exe"); assert!(out.exists());
        let _ = std::fs::remove_dir_all(&d);
    }
}
fn download_dir(app: &AppHandle) -> PathBuf {
    app.path().download_dir().unwrap_or_else(|_| crate::store::dir(app).join("downloads"))
}
/// Files that run code when "opened". These are only ever revealed in their folder, never launched by Hush.
fn is_executable(p: &Path) -> bool {
    const RISKY: &[&str] = &["exe","msi","msp","mst","bat","cmd","com","scr","pif","cpl","msc","ps1","psm1","psd1","ps1xml","vbs","vbe","js","jse","mjs","wsf","wsh","wsc","sct","hta","chm","hlp","lnk","url","scf","inf","ins","isp","reg","dll","ocx","sys","drv","xll","wll","jar","jnlp","appx","appxbundle","msix","msixbundle","appinstaller","application","appref-ms","gadget","settingcontent-ms","library-ms","search-ms","searchconnector-ms","theme","themepack","diagcab","diagpkg","rdp","iqy","slk","iso","img","vhd","vhdx","udl","website","webloc","desktop","app","sh","bash","command","tool","workflow","pkg","mpkg","dmg","apk","aab","run","appimage","deb","rpm","py","pyw","pyz","rb","pl"];
    p.extension().and_then(|e| e.to_str()).map(|e| RISKY.contains(&e.trim_matches(|c: char| c == '.' || c.is_whitespace()).to_ascii_lowercase().as_str())).unwrap_or(true)
}
fn known_download(app: &AppHandle, path: &str) -> Option<PathBuf> {
    let p = PathBuf::from(path);
    app.state::<AppState>().downloads.lock().iter().any(|d| *d == p).then_some(p)
}
fn on_download(app: &AppHandle, tab: &str, ev: DownloadEvent<'_>) -> bool {
    match ev {
        DownloadEvent::Requested { url, destination } => {
            // The real name: what the browser suggests, else the name hidden in the link (GitHub and other file
            // hosts send downloads from an address ending in a random id, with the name in
            // response-content-disposition), else the last part of the address.
            let from_link = url.query_pairs().find(|(k, _)| k == "response-content-disposition" || k == "filename")
                .and_then(|(_, v)| { let v = v.to_string(); v.split("filename=").nth(1).map(|f| f.split(';').next().unwrap_or("").trim_matches(|c| c == '"' || c == '\'' || c == ' ').to_string()).or(Some(v)) })
                .filter(|n| n.contains('.') && !n.contains('/'));
            let sug = destination.file_name().and_then(|n| n.to_str()).map(str::to_string).filter(|n| n.contains('.'));
            let suggested = sug.or(from_link)
                .or_else(|| destination.file_name().and_then(|n| n.to_str()).map(str::to_string))
                .or_else(|| url.path_segments().and_then(|s| s.last()).map(str::to_string)).unwrap_or_default();
            let dir = download_dir(app);
            let _ = std::fs::create_dir_all(&dir);
            *destination = unique_path(&dir, &safe_name(&suggested));
            let _ = app.emit_to("chrome", "download", serde_json::json!({ "tab": tab, "url": url.as_str(),
                "path": destination.to_string_lossy(), "name": destination.file_name().map(|n| n.to_string_lossy().to_string()),
                "state": "started" }));
            true
        }
        DownloadEvent::Finished { url, path, success } => {
            // A file that still has no extension gets one from its first bytes, so Windows knows how to open it
            // (otherwise it asks "How do you want to open this file?").
            let path = match (success, path) { (true, Some(p)) => Some(add_ext(&p)), (_, p) => p };
            if let (true, Some(p)) = (success, &path) { crate::strip_photo_meta(p); app.state::<AppState>().downloads.lock().push(p.clone()); }
            let _ = app.emit_to("chrome", "download", serde_json::json!({ "tab": tab, "url": url.as_str(),
                "path": path.as_ref().map(|p| p.to_string_lossy().to_string()), "name": path.as_ref().and_then(|p| p.file_name()).map(|n| n.to_string_lossy().to_string()),
                "size": path.as_ref().and_then(|p| std::fs::metadata(p).ok()).map(|m| m.len()), "state": if success { "done" } else { "failed" } }));
            true
        }
        #[allow(unreachable_patterns)]
        _ => true,
    }
}
/// Arc importer: reads Arc's sidebar file (Windows) and returns its pinned tabs / folders as {title, url, space}.
/// Arc was discontinued in December 2026; this helps people move their setup to Hush.
#[tauri::command]
pub fn arc_import() -> Result<Vec<serde_json::Value>, String> {
    let mut files = vec![];
    if let Ok(la) = std::env::var("LOCALAPPDATA") {
        let la = std::path::PathBuf::from(la);
        if let Ok(rd) = std::fs::read_dir(la.join("Packages")) { for e in rd.flatten() {
            if e.file_name().to_string_lossy().starts_with("TheBrowserCompany.Arc") { files.push(e.path().join("LocalCache").join("Local").join("Arc").join("StorableSidebar.json")); } } }
        files.push(la.join("Arc").join("StorableSidebar.json"));
    }
    if let Ok(h) = std::env::var("HOME") { files.push(std::path::PathBuf::from(h).join("Library/Application Support/Arc/StorableSidebar.json")); }
    let Some(f) = files.into_iter().find(|p| p.exists()) else { return Err("Arc isn’t installed on this computer (or has no saved tabs)".into()) };
    let v: serde_json::Value = serde_json::from_slice(&std::fs::read(&f).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let mut out = vec![]; let mut seen = std::collections::HashSet::new();
    fn walk(v: &serde_json::Value, out: &mut Vec<serde_json::Value>, seen: &mut std::collections::HashSet<String>) {
        match v {
            serde_json::Value::Object(m) => {
                if let Some(u) = m.get("savedURL").and_then(|x| x.as_str()) {
                    if (u.starts_with("https://") || u.starts_with("http://")) && u.len() < 2000 && seen.insert(u.to_string()) && out.len() < 2000 {
                        let t = m.get("savedTitle").and_then(|x| x.as_str()).unwrap_or("").chars().take(200).collect::<String>();
                        out.push(serde_json::json!({ "title": t, "url": u }));
                    }
                }
                for x in m.values() { walk(x, out, seen); }
            }
            serde_json::Value::Array(a) => for x in a { walk(x, out, seen); },
            _ => {}
        }
    }
    walk(&v, &mut out, &mut seen);
    if out.is_empty() { return Err("No saved tabs found in Arc".into()); }
    Ok(out)
}
/// Read a finished PDF download so Hush's viewer can show it. Only files Hush downloaded, PDFs only.
#[tauri::command]
pub async fn download_read(app: AppHandle, path: String) -> Result<tauri::ipc::Response, String> {
    let p = known_download(&app, &path).ok_or("not a Hush download")?;
    tauri::async_runtime::spawn_blocking(move || -> Result<tauri::ipc::Response, String> { let b = std::fs::read(&p).map_err(|e| e.to_string())?; if b.len() > (200 << 20) || !b.starts_with(b"%PDF") { return Err("not a PDF".to_string()); } Ok(tauri::ipc::Response::new(b)) })
        .await.map_err(|e| e.to_string())?
}
/// Open a finished download with its default app. Executables are revealed in their folder instead.
#[tauri::command]
pub async fn download_open(app: AppHandle, path: String) -> Result<(), String> {
    let p = known_download(&app, &path).ok_or("not a Hush download")?;
    if is_executable(&p) { return reveal(&p); }
    #[cfg(windows)] let r = std::process::Command::new("explorer").arg(&p).spawn();
    #[cfg(target_os = "macos")] let r = std::process::Command::new("open").arg(&p).spawn();
    #[cfg(target_os = "linux")] let r = std::process::Command::new("xdg-open").arg(&p).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn download_reveal(app: AppHandle, path: String) -> Result<(), String> {
    reveal(&known_download(&app, &path).ok_or("not a Hush download")?)
}
fn reveal(p: &Path) -> Result<(), String> {
    #[cfg(windows)] let r = std::process::Command::new("explorer").arg(format!("/select,{}", p.display())).spawn();
    #[cfg(target_os = "macos")] let r = std::process::Command::new("open").arg("-R").arg(p).spawn();
    #[cfg(target_os = "linux")] let r = std::process::Command::new("xdg-open").arg(p.parent().unwrap_or(p)).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

/// The element picker (picker.js) "sends" its result by navigating to hush-pick://add?host=..&sel=..
/// Tab webviews have no IPC, so on_navigation is the one-way channel back into Rust.
static PICKING: parking_lot::Mutex<Option<(String, std::time::Instant)>> = parking_lot::Mutex::new(None);
fn handle_pick(app: &AppHandle, tab: &str, u: &url::Url) {
    // Any page can navigate to hush-pick://. Only listen while the picker you started in this very tab is open.
    { let mut p = PICKING.lock(); if !p.as_ref().is_some_and(|(t, at)| t == tab && at.elapsed().as_secs() < 180) { return; } *p = None; }
    let (mut host, mut sel) = (String::new(), String::new());
    for (k, v) in u.query_pairs() {
        match k.as_ref() { "host" => host = v.into_owned(), "sel" => sel = v.into_owned(), _ => {} }
    }
    if host.is_empty() || sel.is_empty() || sel.contains('\n') || host.contains(|c: char| c.is_whitespace() || c == '#') { return; }
    // Any page can navigate to hush-pick://, so only accept a filter for the host the tab is actually on.
    let cur = app.get_webview(tab).and_then(|w| w.url().ok());
    let on_host = cur.as_ref().and_then(|cur| cur.host_str().map(str::to_string));
    if on_host.as_deref() != Some(host.as_str()) { return; }
    if u.host_str() == Some("watch") {   // Change watch: the UI stores it and checks it in the background.
        let text = u.query_pairs().find(|(k, _)| k == "text").map(|(_, v)| v.into_owned()).unwrap_or_default();
        let _ = app.emit_to("chrome", "watch-pick", serde_json::json!({ "url": cur.map(|c| c.to_string()), "sel": sel, "text": text }));
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move { let _ = crate::add_filter(&app, format!("{host}##{sel}")); });
}

/// Host of the page a tab is really showing (from the browser engine, not from what a page asked for).
fn shown_host(app: &AppHandle, tab: &str) -> Option<String> { app.get_webview(tab)?.url().ok()?.host_str().map(str::to_string) }

#[tauri::command]
pub async fn open_tab(app: AppHandle, input: String, private: Option<bool>, tor: Option<bool>, space: Option<String>) -> Result<String, String> {
    if tor.unwrap_or(false) { return make_tab_tor(&app, input, false); }
    // Spaces with their own sign-ins: the tab gets that Space's own profile folder (cookies, storage, logins).
    let raw = space.unwrap_or_default().to_lowercase();
    let mut sp: String = raw.chars().filter(|c| c.is_ascii_alphanumeric()).take(24).collect();
    // A name with no Latin letters (e.g. "仕事") still gets its own profile, named by its bytes.
    if sp.is_empty() && !raw.trim().is_empty() { sp = raw.bytes().take(12).map(|b| format!("{b:02x}")).collect::<String>(); sp.insert(0, 'u'); }
    static OPENING: parking_lot::Mutex<()> = parking_lot::Mutex::new(());
    let _one_at_a_time = OPENING.lock();   // two tabs opening together must not swap profiles
    *SPACE.lock() = sp;
    let r = make_tab(&app, input, private.unwrap_or(false), false);
    SPACE.lock().clear();
    r
}
static SPACE: std::sync::LazyLock<parking_lot::Mutex<String>> = std::sync::LazyLock::new(Default::default);

// ---------- Peek: a link opens in a floating card over the page; expand it into a tab or close it ----------
fn peek_rect(win: &Window) -> (f64, f64, f64, f64) {
    let (x, y, w, h) = content_rect(win);
    let (mx, my) = ((w * 0.07).max(16.0), (h * 0.05).max(12.0));
    (x + mx, y + my, (w - 2.0 * mx).max(1.0), (h - 2.0 * my).max(1.0))
}
#[tauri::command]
pub async fn peek_open(app: AppHandle, url: String, private: Option<bool>, tor: Option<bool>) -> Result<String, String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) { return Err("only web links can be peeked".into()); }
    peek_close(app.clone()).await;
    // A preview opened from a private or Tor tab stays private / inside Tor.
    let l = if tor.unwrap_or(false) { make_tab_tor(&app, url, true)? } else { make_tab(&app, url, private.unwrap_or(false), true)? };
    *app.state::<AppState>().peek.lock() = Some(l.clone());
    Ok(l)
}
#[tauri::command]
pub async fn peek_close(app: AppHandle) {
    let l = app.state::<AppState>().peek.lock().take();
    if let Some(w) = l.and_then(|l| app.get_webview(&l)) { let _ = w.close(); }
}
/// Turn the peek into a normal tab (keeps its page and history).
#[tauri::command]
pub async fn peek_expand(app: AppHandle) -> Option<String> {
    let st = app.state::<AppState>();
    let l = st.peek.lock().take()?;
    st.tabs.lock().push(l.clone());
    show_only(&app, &l);
    Some(l)
}

/// Builds a tab webview with all of Hush's protections. `peek` = floating preview, not added to the tab list.
fn make_tab(app: &AppHandle, input: String, private: bool, peek: bool) -> Result<String, String> { make_tab_with(app, input, private, peek, None) }
/// A Tor tab: its own private profile, every request (and DNS lookup) through Hush's Tor proxy, WebRTC can't leak your IP.
fn make_tab_tor(app: &AppHandle, input: String, peek: bool) -> Result<String, String> {
    let port = crate::tor::port().ok_or("Tor isn’t connected yet")?;
    make_tab_with(app, input, true, peek, Some(port))
}
fn make_tab_with(app: &AppHandle, input: String, private: bool, peek: bool, tor: Option<u16>) -> Result<String, String> {
    let app = app.clone();
    let st = app.state::<AppState>();
    let win = app.get_window("main").ok_or("no window")?;
    let label = format!("{}-{}", if peek { "peek" } else if tor.is_some() { "tor" } else { "tab" }, st.next_id.fetch_add(1, Ordering::Relaxed));
    // chrome-extension:// pages (an extension's popup or settings) open only for extensions the user installed.
    let ext_page = input.strip_prefix("chrome-extension://").and_then(|r| r.split('/').next()).map(|id| crate::extensions::installed(&app, id)).unwrap_or(false);
    let url: url::Url = if ext_page { input.parse() } else { resolve_app(&app, &input).parse() }.map_err(|e: url::ParseError| e.to_string())?;
    let (b_nav, b_load) = (st.blocker.clone(), st.blocker.clone());
    let (app_nav, lbl_nav) = (app.clone(), label.clone());
    let (app_dl, lbl_dl) = (app.clone(), label.clone());
    // Loop guard for the https upgrade: if the same http URL comes back right after we upgraded it
    // (site redirects https -> http), stop instead of bouncing forever. TODO(R-20): show an interstitial.
    let last_upgrade = std::sync::Arc::new(parking_lot::Mutex::new(String::new()));
    // The page this tab is on, so a jump to another site can be checked against the popup-ad lists (EasyList $popup).
    let cur_page = std::sync::Arc::new(parking_lot::Mutex::new(String::new()));
    let upgrade_reset = last_upgrade.clone();
    let is_tor = tor.is_some();
    let keep_icons = !private && tor.is_none();   // private and Tor tabs never leave a trace of the sites they visit

    let builder = WebviewBuilder::new(&label, WebviewUrl::External(url))
        .on_navigation(move |u| match u.scheme() {
            "hush-pick" => { handle_pick(&app_nav, &lbl_nav, u); false }
            // harden.js on console.groq.com: hand a freshly made Groq key to the assistant (only from Groq's own site).
            "hush-groq" => { if shown_host(&app_nav, &lbl_nav).as_deref() == Some("console.groq.com") {
                    if let Some(k) = u.query_pairs().find(|(k, _)| k == "k").map(|(_, v)| v.to_string()).filter(|k| k.starts_with("gsk_") && k.len() < 200 && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')) {
                        let _ = app_nav.emit_to("chrome", "groq-key", serde_json::json!({ "key": k, "tab": lbl_nav })); } }
                false }
            "hush-float" => { handle_float(&app_nav, &lbl_nav, u); false }
            // harden.js: the page's own icon (small PNG as a data URL), kept by the UI so bookmarks show real logos.
            "hush-fav" => { if !keep_icons { return false; } let q: std::collections::HashMap<String, String> = u.query_pairs().map(|(a, b)| (a.to_string(), b.to_string())).collect();
                // Filed only under the site that is really on screen (a page could name any other).
                let on = shown_host(&app_nav, &lbl_nav).unwrap_or_default();
                if let (Some(h), Some(d)) = (q.get("h"), q.get("d")) { if h.trim_start_matches("www.") == on.trim_start_matches("www.") && d.starts_with("data:image/png;base64,") && d.len() < 16000 && h.len() < 100 && h.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-') {
                    let _ = app_nav.emit_to("chrome", "favicon", serde_json::json!({ "host": h, "data": d })); } }
                false }
            "hush-split" => { if u.host_str() == Some("swap") { swap_panes(&app_nav); } else { split_focus(&app_nav, &lbl_nav); } false }
            // Mouse gesture drawn in the page (tools.js): only the direction letters are passed on.
            "hush-gesture" => {
                let h = u.host_str().unwrap_or("").to_ascii_lowercase();
                let ev = if let Some(a) = h.strip_prefix("a-") { a.chars().all(|c| c.is_ascii_lowercase()).then(|| serde_json::json!({ "tab": lbl_nav, "action": a })) }
                    else { let g: String = h.chars().filter(|c| "lrudt".contains(*c)).take(4).collect::<String>().to_uppercase(); (!g.is_empty()).then(|| serde_json::json!({ "tab": lbl_nav, "g": g })) };
                if let Some(ev) = ev { let _ = app_nav.emit_to("chrome", "gesture", ev); }
                false
            }
            // Shift-click (peek) / Ctrl- or middle-click (background tab) on a link, reported by harden.js.
            "hush-peek" => {
                let target = u.query_pairs().find(|(k, _)| k == "u").map(|(_, v)| v.into_owned()).unwrap_or_default();
                let mode = u.host_str().unwrap_or("peek").to_string();
                if target.starts_with("https://") || target.starts_with("http://") {
                    let _ = app_nav.emit_to("chrome", "peek-request", serde_json::json!({ "tab": lbl_nav, "url": target, "mode": mode }));
                }
                false
            }
            // HTTPS-first: cancel and re-navigate to https (off-thread to avoid re-entrancy).
            "http" => {
                {
                    let mut last = last_upgrade.lock();
                    if *last == u.as_str() {
                        let _ = app_nav.emit_to("chrome", "https-failed", serde_json::json!({ "tab": lbl_nav, "url": u.as_str() }));
                        return false;
                    }
                    *last = u.as_str().to_string();
                }
                let https = u.as_str().replacen("http://", "https://", 1);
                let (a, l) = (app_nav.clone(), lbl_nav.clone());
                tauri::async_runtime::spawn(async move {
                    if let (Some(w), Ok(nu)) = (a.get_webview(&l), https.parse::<url::Url>()) { let _ = w.navigate(nu); }
                });
                false
            }
            "https" => {
                // "Always open through Tor": stop BEFORE anything is requested, so the site never sees the real address.
                if !is_tor && crate::tor_site(u.as_str()) {
                    let _ = app_nav.emit_to("chrome", "tor-needed", serde_json::json!({ "tab": lbl_nav, "url": u.as_str() }));
                    return false;
                }
                if crate::focus_blocks(u.as_str()) {
                    let _ = app_nav.emit_to("chrome", "focus-blocked", serde_json::json!({ "tab": lbl_nav, "url": u.as_str() }));
                    return false;
                }
                if crate::danger::listed(u.as_str()) {
                    let _ = app_nav.emit_to("chrome", "danger-site", serde_json::json!({ "tab": lbl_nav, "url": u.as_str(), "host": u.host_str() }));
                    return false;
                }
                if is_tor { crate::tor::visit(u.host_str().unwrap_or("")); }
                if b_nav.check_request(u.as_str(), u.as_str(), "document") { return false; }
                // Popup / redirect ads: a page (or its video player) sending the whole tab to an ad network.
                let from = cur_page.lock().clone();
                let host = |s: &str| url::Url::parse(s).ok().and_then(|x| x.host_str().map(|h| h.trim_start_matches("www.").to_string())).unwrap_or_default();
                if !from.is_empty() && host(&from) != host(u.as_str()) && b_nav.check_request(u.as_str(), &from, "popup") {
                    let _ = app_nav.emit_to("chrome", "popup-blocked", serde_json::json!({ "tab": lbl_nav, "url": u.as_str() }));
                    return false;
                }
                *cur_page.lock() = u.as_str().to_string();
                true
            }
            // Scheme allowlist (R-55): everything else (file:, javascript:, intent:, tauri:, asset:, ipc:, custom app
            // schemes) is refused so a web page can never steer a tab into local files or the app's own origin.
            "about" | "blob" | "data" => true,
            "chrome-extension" => u.host_str().map(|id| crate::extensions::installed(&app_nav, id)).unwrap_or(false),
            _ => false,
        })
        .on_page_load(move |wv, p| {
            if matches!(p.event(), PageLoadEvent::Started) {
                let l = wv.label().to_string();
                b_load.counts.lock().insert(l.clone(), 0);
                let _ = wv.app_handle().emit("blocked", serde_json::json!({ "tab": l, "count": 0 }));
                let _ = wv.eval(&crate::page_start_js(p.url().as_str()));
            } else {
                if crate::dark_for(p.url().as_str()) { let _ = wv.eval(&format!("{};__hushPage.dark(true);", crate::PAGE_JS)); }
                // A page that finished loading inside a split half: fill its video / set its sound again.
                if SPLIT_PANES.lock().iter().any(|l| l == wv.label()) { apply_split(wv.app_handle()); }
            }
            // R-31: tell the chrome UI where this tab actually is (redirects, link clicks, back/forward).
            let ev = if matches!(p.event(), PageLoadEvent::Started) { "started" } else { upgrade_reset.lock().clear(); "finished" };
            let _ = wv.app_handle().emit_to("chrome", "tab-url",
                serde_json::json!({ "tab": wv.label(), "url": p.url().as_str(), "state": ev }));
        })
        .on_download(move |_wv, ev| on_download(&app_dl, &lbl_dl, ev))
        // Private tabs: in-memory profile, nothing written to disk, gone when the tab closes.
        .incognito(private)
        .browser_extensions_enabled(true)   // must be the same for every view of this engine; private tabs just don't load any (below)
        // All frames: streaming sites embed other sites' players; the popup guard and the split-screen media helper
        // must run inside those player frames too.
        .initialization_script_for_all_frames(include_str!("harden.js"))
        // Frames too: a page could otherwise open an empty frame and read there what is hidden from it in the page itself.
        .initialization_script_for_all_frames(&crate::scriptlets_init_js(private))
        // Tor tabs look identical to every other Tor user (UTC, letterboxing, fonts, hardware).
        .initialization_script_for_all_frames(&format!("var __HUSH_UNIFORM={};{}", if tor.is_some() { "'tor'" } else { "''" }, crate::UNIFORM_JS));
    // An extension sees every page it runs on, so it stays out of private tabs (Tor tabs have extensions switched off).
    let builder = if private { builder } else { builder.extensions_path(crate::extensions::dir(&app)) };
    let builder = match tor {
        Some(port) => builder
            .proxy_url(format!("socks5://127.0.0.1:{port}").parse().map_err(|e: url::ParseError| e.to_string())?)
            .data_directory(app.path().app_data_dir().map_err(|e| e.to_string())?.join("tor-profile"))
            .additional_browser_args(&tor_args(port))
            .browser_extensions_enabled(false)
            .on_permission_request(|_, _| tauri::webview::PermissionResponse::Deny)
            .initialization_script_for_all_frames("(()=>{for(const k of ['RTCPeerConnection','webkitRTCPeerConnection','RTCDataChannel','WebTransport','PublicKeyCredential','AuthenticatorResponse'])try{delete window[k];Object.defineProperty(window,k,{value:undefined})}catch(e){}try{Object.defineProperty(Navigator.prototype,'credentials',{get(){return undefined},configurable:false})}catch(e){}})();"),
        None => { let sp = SPACE.lock().clone();
            if !sp.is_empty() && !private { builder.data_directory(app.path().app_data_dir().map_err(|e| e.to_string())?.join("spaces").join(sp)).additional_browser_args(args()) }
            else { builder.additional_browser_args(args()) } }
    };
    #[cfg(feature = "new-window-api")]
    let builder = builder.on_new_window(|_url, _features| tauri::webview::NewWindowResponse::Deny);

    let (x, y, w, h) = if peek { peek_rect(&win) } else { content_rect(&win) };
    win.add_child(builder, LogicalPosition::new(x, y), LogicalSize::new(w, h)).map_err(|e| e.to_string())?;

    #[cfg(windows)]
    if let Some(w) = app.get_webview(&label) {
        crate::intercept_win::install(&w, st.blocker.clone(), is_tor);
        crate::intercept_win::install_shortcuts(&w);
        crate::intercept_win::install_extras(&w);
        crate::intercept_win::quiet(&w, is_tor);
    }
    if peek {
        #[cfg(windows)]
        if let Some(w) = app.get_webview(&label) { crate::intercept_win::raise(&w); }
        return Ok(label);
    }
    raise_rail(&app);
    st.tabs.lock().push(label.clone());
    show_only(&app, &label);
    Ok(label)
}

#[tauri::command] pub async fn switch_tab(app: AppHandle, label: String) { show_only(&app, &label); }

/// Closes a tab; if it was the active one, shows the last remaining tab. Returns the new active label (None = no tabs).
#[tauri::command]
pub async fn close_tab(app: AppHandle, label: String) -> Option<String> {
    if let Some(w) = app.get_webview(&label) { let _ = w.close(); }
    let st = app.state::<AppState>();
    st.tabs.lock().retain(|t| t != &label);
    st.blocker.counts.lock().remove(&label);
    { let mut sp = st.split.lock(); if sp.as_deref() == Some(label.as_str()) { *sp = None; SPLIT_MORE.lock().clear(); } }
    SPLIT_MORE.lock().retain(|l| l != &label);
    let was_active = st.active.lock().as_deref() == Some(label.as_str());
    if was_active {
        let next = st.tabs.lock().last().cloned();
        match &next { Some(n) => show_only(&app, n), None => *st.active.lock() = None }
        return next;
    }
    let current = st.active.lock().clone();
    current
}

#[tauri::command]
pub async fn navigate(app: AppHandle, input: String) {
    let l = app.state::<AppState>().active.lock().clone();
    if let (Some(w), Ok(u)) = (l.and_then(|l| app.get_webview(&l)), resolve_app(&app, &input).parse()) { let _ = w.navigate(u); }
}

#[tauri::command]
pub async fn nav(app: AppHandle, action: String) {
    let l = app.state::<AppState>().active.lock().clone();
    if let Some(w) = l.and_then(|l| app.get_webview(&l)) {
        let _ = w.eval(match action.as_str() { "back" => "history.back()", "fwd" => "history.forward()", _ => "location.reload()" });
    }
}

#[tauri::command]
pub async fn clear_data(app: AppHandle) {
    // Hush's own data lives in the main profile too: ui/keep.js carries it across this wipe.
    for (_, w) in app.webviews() { let _ = w.clear_all_browsing_data(); }
    // Workspaces with their own sign-ins that aren't open now, and the Tor profile: delete their folders. One in use keeps its lock file, so skip it
    // (it was cleared through its open tab above).
    if let Ok(base) = app.path().app_data_dir() {
        let mut dirs = vec![base.join("tor-profile")];
        if let Ok(rd) = std::fs::read_dir(base.join("spaces")) { dirs.extend(rd.flatten().map(|e| e.path())); }
        for d in dirs { let lock = d.join("EBWebView").join("lockfile"); if d.is_dir() && (!lock.exists() || std::fs::remove_file(&lock).is_ok()) { let _ = std::fs::remove_dir_all(&d); } }
    }
}

/// Start the element picker in the active tab (R-41, desktop).
#[tauri::command]
pub async fn start_picker(app: AppHandle, mode: Option<String>) {
    let l = app.state::<AppState>().active.lock().clone();
    let pre = if mode.as_deref() == Some("watch") { "window.__hushPickMode=\"watch\";" } else { "" };
    if let Some(w) = l.and_then(|l| app.get_webview(&l)) { *PICKING.lock() = Some((w.label().to_string(), std::time::Instant::now())); let _ = w.eval(&format!("{pre}{}", include_str!("picker.js"))); }
}

/// A message arrived while Hush isn't in front: flash the taskbar button (the in-app banner shows the message).
// ---------- Keep running in the tray, so Murmur calls and messages arrive after the window is closed ----------
static KEEP: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
const TRAY: &str = "hush";

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_window("main") { let _ = w.show(); let _ = w.unminimize(); let _ = w.set_focus(); }
}
#[tauri::command]
pub fn keep_running(app: AppHandle, on: bool) -> Result<(), String> {
    use std::sync::atomic::Ordering::SeqCst;
    if !on { KEEP.store(false, SeqCst); let _ = app.remove_tray_by_id(TRAY); return Ok(()); }
    if app.tray_by_id(TRAY).is_none() {
        use tauri::{menu::{Menu, MenuItem}, tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent}};
        let open = MenuItem::with_id(&app, "open", "Open Hush", true, None::<&str>).map_err(|e| e.to_string())?;
        let quit = MenuItem::with_id(&app, "quit", "Quit Hush", true, None::<&str>).map_err(|e| e.to_string())?;
        let menu = Menu::with_items(&app, &[&open, &quit]).map_err(|e| e.to_string())?;
        TrayIconBuilder::with_id(TRAY).tooltip("Hush").icon(app.default_window_icon().ok_or("no icon")?.clone()).menu(&menu).show_menu_on_left_click(false)
            .on_menu_event(|a, e| match e.id().as_ref() { "open" => show_main(a), "quit" => a.exit(0), _ => {} })
            .on_tray_icon_event(|t, e| { if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e { show_main(t.app_handle()); } })
            .build(&app).map_err(|e| e.to_string())?;
    }
    KEEP.store(true, SeqCst);
    Ok(())
}

#[tauri::command]
pub fn attention(app: AppHandle) { if let Some(w) = app.get_window("main") { if !w.is_visible().unwrap_or(true) { show_main(&app); } if !w.is_focused().unwrap_or(true) { let _ = w.request_user_attention(Some(tauri::UserAttentionType::Informational)); } } }

/// Private, Tor, Vault and Murmur screens stay out of screenshots, screen recordings and Windows Recall (the window is simply left out of the picture).
#[tauri::command]
pub fn shield(app: AppHandle, on: bool) { if let Some(w) = app.get_window("main") { let _ = w.set_content_protected(on); } }
