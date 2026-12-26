//! Hush entry point. Desktop = multiwebview (desktop.rs). Mobile = native tab plugin (mobile.rs).
//! Shared commands (settings, bookmarks, filters, lists, export/import) live here.
mod blocker;
mod store;
mod seal;
mod danger;
#[cfg(unix)] mod tor_net;
#[cfg(desktop)] mod desktop;
#[cfg(desktop)] mod extensions;
#[cfg(mobile)] mod mobile;
#[cfg(windows)] mod intercept_win;
#[cfg(target_os = "android")] mod android_jni;
#[cfg(target_os = "ios")] mod ios_ffi;
#[cfg(mobile)] mod tabs_plugin;
mod tor;
mod msgnet;

/// Change watch: fetch a page and read the text of one element (CSS selector). None = not found.
/// Goes through Tor when it was set up in a Tor tab, while Tor mode is on, or when the site is on the "always use Tor" list.
#[tauri::command]
async fn watch_check(app: AppHandle, url: String, sel: String, tor: Option<bool>) -> Result<Option<String>, String> {
    if public_https_host(&url).is_none() { return Err("only public https websites".into()); }
    let body = if tor.unwrap_or(false) || tor_site(&url) {
        let (st, b) = msgnet::https(&app, "GET", &url, &[], &[], 3 << 20).await?;
        if !(200..300).contains(&st) { return Err(format!("the site answered {st}")); }
        String::from_utf8_lossy(&b).into_owned()
    } else {
        tauri::async_runtime::spawn_blocking(move || fetch_public(&url, "text/html", 3 << 20)).await.map_err(|e| e.to_string())??
    };
    tauri::async_runtime::spawn_blocking(move || {
        let doc = scraper::Html::parse_document(&body);
        let s = scraper::Selector::parse(&sel).map_err(|_| "bad selector".to_string())?;
        Ok(doc.select(&s).next().map(|e| e.text().collect::<Vec<_>>().join(" ").split_whitespace().collect::<Vec<_>>().join(" ").chars().take(300).collect()))
    }).await.map_err(|e| e.to_string())?
}

use blocker::Blocker;
use parking_lot::Mutex;
use serde_json::{json, Value};
use std::sync::{atomic::{AtomicUsize, Ordering}, Arc, LazyLock, OnceLock};
use tauri::{AppHandle, Manager};

/// Global handle for FFI/JNI callers (Android JNI, iOS C ABI). Same Arc as AppState.blocker.
pub static BLOCKER: OnceLock<Arc<Blocker>> = OnceLock::new();

pub struct AppState {
    pub blocker: Arc<Blocker>,
    pub tabs: Mutex<Vec<String>>,
    pub active: Mutex<Option<String>>,
    pub next_id: AtomicUsize,
    pub store: Mutex<store::Store>,
    /// Space the chrome UI reserves around the page, in logical px: [top, right, bottom, left]. Set by `set_layout`.
    pub layout: Mutex<[f64; 4]>,
    /// True while a chrome panel (settings, downloads) covers the page area: tabs stay hidden.
    pub panel_open: std::sync::atomic::AtomicBool,
    /// Files Hush itself downloaded this session; only these may be opened/revealed from the UI.
    pub downloads: Mutex<Vec<std::path::PathBuf>>,
    /// Desktop split view: the tab shown on the right half (None = no split).
    pub split: Mutex<Option<String>>,
    /// Opt-in history (empty unless the user turned it on).
    pub history: Mutex<Vec<store::Hist>>,
    /// Desktop Peek: the floating preview webview, if one is open.
    pub peek: Mutex<Option<String>>,
}

// ---------- page tools (dark mode, reader, find): one script for every platform ----------
pub const PAGE_JS: &str = include_str!("page.js");
/// uBlock Origin scriptlets + rules (YouTube, anti-adblock), built by tools/build-scriptlets.mjs. Runs at document start.
pub const SCRIPTLETS_JS: &str = include_str!("../lists/scriptlets.js");
pub const FARBLE_JS: &str = include_str!("farble.js");
/// Per-session secret for fingerprint randomization: a new value every time Hush starts (like Brave's default).
static FP_SECRET: LazyLock<String> = LazyLock::new(|| seal::hex(&seal::random32()[..8]));
/// Document-start script for a new tab: fingerprint protection, then uBlock scriptlets.
/// Both are skipped on sites the user excluded (shield off, or fingerprint protection off for that site).
///
/// Everything sits inside { blocks }: at the top level a page could read these names. It could then follow you from site to site by the secret,
/// or see which sites you switched the shield off for. `fresh`: private and Tor tabs get a secret of their own, so what they look like can't be tied to your normal tabs.
pub fn scriptlets_init_js(fresh: bool) -> String {
    let off = BLOCKER.get().map(|b| b.allow_sites.read().clone()).unwrap_or_default();
    let p = PAGE_PREFS.read();
    let fp = if p.fp_on {
        let fp_off: Vec<&String> = p.fp_off.iter().chain(off.iter()).collect();
        let secret = if fresh { seal::hex(&seal::random32()[..8]) } else { FP_SECRET.clone() };
        format!("{{const __HUSH_FP={};\n{}\n}}\n", json!({ "secret": secret, "off": fp_off }), FARBLE_JS)
    } else { String::new() };
    let tools = format!("{{const __HUSH_TOOLS={};\n{}\n}}\n", json!({ "clean": p.clean, "video": p.video, "gestures": p.gestures, "wheel": p.wheel, "quality": p.quality }), include_str!("tools.js"));
    let sec = if p.sec != "standard" { "try{delete window.WebAssembly}catch(e){}\n" } else { "" };
    format!("{sec}{fp}{tools}{{const __HUSH_OFF={};\n{}\n}}", serde_json::to_string(&off).unwrap_or("[]".into()), SCRIPTLETS_JS)
}
/// What every page gets when it starts loading; readable from JNI threads without the AppHandle.
#[derive(Default)]
pub struct PagePrefs { pub dark: bool, pub site_dark: std::collections::BTreeMap<String, bool>,
    pub boosts: std::collections::BTreeMap<String, store::Boost>,
    /// Fingerprint protection on/off, and sites where it's turned off.
    pub fp_on: bool, pub fp_off: Vec<String>,
    /// Page tools: link cleaner, video controls, mouse gestures (desktop).
    pub clean: bool, pub video: bool, pub gestures: bool, pub wheel: Vec<String>, pub quality: String,
    /// Security level: "standard" | "safer" (no JS on http, no WebAssembly) | "safest" (no JS except allowed sites).
    pub sec: String, pub js_allow: Vec<String>,
    /// Sites that must only ever be opened through Tor.
    pub tor_sites: Vec<String> }
pub static PAGE_PREFS: LazyLock<parking_lot::RwLock<PagePrefs>> = LazyLock::new(Default::default);
fn refresh_page_prefs(s: &store::Store) {
    let mut p = PAGE_PREFS.write();
    p.dark = s.settings.ui.get("force_dark").map(|v| v == "true").unwrap_or(false);
    p.site_dark = s.site_dark.clone();
    p.boosts = s.site_boost.clone();
    p.fp_on = s.settings.ui.get("fp").map(|v| v != "off").unwrap_or(true);
    let on = |k: &str, d: bool| s.settings.ui.get(k).map(|v| v == "on").unwrap_or(d);
    p.clean = on("clean_links", true); p.video = on("video_bar", true); p.gestures = on("gestures", true);
    p.quality = s.settings.ui.get("video_quality").filter(|v| matches!(v.as_str(), "2160" | "1440" | "1080" | "720" | "480" | "auto")).cloned().unwrap_or_else(|| "1080".into());
    p.wheel = s.settings.ui.get("wheel").map(|v| v.as_str()).unwrap_or("back,forward,reload,newtab,closetab,screenshot").split(',')
        .filter(|x| !x.is_empty() && x.len() < 16 && x.chars().all(|c| c.is_ascii_lowercase())).take(8).map(str::to_string).collect();
    p.fp_off = s.settings.ui.get("fp_off").map(|v| v.split(',').map(|x| x.trim().to_lowercase()).filter(|x| !x.is_empty()).collect()).unwrap_or_default();
    danger::ON.store(s.settings.ui.get("danger").map(|v| v != "off").unwrap_or(true), std::sync::atomic::Ordering::SeqCst);
    p.sec = s.settings.ui.get("sec_level").filter(|v| matches!(v.as_str(), "safer" | "safest")).cloned().unwrap_or_else(|| "standard".into());
    p.js_allow = s.settings.ui.get("js_allow").map(|v| v.split(',').map(|x| x.trim().trim_start_matches("www.").to_lowercase()).filter(|x| !x.is_empty()).collect()).unwrap_or_default();
    p.tor_sites = s.settings.ui.get("tor_sites").map(|v| v.split(',').map(|x| x.trim().trim_start_matches("www.").to_lowercase()).filter(|x| !x.is_empty()).collect()).unwrap_or_default();
    let until = s.settings.ui.get("focus_until").and_then(|v| v.parse().ok()).unwrap_or(0);
    let sites = s.settings.ui.get("focus_sites").map(|v| v.split(',').map(|x| x.trim().trim_start_matches("www.").to_lowercase()).filter(|x| !x.is_empty()).collect()).unwrap_or_default();
    *FOCUS.write() = (until, sites);
}
/// Downloaded photos: remove the hidden location / camera / owner data (JPEG APP1 Exif+XMP, APP13; PNG eXIf/tEXt/iTXt/zTXt).
/// The picture itself is untouched. Anything that doesn't parse cleanly is left exactly as it was.
pub fn strip_photo_meta(path: &std::path::Path) {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let Ok(md) = std::fs::metadata(path) else { return }; if md.len() > 60_000_000 { return; }
    let Ok(b) = std::fs::read(path) else { return };
    let out = match ext.as_str() { "jpg" | "jpeg" => strip_jpeg(&b), "png" => strip_png(&b), _ => None };
    if let Some(o) = out { if o.len() < b.len() { let _ = std::fs::write(path, o); } }
}
pub fn strip_jpeg(b: &[u8]) -> Option<Vec<u8>> {
    if b.len() < 4 || b[0] != 0xFF || b[1] != 0xD8 { return None; }
    let mut o = vec![0xFF, 0xD8]; let mut i = 2;
    while i + 4 <= b.len() {
        if b[i] != 0xFF { return None; }
        let m = b[i + 1];
        if m == 0xDA { o.extend_from_slice(&b[i..]); return Some(o); }          // start of image data: copy the rest
        let len = u16::from_be_bytes([b[i + 2], b[i + 3]]) as usize; if len < 2 || i + 2 + len > b.len() { return None; }
        let seg = &b[i..i + 2 + len];
        let drop = m == 0xE1 || m == 0xED || m == 0xFE;                            // APP1 (Exif/XMP), APP13 (IPTC), comments
        if !drop { o.extend_from_slice(seg); }
        i += 2 + len;
    }
    None
}
pub fn strip_png(b: &[u8]) -> Option<Vec<u8>> {
    const SIG: [u8; 8] = [137, 80, 78, 71, 13, 10, 26, 10];
    if b.len() < 8 || b[..8] != SIG { return None; }
    let mut o = SIG.to_vec(); let mut i = 8;
    while i + 12 <= b.len() {
        let len = u32::from_be_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]]) as usize; let end = i + 12 + len; if end > b.len() { return None; }
        let ty = &b[i + 4..i + 8];
        if !matches!(ty, b"eXIf" | b"tEXt" | b"iTXt" | b"zTXt" | b"tIME") { o.extend_from_slice(&b[i..end]); }
        if ty == b"IEND" { return Some(o); }
        i = end;
    }
    None
}
#[cfg(test)]
mod meta_tests { use super::*;
    #[test] fn jpeg_exif_removed() {
        let mut j = vec![0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 1, 2, 0xFF, 0xE1, 0, 8, b'E', b'x', b'i', b'f', 0, 0, 0xFF, 0xDA, 0, 2, 9, 9, 0xFF, 0xD9];
        let o = strip_jpeg(&j).unwrap(); assert!(!o.windows(4).any(|w| w == b"Exif")); assert!(o.ends_with(&[0xFF, 0xDA, 0, 2, 9, 9, 0xFF, 0xD9])); assert!(o.starts_with(&[0xFF, 0xD8, 0xFF, 0xE0])); j.truncate(5); assert!(strip_jpeg(&j).is_none());
    } }
/// Security levels: may this page run JavaScript?
pub fn js_allowed(url: &str) -> bool {
    let p = PAGE_PREFS.read();
    if p.sec == "standard" { return true; }
    let Ok(u) = url::Url::parse(url) else { return true };
    if !matches!(u.scheme(), "http" | "https") { return true; }
    let host = u.host_str().unwrap_or("").trim_start_matches("www.").to_lowercase();
    if p.js_allow.iter().any(|a| host == *a || host.ends_with(&format!(".{a}"))) { return true; }
    match p.sec.as_str() { "safer" => u.scheme() == "https", _ => false }
}
/// Focus mode: (until unix-seconds, sites). Document loads on those sites are replaced by a "focus" page.
pub static FOCUS: LazyLock<parking_lot::RwLock<(u64, Vec<String>)>> = LazyLock::new(Default::default);
/// Is this page on the "Always open through Tor" list?
pub fn tor_site(url: &str) -> bool { host_listed(url, &PAGE_PREFS.read().tor_sites) }
pub fn host_listed(url: &str, list: &[String]) -> bool {
    if list.is_empty() { return false; }
    let Some(h) = url::Url::parse(url).ok().and_then(|u| u.host_str().map(|h| h.trim_start_matches("www.").to_ascii_lowercase())) else { return false };
    list.iter().any(|s| h == *s || h.strip_suffix(s.as_str()).map(|p| p.ends_with('.')).unwrap_or(false))
}
pub fn focus_blocks(url: &str) -> bool {
    let f = FOCUS.read();
    if f.0 <= now_secs() || f.1.is_empty() { return false; }
    let host = url::Url::parse(url).ok().and_then(|u| u.host_str().map(str::to_string)).unwrap_or_default();
    f.1.iter().any(|s| host == *s || host.ends_with(&format!(".{s}")))
}
pub fn dark_for(url: &str) -> bool {
    let host = url::Url::parse(url).ok().and_then(|u| u.host_str().map(str::to_string)).unwrap_or_default();
    let p = PAGE_PREFS.read();
    p.site_dark.get(&host).copied().unwrap_or(p.dark)
}
/// Cosmetic filtering + (if on for this site) force-dark, as one script to run at page start.
pub fn page_start_js(url: &str) -> String {
    let mut js = BLOCKER.get().map(|b| b.cosmetic_js(url)).unwrap_or_default();
    if dark_for(url) { js.push_str(PAGE_JS); js.push_str(";__hushPage.dark(true);"); }
    js.push_str(&boost_js(url));
    js
}
/// Boosts: per-site look changes the user made (font, size, sepia, hidden images, own CSS), applied as one style element.
pub fn boost_js(url: &str) -> String {
    let host = url::Url::parse(url).ok().and_then(|u| u.host_str().map(|h| h.trim_start_matches("www.").to_string())).unwrap_or_default();
    let p = PAGE_PREFS.read();
    let Some(b) = p.boosts.get(&host) else { return String::new() };
    let mut css = String::new();
    match b.font.as_str() {
        "serif" => css.push_str("body,body *:not(code):not(pre):not(kbd):not(i[class]):not(span[class*=icon]){font-family:Georgia,\"Times New Roman\",serif!important}"),
        "sans" => css.push_str("body,body *:not(code):not(pre):not(kbd):not(i[class]):not(span[class*=icon]){font-family:system-ui,\"Segoe UI\",Roboto,Arial,sans-serif!important}"),
        "mono" => css.push_str("body,body *:not(i[class]):not(span[class*=icon]){font-family:ui-monospace,Consolas,monospace!important}"),
        "readable" => css.push_str("body,body *:not(code):not(pre):not(i[class]):not(span[class*=icon]){font-family:Verdana,Tahoma,sans-serif!important;letter-spacing:.02em!important;line-height:1.6!important}"),
        _ => {}
    }
    if b.scale != 100 && (50..=200).contains(&b.scale) { css.push_str(&format!("html{{zoom:{}%}}", b.scale)); }
    match b.tone.as_str() { "sepia" => css.push_str("html{filter:sepia(.4) brightness(.98)!important}"), "gray" => css.push_str("html{filter:grayscale(1)!important}"), "contrast" => css.push_str("html{filter:contrast(1.25)!important}"), _ => {} }
    if b.hide_images { css.push_str("img,picture,svg image,video:not([controls]){visibility:hidden!important}"); }
    css.push_str(&b.css);
    if css.is_empty() { return String::new(); }
    format!(";(()=>{{const s=document.createElement('style');s.id='hush-boost';s.textContent={};(document.head||document.documentElement).appendChild(s)}})();",
        serde_json::to_string(&css).unwrap_or("''".into()))
}
/// Only these named actions can be run in a page; `arg` is JSON-encoded, so it can't break out of the string.
/// What the assistant reads from a page: title + main text, at most 24k characters.
pub const PAGE_TEXT_JS: &str = "(()=>{const m=document.querySelector('article,main,[role=main]')||document.body;return (document.title+'\\n\\n'+(m?m.innerText:'')).replace(/\\n{3,}/g,'\\n\\n').slice(0,24000)})()";
/// Fingerprint protection page script (see uniform.js).
pub const UNIFORM_JS: &str = include_str!("uniform.js");
#[cfg(test)]
mod sec_tests { use super::*;
    #[test] fn dump_page_script() {   // tests/hostile.py loads this in a real page and checks what the page can see
        BLOCKER.get_or_init(|| Arc::new(Blocker::from_lists(&[], &[]))).allow_sites.write().push("my-secret-site.example".into()); PAGE_PREFS.write().fp_on = true;
        let js = scriptlets_init_js(false); assert!(js.contains(&*FP_SECRET)); assert!(js.contains("{const __HUSH_FP=") && !js.contains("\nconst __HUSH") && js.contains("\n{const __HUSH_OFF=") && !js.contains("window.__hushOff")); assert!(!scriptlets_init_js(true).contains(&*FP_SECRET));
        if let Ok(p) = std::env::var("HUSH_DUMP") { std::fs::write(p, js).unwrap(); }
    }
    #[test] fn security_levels() {
        PAGE_PREFS.write().sec = "safest".into(); PAGE_PREFS.write().js_allow = vec!["example.com".into()];
        assert!(!js_allowed("https://news.site/")); assert!(js_allowed("https://www.example.com/a")); assert!(js_allowed("https://app.example.com/"));
        PAGE_PREFS.write().sec = "safer".into(); assert!(js_allowed("https://x.org/")); assert!(!js_allowed("http://x.org/"));
        PAGE_PREFS.write().sec = "standard".into(); assert!(js_allowed("http://x.org/"));
    } }
/// Fixed read-only questions the chrome may ask the active page (answer comes back as text).
pub fn page_query_js(q: &str) -> Option<String> {
    match q { "text" => Some(PAGE_TEXT_JS.to_string()), "forms" => Some(format!("{PAGE_JS};__hushPage.forms()")), "policy" => Some(format!("{PAGE_JS};__hushPage.policy()")),
        "scroll" => Some("(()=>{const m=document.documentElement.scrollHeight-innerHeight;return String(m>0?Math.round(scrollY/m*1000)/1000:0)})()".to_string()), _ => None }
}
pub fn page_action_js(action: &str, arg: &str) -> Result<String, String> {
    let a = serde_json::to_string(arg).map_err(|e| e.to_string())?;
    let call = match action {
        "dark-on" => "__hushPage.dark(true)".to_string(),
        "audio-only" => "window.__hushAO&&window.__hushAO(!window.__hushAOon)".to_string(),
        "media-pause" => "document.querySelectorAll('video,audio').forEach(v=>v.pause())".to_string(),
        "media-play" => "(document.querySelector('video')||document.querySelector('audio')||{play(){}}).play()".to_string(),
        // Watch Together: jump to a time / skip by seconds (arg is a JSON string; `+` turns it into a number or NaN).
        "media-seek" => format!("(()=>{{const v=document.querySelector('video')||document.querySelector('audio');const t=+{a};if(v&&isFinite(t))v.currentTime=Math.max(0,t)}})()"),
        "media-skip" => format!("(()=>{{const v=document.querySelector('video')||document.querySelector('audio');const t=+{a};if(v&&isFinite(t))v.currentTime=Math.max(0,v.currentTime+t)}})()"),
        "wheel" => "window.__hushWheel&&__hushWheel()".to_string(),
        "scroll-top" => "scrollTo({top:0,behavior:'smooth'})".to_string(),
        "scroll-bottom" => "scrollTo({top:document.documentElement.scrollHeight,behavior:'smooth'})".to_string(),
        "dark-off" => "__hushPage.dark(false)".to_string(),
        "reader" => "__hushPage.reader()".to_string(),
        // Rooms: scroll to a fraction (0..1) of the page. `+` turns the JSON text into a number (NaN is ignored).
        "scroll-frac" => format!("(()=>{{const f=+{a};if(isFinite(f)){{const m=document.documentElement.scrollHeight-innerHeight;scrollTo({{top:Math.max(0,Math.min(1,f))*Math.max(0,m),behavior:'smooth'}})}}}})()"),
        // Password vault: fill the login form. `arg` is JSON text {"u":..,"p":..}; it is parsed in the page, never run as code.
        "fill" => format!("__hushPage.fill(JSON.parse({a}))"),
        "find" => format!("__hushPage.find({a},false)"),
        "find-prev" => format!("__hushPage.find({a},true)"),
        "find-back" => format!("__hushPage.find({a},true)"),
        "find-clear" => "__hushPage.find('',false)".to_string(),
        "print" => "print()".to_string(),
        "listen-start" => format!("__hushPage.listen('start',{a})"),
        "listen-rate" => format!("__hushPage.listen('rate',{a})"),
        "listen-pause" | "listen-resume" | "listen-stop" | "listen-next" | "listen-prev" => format!("__hushPage.listen('{}')", &action[7..]),
        _ => return Err("unknown page action".into()),
    };
    Ok(format!("{PAGE_JS};{call};"))
}
fn now_secs() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }
/// Move session counts into the saved totals (called when the UI asks for stats).
fn flush_stats(app: &AppHandle) -> store::Stats {
    let st = app.state::<AppState>();
    let n = st.blocker.total.swap(0, Ordering::Relaxed);
    let mut s = st.store.lock();
    let wk = now_secs() / 604_800;
    if s.stats.week_id != wk { s.stats.week_id = wk; s.stats.week = 0; }
    if n > 0 { s.stats.total += n; s.stats.week += n; store::save(app, &s); }
    s.stats.clone()
}

/// Bundled lists (run tools/fetch-lists.sh to fill them with real lists). The cookie list hides consent banners.
pub fn load_lists() -> Vec<String> {
    vec![include_str!("../lists/easylist.txt").into(), include_str!("../lists/easyprivacy.txt").into(),
         include_str!("../lists/easylist-cookie.txt").into(),
         // uBlock Origin lists (GPLv3): YouTube / anti-adblock network + element rules. Their +js() scriptlets run via SCRIPTLETS_JS.
         include_str!("../lists/ubo-filters.txt").into(), include_str!("../lists/ubo-quick-fixes.txt").into(), include_str!("../lists/hush-extras.txt").into()]
}
/// Hush's own rules (Discord join pop-ups). Added even when the other lists are replaced by a downloaded update.
const EXTRAS: &str = include_str!("../lists/hush-extras.txt");
fn lists_for(app: &AppHandle) -> Vec<String> { let mut v = store::lists_override(app).unwrap_or_else(load_lists); if !v.iter().any(|l| l.contains("Hush extras")) { v.push(EXTRAS.into()); } v }

/// Rebuild the engine from lists + custom filters (hot swap; allow list is kept).
pub fn rebuild(app: &AppHandle) {
    let st = app.state::<AppState>();
    let custom = st.store.lock().custom_filters.clone();
    st.blocker.reload(&lists_for(app), &custom);
}
/// Load persisted data and build the real engine. Called first thing in each platform's setup().
pub fn init_state(app: &AppHandle) {
    let st = app.state::<AppState>();
    #[cfg(desktop)] seal::init(app);
    let s = store::load(app);
    *st.blocker.allow_sites.write() = s.allow_sites.clone();
    refresh_page_prefs(&s);
    *st.history.lock() = store::load_history(app);
    *st.store.lock() = s;
    danger::start(app.clone());
    // Parsing the full filter lists takes seconds (much longer in debug builds / on phones). On mobile, do it
    // off the main thread so the app can start; pages load unfiltered for those first seconds.
    // TODO(R-61): load a serialized engine instead of parsing text at startup.
    #[cfg(mobile)] { let h = app.clone(); std::thread::spawn(move || rebuild(&h)); }
    #[cfg(desktop)] rebuild(app);
}

/// Address-bar input -> URL. HTTPS-first; searches use the chosen engine. (Mirror in ui/mobile.html resolve().)
/// Search shortcuts ("bangs"): "!w hush" searches Wikipedia. Users add their own as `key=https://…%s` in Settings.
const BANGS: &[(&str, &str)] = &[
    ("w", "https://en.wikipedia.org/w/index.php?search=%s"), ("yt", "https://www.youtube.com/results?search_query=%s"),
    ("a", "https://www.amazon.com/s?k=%s"), ("g", "https://www.google.com/search?q=%s"), ("ddg", "https://duckduckgo.com/?q=%s"),
    ("b", "https://search.brave.com/search?q=%s"), ("gh", "https://github.com/search?q=%s"), ("r", "https://www.reddit.com/search/?q=%s"),
    ("m", "https://www.openstreetmap.org/search?query=%s"), ("i", "https://duckduckgo.com/?q=%s&ia=images&iax=images"),
    ("n", "https://duckduckgo.com/?q=%s&ia=news&iar=news"), ("imdb", "https://www.imdb.com/find/?q=%s"),
    ("so", "https://stackoverflow.com/search?q=%s"), ("wa", "https://www.wolframalpha.com/input?i=%s"),
    ("hf", "https://hyperfeast.com"), ("e", "https://www.ebay.com/sch/i.html?_nkw=%s"), ("maps", "https://www.google.com/maps/search/%s"),
];
pub fn bang(s: &store::Settings, t: &str) -> Option<String> {
    let words: Vec<&str> = t.split_whitespace().collect();
    let pos = words.iter().position(|w| w.starts_with('!') && w.len() > 1)?;
    let word = &words[pos][1..];
    let custom = s.ui.get("bangs").cloned().unwrap_or_default();
    let find = |k: &str| -> Option<String> { custom.split('|').filter_map(|x| x.split_once('=')).find(|(ck, v)| ck.trim().eq_ignore_ascii_case(k) && v.trim().starts_with("https://"))
        .map(|(_, v)| v.trim().to_string()).or_else(|| BANGS.iter().find(|(bk, _)| bk.eq_ignore_ascii_case(k)).map(|(_, v)| v.to_string())) };
    // "!g cats" and also "!gcats": an exact shortcut wins, otherwise the longest shortcut the word starts with.
    let (tpl, glued) = match find(word) { Some(t) => (t, String::new()), None => {
        if !word.is_ascii() { return None; }
        let mut got = None; for n in (1..word.len()).rev() { if let Some(t) = find(&word[..n]) { got = Some((t, word[n..].to_string())); break; } }
        got? } };
    let mut parts: Vec<&str> = Vec::new(); if !glued.is_empty() { parts.push(&glued); }
    parts.extend(words.iter().enumerate().filter(|(i, _)| *i != pos).map(|(_, w)| *w));
    let enc: String = url::form_urlencoded::byte_serialize(parts.join(" ").as_bytes()).collect();
    Some(if tpl.contains("%s") { tpl.replace("%s", &enc) } else { tpl })
}
/// One-word names people type meaning "the actual site" (espn, usatoday). name or name=domain. Anything not listed is searched, so ordinary words are never hijacked.
const SITES: &str = "espn npr=npr.org usatoday cnn bbc=bbc.com nbcnews cbsnews abcnews foxnews msnbc nytimes washingtonpost wsj reuters apnews bloomberg forbes cnbc newsweek politico  \
 axios huffpost buzzfeed vox theverge wired engadget techcrunch arstechnica gizmodo mashable theatlantic newyorker economist ft=ft.com latimes  \
 chicagotribune bostonglobe nypost dailymail=dailymail.co.uk thesun telegraph=telegraph.co.uk theguardian=theguardian.com skynews=news.sky.com  \
 aljazeera dw france24 rt=rt.com cbc ctvnews globalnews smh abc9 foxbusiness thehill rollingstone variety hollywoodreporter deadline tmz eonline  \
 usmagazine vulture pitchfork billboard youtube google gmail facebook instagram twitter x=x.com reddit tiktok snapchat pinterest linkedin tumblr twitch  \
 discord whatsapp telegram netflix hulu disneyplus hbomax=max.com peacocktv paramountplus crunchyroll funimation vimeo dailymotion spotify soundcloud  \
 pandora tidal deezer audible goodreads letterboxd imdb rottentomatoes metacritic fandango atomtickets ticketmaster stubhub seatgeek vividseats  \
 eventbrite amazon ebay etsy walmart bestbuy homedepot lowes ikea wayfair macys nordstrom kohls chewy aliexpress shein temu zappos costco samsclub aldi  \
 kroger safeway publix wegmans heb cvs walgreens riteaid petco petsmart autozone advanceautoparts oreillyauto rei dickssportinggoods academy footlocker  \
 nike adidas puma underarmour lululemon oldnavy bananarepublic jcrew hm zara uniqlo forever21 urbanoutfitters anthropologie sephora ulta  \
 bathandbodyworks victoriassecret apple microsoft github gitlab bitbucket stackoverflow stackexchange medium wikipedia=wikipedia.org  \
 wikimedia=wikimedia.org quora duckduckgo yahoo bing aol protonmail outlook hotmail icloud dropbox zoom slack notion trello asana figma canva adobe  \
 openai=openai.com anthropic=anthropic.com claude=claude.ai chatgpt=chatgpt.com perplexity=perplexity.ai nvidia intel amd samsung sony nintendo  \
 playstation xbox steampowered=store.steampowered.com epicgames roblox minecraft ign gamespot kotaku polygon twitchtv=twitch.tv gog itch humblebundle  \
 ea=ea.com ubisoft blizzard riotgames activision rockstargames nfl nba mlb nhl mls ncaa=ncaa.com wnba ufc wwe pga nascar cbssports nbcsports foxsports  \
 bleacherreport theathletic sportsillustrated golfdigest yardbarker deadspin hyperfeast sportscenter 247sports on3 fanduel draftkings betmgm caesars  \
 pointsbet prizepicks underdogfantasy yahoosports=sports.yahoo.com fantasypros nflfantasy=fantasy.nfl.com basketballreference pro-football-reference  \
 baseball-reference hockey-reference transfermarkt fifa uefa premierleague nhra formula1 motogp indycar paypal venmo cashapp zelle chase wellsfargo  \
 bankofamerica capitalone americanexpress fidelity schwab vanguard robinhood coinbase binance kraken creditkarma nerdwallet investopedia morningstar  \
 marketwatch seekingalpha tradingview finviz yahoofinance=finance.yahoo.com turbotax intuit quickbooks mint ally sofi chime usbank pnc truist  \
 citibank=citi.com regions accuweather wunderground webmd mayoclinic healthline clevelandclinic nih=nih.gov cdc=cdc.gov fda=fda.gov irs=irs.gov  \
 ssa=ssa.gov usps ups fedex dhl dmv=dmv.org usa=usa.gov whitehouse=whitehouse.gov congress=congress.gov supremecourt=supremecourt.gov  \
 usajobs=usajobs.gov studentaid=studentaid.gov medicare=medicare.gov healthcare=healthcare.gov uber lyft doordash grubhub ubereats instacart airbnb  \
 vrbo expedia booking kayak tripadvisor southwest jetblue alaskaair=alaskaair.com aa=aa.com hertz avis enterprise marriott hilton hyatt ihg yelp zillow  \
 redfin realtor trulia apartments=apartments.com craigslist indeed glassdoor ziprecruiter monster autotrader carvana carmax edmunds kbb cargurus tesla  \
 ford toyota honda chevrolet gm=gm.com nissan bmw mercedes audi volkswagen hyundai kia subaru mazda jeep dodge ram lexus acura harley coursera udemy  \
 khanacademy duolingo chegg quizlet grammarly wix squarespace shopify wordpress godaddy namecheap cloudflare vercel netlify heroku digitalocean aws  \
 azure oracle ibm cisco dell hp lenovo asus acer logitech corsair razer garmin fitbit gopro dji sonos bose mcdonalds starbucks chipotle subway wendys  \
 burgerking tacobell kfc dominos pizzahut papajohns dunkindonuts panera chickfila popeyes dennys ihop applebees outback cheesecakefactory olivegarden  \
 allrecipes foodnetwork epicurious seriouseats bonappetit simplyrecipes yummly harvard=harvard.edu mit=mit.edu stanford=stanford.edu yale=yale.edu  \
 princeton=princeton.edu berkeley=berkeley.edu ucla=ucla.edu nyu=nyu.edu columbia=columbia.edu cornell=cornell.edu umich=umich.edu osu=osu.edu  \
 utexas=utexas.edu ufl=ufl.edu fsu=fsu.edu psu=psu.edu usc=usc.edu unc=unc.edu uga=uga.edu lsu=lsu.edu clemson=clemson.edu azlyrics  \
 ultimate-guitar=ultimate-guitar.com unsplash pexels pixabay shutterstock gettyimages flickr imgur giphy tenor 9gag knowyourmeme web.archive  \
 wayback=web.archive.org snopes nbc abc cbs fox cw pbs=pbs.org hgtv tlc nationalgeographic natgeo smithsonianmag scientificamerican sciencemag  \
 nasa=nasa.gov noaa=noaa.gov livescience ancestry 23andme familysearch meetup nextdoor patreon kickstarter gofundme substack onlyfans tmobile verizon  \
 att xfinity comcast spectrum cox mintmobile lastpass 1password bitwarden dashlane nordvpn expressvpn surfshark protonvpn mullvad  \
 torproject=torproject.org eff=eff.org privacyguides=privacyguides.org";
fn site_for(word: &str) -> Option<String> {
    let w = word.to_ascii_lowercase();
    if w.len() < 2 || w.len() > 30 || !w.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') { return None; }
    for e in SITES.split_whitespace() {
        let (name, host) = match e.split_once('=') { Some((n, h)) => (n, h.to_string()), None => (e, format!("{e}.com")) };
        if name == w {
            // sites that live at the bare domain keep it, everything else gets www.
            return Some(if host == "hyperfeast.com" || host.matches('.').count() > 1 { format!("https://{host}") } else { format!("https://www.{host}") });
        }
    }
    None
}
pub fn resolve_with(s: &store::Settings, input: &str) -> String {
    let t = input.trim();
    if t.contains('!') { if let Some(u) = bang(s, t) { return u; } }
    if let Ok(u) = url::Url::parse(t) { if u.has_host() && (u.scheme() == "http" || u.scheme() == "https") { return t.replacen("http://", "https://", 1); } }
    if t.contains('.') && !t.contains(' ') && !t.contains("://") { return format!("https://{t}"); }
    if let Some(u) = site_for(t) { return u; }
    let q: String = url::form_urlencoded::byte_serialize(t.as_bytes()).collect();
    s.search_template().replace("%s", &q)
}
pub fn resolve_app(app: &AppHandle, input: &str) -> String {
    let s = app.state::<AppState>().store.lock().settings.clone();
    resolve_with(&s, input)
}

/// Add one filter line (e.g. "example.com##.ad"), persist, rebuild. Used by the element picker + UI.
pub fn add_filter(app: &AppHandle, filter: String) -> Result<(), String> {
    let f = filter.trim().to_string();
    if f.is_empty() || f.contains('\n') || f.len() > 2000 { return Err("invalid filter".into()); }
    {
        let st = app.state::<AppState>();
        let mut s = st.store.lock();
        if !s.custom_filters.contains(&f) { s.custom_filters.push(f); store::save(app, &s); }
    }
    rebuild(app);
    Ok(())
}

// ---------- shared commands ----------
#[tauri::command]
async fn toggle_shield(app: AppHandle, host: String) {
    let st = app.state::<AppState>();
    {
        let mut a = st.blocker.allow_sites.write();
        if let Some(i) = a.iter().position(|h| *h == host) { a.remove(i); } else { a.push(host); }
        let mut s = st.store.lock();
        s.allow_sites = a.clone();
        store::save(&app, &s);
    }
}
#[tauri::command]
async fn get_state(app: AppHandle) -> Value {
    let locked = store::LOCKED.load(std::sync::atomic::Ordering::SeqCst);
    let s = app.state::<AppState>().store.lock().clone();
    json!({ "locked": locked, "settings": s.settings, "bookmarks": s.bookmarks, "custom_filters": s.custom_filters.len(), "filters": s.custom_filters, "allow_sites": s.allow_sites,
            "site_dark": s.site_dark, "site_boost": s.site_boost, "session": s.session, "platform": if cfg!(mobile) { "mobile" } else { "desktop" } })
}
/// You chose to open a site on the dangerous list anyway (until Hush closes).
#[tauri::command]
async fn danger_allow(host: String) { danger::allow(&host); }
/// Copy a password: kept out of clipboard history and cloud clipboards, and cleared again after a minute.
#[tauri::command]
async fn copy_secret(app: AppHandle, text: String) -> Result<(), String> {
    #[cfg(windows)] { let _ = app; return clip::copy(&text); }
    #[cfg(target_os = "android")] { return mobile::copy_secret(&app, &text); }
    #[cfg(not(any(windows, target_os = "android")))] { let _ = (app, text); Err("not available".into()) }
}
#[cfg(windows)]
mod clip {
    use windows::{core::PCWSTR, Win32::{Foundation::{GlobalFree, HANDLE, HGLOBAL}, System::{DataExchange::*, Memory::*}}};
    unsafe fn put(format: u32, bytes: &[u8]) -> Result<(), String> {
        let m: HGLOBAL = GlobalAlloc(GMEM_MOVEABLE, bytes.len()).map_err(|e| e.to_string())?; let p = GlobalLock(m) as *mut u8;
        if p.is_null() { let _ = GlobalFree(Some(m)); return Err("no memory".into()); }
        std::ptr::copy_nonoverlapping(bytes.as_ptr(), p, bytes.len()); let _ = GlobalUnlock(m);
        SetClipboardData(format, Some(HANDLE(m.0))).map(|_| ()).map_err(|e| e.to_string())
    }
    fn open() -> bool { for _ in 0..10 { if unsafe { OpenClipboard(None) }.is_ok() { return true; } std::thread::sleep(std::time::Duration::from_millis(30)); } false }
    pub fn copy(text: &str) -> Result<(), String> { unsafe {
        if !open() { return Err("the clipboard is busy".into()); }
        let r: Result<(), String> = (|| { EmptyClipboard().map_err(|e| e.to_string())?;
            let w: Vec<u8> = text.encode_utf16().chain([0]).flat_map(|c| c.to_le_bytes()).collect(); put(13, &w)?;   // CF_UNICODETEXT
            for n in ["ExcludeClipboardContentFromMonitorProcessing", "CanIncludeInClipboardHistory", "CanUploadToCloudClipboard"] {
                let n: Vec<u16> = n.encode_utf16().chain([0]).collect(); let f = RegisterClipboardFormatW(PCWSTR(n.as_ptr())); if f != 0 { put(f, &0u32.to_le_bytes())?; } }
            Ok(()) })();
        let _ = CloseClipboard(); r?; let mine = GetClipboardSequenceNumber();
        std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_secs(60)); if GetClipboardSequenceNumber() == mine && open() { let _ = EmptyClipboard(); let _ = CloseClipboard(); } });
        Ok(()) } }
}
/// Settings, bookmarks and history couldn't be unlocked and the user chose to start over.
#[tauri::command]
async fn store_fresh(app: AppHandle) { store::start_fresh(&app); let s = app.state::<AppState>().store.lock().clone(); store::save(&app, &s); }
#[tauri::command]
async fn set_setting(app: AppHandle, key: String, value: String) -> Result<(), String> {
    let st = app.state::<AppState>();
    let mut s = st.store.lock();
    match key.as_str() {
        "search" => s.settings.search = value,
        "custom_search" => s.settings.custom_search = value,
        "theme" => s.settings.theme = value,
        "counter" => s.settings.counter = value == "true",
        // Free-form UI preferences (layout, auto-hide, density...). The UI owns their meaning; Rust only stores them.
        k if k.starts_with("ui.") => {
            let name = &k[3..];
            let max = if matches!(name, "bangs" | "focus_sites" | "workspaces" | "fp_off" | "tor_sites" | "js_allow" | "spaces" | "essentials" | "tab_notes" | "ws_sep" | "scenes") { 4000 } else { 200 };
            if name.is_empty() || name.len() > 40 || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') || value.len() > max {
                return Err("invalid ui setting".into());
            }
            if name == "history" && value != "on" { st.history.lock().clear(); store::save_history(&app, &[]); }
            if name == "restore" && value != "on" { s.session.clear(); }
            s.settings.ui.insert(name.to_string(), value);
        }
        _ => return Err("unknown setting".into()),
    }
    refresh_page_prefs(&s);
    store::save(&app, &s);
    Ok(())
}
#[tauri::command]
async fn bookmark_add(app: AppHandle, title: String, url: String, folder: Option<String>) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) { return Err("bad url".into()); }
    let st = app.state::<AppState>();
    let mut s = st.store.lock();
    let folder = folder.unwrap_or_default().chars().take(30).collect::<String>();
    store::add_bookmark(&mut s.bookmarks, title, url, folder);
    store::save(&app, &s);
    Ok(())
}
#[tauri::command]
async fn bookmark_remove(app: AppHandle, url: String, reading: Option<bool>) {
    let st = app.state::<AppState>();
    let mut s = st.store.lock();
    // The reading list and bookmarks are separate: finishing an article doesn't delete the bookmark (None = both).
    s.bookmarks.retain(|b| b.url != url || reading.is_some_and(|r| r != (b.folder == "reading")));
    store::save(&app, &s);
}
#[tauri::command]
async fn add_custom_filter(app: AppHandle, filter: String) -> Result<(), String> { add_filter(&app, filter) }

/// Everything the user owns, as one JSON string (settings, bookmarks, custom filters, allow list).
#[tauri::command]
async fn export_data(app: AppHandle) -> Result<String, String> {
    let s = app.state::<AppState>().store.lock().clone();
    serde_json::to_string_pretty(&s).map_err(|e| e.to_string())
}
#[tauri::command]
async fn import_data(app: AppHandle, json: String) -> Result<(), String> {
    let inc: store::Store = serde_json::from_str(&json).map_err(|e| format!("not a Hush export: {e}"))?;
    {
        let st = app.state::<AppState>();
        let mut s = st.store.lock();
        s.settings = inc.settings;
        // Imports are untrusted: only web bookmarks, single-line filters, plain hostnames.
        let web = |u: &str| u.starts_with("https://") || u.starts_with("http://");
        for b in inc.bookmarks { if web(&b.url) && b.url.len() < 4096 && !s.bookmarks.iter().any(|x| x.url == b.url) { s.bookmarks.push(b); } }
        for f in inc.custom_filters.into_iter().map(|f| f.trim().to_string()) {
            if !f.is_empty() && !f.contains('\n') && f.len() <= 2000 && !s.custom_filters.contains(&f) { s.custom_filters.push(f); }
        }
        for h in inc.allow_sites {
            let ok = !h.is_empty() && h.len() < 256 && h.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-');
            if ok && !s.allow_sites.contains(&h) { s.allow_sites.push(h); }
        }
        *st.blocker.allow_sites.write() = s.allow_sites.clone();
        store::save(&app, &s);
    }
    rebuild(&app);
    Ok(())
}

const LIST_URLS: &[(&str, &str)] = &[
    ("easylist.txt", "https://easylist.to/easylist/easylist.txt"),
    ("easyprivacy.txt", "https://easylist.to/easylist/easyprivacy.txt"),
    ("easylist-cookie.txt", "https://secure.fanboy.co.nz/fanboy-cookiemonster.txt"),
    ("ubo-filters.txt", "https://ublockorigin.github.io/uAssets/filters/filters.min.txt"),
    ("ubo-quick-fixes.txt", "https://ublockorigin.github.io/uAssets/filters/quick-fixes.min.txt"),
];

// ---------- per-site dark, stats, history, session ----------
/// value: Some(true/false) = override for this site, None = follow the global setting.
#[tauri::command]
async fn site_dark(app: AppHandle, host: String, value: Option<bool>) -> Result<(), String> {
    if host.is_empty() || host.len() > 253 || !host.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-') { return Err("bad host".into()); }
    let st = app.state::<AppState>();
    let mut s = st.store.lock();
    match value { Some(v) => { s.site_dark.insert(host, v); } None => { s.site_dark.remove(&host); } }
    refresh_page_prefs(&s);
    store::save(&app, &s);
    Ok(())
}
#[tauri::command]
async fn get_stats(app: AppHandle) -> store::Stats { flush_stats(&app) }

fn history_on(app: &AppHandle) -> bool {
    app.state::<AppState>().store.lock().settings.ui.get("history").map(|v| v == "on").unwrap_or(false)
}
/// Record a visit (only when the user turned history on; the UI never calls this for private tabs).
#[tauri::command]
async fn history_add(app: AppHandle, url: String, title: String) {
    if !history_on(&app) || !(url.starts_with("https://") || url.starts_with("http://")) || url.len() > 2048 { return; }
    let st = app.state::<AppState>();
    let mut h = st.history.lock();
    h.retain(|x| x.url != url);
    h.insert(0, store::Hist { url, title: title.chars().take(200).collect(), t: now_secs() });
    h.truncate(3000);
    store::save_history(&app, &h);
}
#[tauri::command]
async fn history_list(app: AppHandle, limit: Option<usize>) -> Vec<store::Hist> {
    app.state::<AppState>().history.lock().iter().take(limit.unwrap_or(200).min(3000)).cloned().collect()
}
#[tauri::command]
async fn history_clear(app: AppHandle) { app.state::<AppState>().history.lock().clear(); store::save_history(&app, &[]); #[cfg(target_os = "android")] mobile::clear_places(&app); }
/// Address-bar suggestions: bookmarks first, then history. Matches words in the URL or title.
#[tauri::command]
async fn suggest(app: AppHandle, q: String) -> Vec<Value> {
    let q = q.trim().to_lowercase();
    if q.is_empty() { return vec![]; }
    let words: Vec<&str> = q.split_whitespace().collect();
    let hit = |url: &str, title: &str| { let t = format!("{} {}", url.to_lowercase(), title.to_lowercase()); words.iter().all(|w| t.contains(w)) };
    let st = app.state::<AppState>();
    let mut out: Vec<Value> = st.store.lock().bookmarks.iter().filter(|b| hit(&b.url, &b.title))
        .take(4).map(|b| json!({ "url": b.url, "title": b.title, "kind": "bookmark" })).collect();
    for h in st.history.lock().iter() {
        if out.len() >= 8 { break; }
        if hit(&h.url, &h.title) && !out.iter().any(|o| o["url"] == h.url) { out.push(json!({ "url": h.url, "title": h.title, "kind": "history" })); }
    }
    out
}
/// Save (or clear, with None) a site's Boost.
#[tauri::command]
async fn boost_set(app: AppHandle, host: String, boost: Option<store::Boost>) -> Result<(), String> {
    let host = host.trim_start_matches("www.").to_lowercase();
    if host.is_empty() || host.len() > 253 || !host.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-') { return Err("bad host".into()); }
    let st = app.state::<AppState>();
    let mut s = st.store.lock();
    match boost {
        Some(mut b) => { b.css = b.css.chars().take(8000).collect(); b.font.truncate(20); b.tone.truncate(20); s.site_boost.insert(host, b); }
        None => { s.site_boost.remove(&host); }
    }
    refresh_page_prefs(&s);
    store::save(&app, &s);
    Ok(())
}
#[tauri::command]
async fn remove_custom_filter(app: AppHandle, filter: String) {
    { let st = app.state::<AppState>(); let mut s = st.store.lock(); s.custom_filters.retain(|f| *f != filter); store::save(&app, &s); }
    rebuild(&app);
}
/// New order for the start-page shortcuts (bookmarks not listed keep their place after these).
#[tauri::command]
async fn bookmarks_reorder(app: AppHandle, urls: Vec<String>) {
    let st = app.state::<AppState>();
    let mut s = st.store.lock();
    let mut out: Vec<store::Bookmark> = urls.iter().filter_map(|u| s.bookmarks.iter().find(|b| &b.url == u).cloned()).collect();
    for b in s.bookmarks.iter() { if !urls.contains(&b.url) { out.push(b.clone()); } }
    s.bookmarks = out;
    store::save(&app, &s);
}
/// Version of this build (CI sets HUSH_BUILD to the build number).
pub const BUILD: &str = match option_env!("HUSH_BUILD") { Some(b) => b, None => "dev" };
/// Newest Hush test build on GitHub. Errors if the repository is private (GitHub hides it without a login).
#[tauri::command]
async fn check_update() -> Result<Value, String> {
    let body = tauri::async_runtime::spawn_blocking(|| -> Result<String, String> {
        ureq::get("https://api.github.com/repos/wmitch3ll/hush/releases?per_page=15").set("User-Agent", "Hush-browser")
            .set("Accept", "application/vnd.github+json").call().map_err(|e| match e {
                ureq::Error::Status(404, _) => "private".to_string(), e => e.to_string() })?
            .into_string().map_err(|e| e.to_string())
    }).await.map_err(|e| e.to_string())??;
    let v: Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
    // GitHub doesn't always list the newest build first, so pick the highest build number.
    let num = |r: &Value| r["tag_name"].as_str().unwrap_or("").trim_start_matches("build-").parse::<u64>().unwrap_or(0);
    let r = v.as_array().and_then(|a| a.iter().filter(|r| !r["draft"].as_bool().unwrap_or(false)).max_by_key(|r| num(r))).ok_or("no releases yet")?;
    let latest: u64 = num(r);
    let mine: u64 = BUILD.parse().unwrap_or(0);
    Ok(json!({ "current": BUILD, "latest": latest, "newer": mine > 0 && latest > mine, "name": r["name"], "page": r["html_url"],
               "exe": r["assets"].as_array().and_then(|a| a.iter().find(|x| x["name"].as_str() == Some(if cfg!(target_arch = "aarch64") { "Hush-setup-arm64.exe" } else { "Hush-setup.exe" }))).map(|x| x["browser_download_url"].clone()),
               "apk_sha": r["assets"].as_array().and_then(|a| a.iter().find(|x| x["name"].as_str().map(|n| n.ends_with(".apk")).unwrap_or(false))).and_then(|x| x["digest"].as_str()?.strip_prefix("sha256:").map(str::to_ascii_lowercase)),
               "apk": r["assets"].as_array().and_then(|a| a.iter().find(|x| x["name"].as_str().map(|n| n.ends_with(".apk")).unwrap_or(false))).map(|x| x["browser_download_url"].clone()) }))
}
/// Only files attached to Hush's own GitHub releases may be installed by the in-app updater.
pub fn update_url_ok(url: &str) -> bool {
    let Ok(u) = url::Url::parse(url) else { return false };
    u.scheme() == "https" && u.host_str() == Some("github.com") && u.port().is_none() && u.username().is_empty()
        && u.path().starts_with("/wmitch3ll/hush/releases/download/") && !u.path().contains("..")
}
/// SHA-256 GitHub lists for this release file; None if the file isn't in a release newer than `mine`.
pub fn update_digest(releases: &Value, url: &str, mine: u64) -> Option<String> {
    releases.as_array()?.iter().filter(|r| !r["draft"].as_bool().unwrap_or(false) && r["tag_name"].as_str().and_then(|t| t.strip_prefix("build-")).and_then(|n| n.parse::<u64>().ok()).is_some_and(|n| n > mine))
        .flat_map(|r| r["assets"].as_array().into_iter().flatten()).find(|a| a["browser_download_url"].as_str() == Some(url))
        .and_then(|a| a["digest"].as_str()?.strip_prefix("sha256:").map(str::to_ascii_lowercase)).filter(|d| d.len() == 64)
}
/// Windows: download the installer for this PC (x64 or ARM) and run it; Hush closes so the installer can replace it.
#[cfg(desktop)]
#[tauri::command]
async fn install_update(app: AppHandle, url: String) -> Result<(), String> {
    if !cfg!(windows) { return Err("In-app updates are for the Windows app".into()); }
    if !update_url_ok(&url) || !url.ends_with(".exe") { return Err("Not a Hush release link".into()); }
    let path = tauri::async_runtime::spawn_blocking(move || -> Result<std::path::PathBuf, String> {
        use std::io::Read;
        // GitHub publishes the SHA-256 of every release file: the download must match it, and must be newer than this build.
        let list = ureq::get("https://api.github.com/repos/wmitch3ll/hush/releases?per_page=15").set("User-Agent", "Hush-browser").set("Accept", "application/vnd.github+json")
            .timeout(std::time::Duration::from_secs(30)).call().map_err(|e| e.to_string())?.into_string().map_err(|e| e.to_string())?;
        let want = update_digest(&serde_json::from_str(&list).map_err(|e| e.to_string())?, &url, BUILD.parse().unwrap_or(0)).ok_or("Couldn’t confirm this update with GitHub")?;
        let resp = ureq::get(&url).set("User-Agent", "Hush-browser").timeout(std::time::Duration::from_secs(300)).call().map_err(|e| e.to_string())?;
        let mut raw = Vec::new();
        resp.into_reader().take(400 * 1024 * 1024).read_to_end(&mut raw).map_err(|e| e.to_string())?;
        if raw.len() < 1_000_000 || &raw[..2] != b"MZ" { return Err("The download wasn't a valid installer".into()); }
        use sha2::Digest;
        let got: String = sha2::Sha256::digest(&raw).iter().map(|b| format!("{b:02x}")).collect();
        if got != want { return Err("The download doesn’t match the file GitHub published, so it was not opened".into()); }
        // A fresh, empty folder: an installer also loads files lying next to it, and the shared Temp folder is full of them.
        let dir = std::env::temp_dir().join(format!("hush-update-{}-{}", std::process::id(), now_secs()));
        std::fs::create_dir(&dir).map_err(|e| e.to_string())?;
        let p = dir.join("Hush-setup.exe"); std::fs::write(&p, &raw).map_err(|e| e.to_string())?; Ok(p)
    }).await.map_err(|e| e.to_string())??;
    std::process::Command::new(&path).spawn().map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(())
}
/// https URL on a public website: no raw IP addresses, no localhost / .local / .internal / single-label names, no ports.
pub fn public_https_host(url: &str) -> Option<String> {
    let u = url::Url::parse(url).ok()?; if u.scheme() != "https" || u.port().is_some() { return None; }
    let h = u.host_str()?.to_ascii_lowercase();
    if h.is_empty() || h == "localhost" || h.ends_with(".local") || h.ends_with(".internal") || h.ends_with(".localhost") || !h.contains('.') || h.parse::<std::net::IpAddr>().is_ok() || h.starts_with('[') { return None; }
    Some(h)
}
/// Read a public web page (direct, short timeout, `limit` bytes). Redirects that land on a non-public host are refused.
pub fn fetch_public(url: &str, accept: &str, limit: u64) -> Result<String, String> {
    use std::io::Read;
    public_https_host(url).ok_or("only public https websites")?;
    // Redirects are followed by hand so every hop is checked BEFORE it is contacted.
    let agent = ureq::AgentBuilder::new().redirects(0).timeout(std::time::Duration::from_secs(15)).build();
    let mut at = url.to_string(); let mut hops = 0;
    let resp = loop {
        let r = agent.get(&at).set("User-Agent", "Mozilla/5.0 Hush").set("Accept", accept).call().map_err(|e| e.to_string())?;
        if !(300..400).contains(&r.status()) { break r; }
        let to = r.header("location").and_then(|l| url::Url::parse(&at).ok()?.join(l).ok()).ok_or("bad redirect")?.to_string();
        hops += 1; if hops > 6 { return Err("too many redirects".into()); }
        if public_https_host(&to).is_none() || (tor_site(&to) && !tor_site(url)) { return Err("not a public website".into()); }
        at = to;
    };
    let mut raw = Vec::new(); resp.into_reader().take(limit).read_to_end(&mut raw).map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&raw).into_owned())
}
/// Plain text of a web page (used by the privacy check to read a site's privacy policy). 400 KB read, 250k characters back.
#[tauri::command]
async fn fetch_text(url: String) -> Result<String, String> {
    if tor_site(&url) { return Err("this site only opens through Tor".into()); }
    tauri::async_runtime::spawn_blocking(move || fetch_public(&url, "text/html,text/plain", 400_000).map(|h| html_to_text(&h))).await.map_err(|e| e.to_string())?
}
/// A news feed (RSS / Atom) for the Game Day screen. Raw XML back; the screen parses it. 1 MB max.
#[tauri::command]
async fn feed_get(url: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || fetch_public(&url, "application/rss+xml,application/atom+xml,application/xml,text/xml", 1 << 20)).await.map_err(|e| e.to_string())?
}
/// Very small HTML -> text: drops script/style/noscript, turns tags into spaces, decodes the common entities.
pub fn html_to_text(html: &str) -> String {
    let mut out = String::with_capacity(html.len() / 2); let lower = html.to_ascii_lowercase(); let (b, lb) = (html.as_bytes(), lower.as_bytes()); let mut i = 0;
    while i < b.len() {
        if b[i] == b'<' {
            let mut skipped = false;
            for t in ["script", "style", "noscript", "svg"] {
                if lb[i..].starts_with(format!("<{t}").as_bytes()) { if let Some(e) = lower[i..].find(&format!("</{t}")) { i += e + t.len() + 2; while i < b.len() && b[i] != b'>' { i += 1; } i += 1; skipped = true; break; } }
            }
            if skipped { out.push(' '); continue; }
            let block = ["<p", "<br", "<li", "<div", "<h1", "<h2", "<h3", "<h4", "<tr"].iter().any(|t| lb[i..].starts_with(t.as_bytes()));
            while i < b.len() && b[i] != b'>' { i += 1; } i += 1; out.push(if block { '\n' } else { ' ' });
        } else { let n = html[i..].chars().next().map(|c| c.len_utf8()).unwrap_or(1); out.push_str(&html[i..i + n]); i += n; }
    }
    let out = out.replace("&amp;", "&").replace("&nbsp;", " ").replace("&quot;", "\"").replace("&#39;", "'").replace("&rsquo;", "’").replace("&lt;", "<").replace("&gt;", ">");
    let mut res = String::new(); for line in out.lines() { let l = line.split_whitespace().collect::<Vec<_>>().join(" "); if !l.is_empty() { res.push_str(&l); res.push('\n'); } }
    res.chars().take(250_000).collect()
}
/// Fetch a PDF so Hush's own viewer can show it (phone: a link the browser would otherwise download). https only, PDFs only, 120 MB max.
/// `cookie` / `ua` come from the tab that met the link so signed-in documents open too.
#[tauri::command]
async fn pdf_fetch(url: String, ua: Option<String>, cookie: Option<String>) -> Result<tauri::ipc::Response, String> {
    if !url.starts_with("https://") || url.len() > 4096 { return Err("only https links".into()); }
    if tor_site(&url) { return Err("this site only opens through Tor".into()); }
    tauri::async_runtime::spawn_blocking(move || -> Result<tauri::ipc::Response, String> {
        use std::io::Read;
        // Redirects by hand: https only, never on to an always-through-Tor site, and the cookies stay with the site they belong to.
        let agent = ureq::AgentBuilder::new().redirects(0).timeout(std::time::Duration::from_secs(60)).build();
        let first = url::Url::parse(&url).map_err(|e| e.to_string())?; let mut at = first.clone(); let mut hops = 0;
        let resp = loop {
            let mut r = agent.get(at.as_str()).set("User-Agent", ua.as_deref().filter(|u| u.len() < 400).unwrap_or("Mozilla/5.0 Hush"));
            if at.origin() == first.origin() { if let Some(c) = cookie.as_deref().filter(|c| c.len() < 8192 && !c.contains(['\r', '\n'])) { r = r.set("Cookie", c); } }
            let r = r.call().map_err(|e| e.to_string())?;
            if !(300..400).contains(&r.status()) { break r; }
            at = r.header("location").and_then(|l| at.join(l).ok()).ok_or("bad redirect")?; hops += 1;
            if hops > 6 || at.scheme() != "https" || tor_site(at.as_str()) { return Err("the link leads somewhere Hush won't follow".into()); }
        };
        let mut buf = Vec::new(); resp.into_reader().take(120 << 20).read_to_end(&mut buf).map_err(|e| e.to_string())?;
        if !buf.starts_with(b"%PDF") { return Err("not a PDF".to_string()); }
        Ok(tauri::ipc::Response::new(buf))
    }).await.map_err(|e| e.to_string())?
}
/// Vault breach check: the "Have I Been Pwned" range lookup. Only the first 5 hex characters of a SHA-1 hash are sent (k-anonymity).
#[tauri::command]
async fn pwned_range(prefix: String) -> Result<String, String> {
    if prefix.len() != 5 || !prefix.chars().all(|c| c.is_ascii_hexdigit()) { return Err("bad prefix".into()); }
    tauri::async_runtime::spawn_blocking(move || -> Result<String, String> { ureq::get(&format!("https://api.pwnedpasswords.com/range/{}", prefix.to_uppercase()))
        .set("Add-Padding", "true").timeout(std::time::Duration::from_secs(10)).call().map_err(|e| e.to_string())?.into_string().map_err(|e| e.to_string()) })
        .await.map_err(|e| e.to_string())?
}
#[tauri::command]
async fn app_info() -> Value { json!({ "build": BUILD, "version": env!("CARGO_PKG_VERSION"), "platform": std::env::consts::OS }) }
/// Merge bookmarks sent from another device (QR code / hush: link). Only web URLs are accepted.
#[tauri::command]
async fn import_bookmarks(app: AppHandle, items: Vec<store::Bookmark>) -> usize {
    let st = app.state::<AppState>();
    let mut s = st.store.lock();
    let mut n = 0;
    for b in items.into_iter().take(5000) {
        if (b.url.starts_with("https://") || b.url.starts_with("http://")) && b.url.len() < 2048 && !s.bookmarks.iter().any(|x| x.url == b.url) {
            s.bookmarks.push(store::Bookmark { title: b.title.chars().take(200).collect(), url: b.url, folder: b.folder.chars().take(60).collect() }); n += 1;
        }
    }
    store::save(&app, &s);
    n
}
/// Remember open tabs for "restore tabs" (only when that setting is on).
#[tauri::command]
async fn session_save(app: AppHandle, tabs: Vec<store::SessionTab>) {
    let st = app.state::<AppState>();
    let mut s = st.store.lock();
    if s.settings.ui.get("restore").map(|v| v != "on").unwrap_or(true) { return; }
    s.session = tabs.into_iter().filter(|t| t.url.starts_with("https://") && t.url.len() < 2048)
        .map(|t| store::SessionTab { url: t.url, ws: t.ws.chars().take(30).collect() }).take(100).collect();
    store::save(&app, &s);
}
/// User-triggered only (no background fetching). Sanity-checks content before replacing anything.
#[tauri::command]
async fn update_lists(app: AppHandle) -> Result<String, String> {
    let dir = store::dir(&app).join("lists");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut n = 0;
    for (name, url) in LIST_URLS {
        let u = url.to_string();
        let body = tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
            ureq::get(&u).call().map_err(|e| e.to_string())?.into_string().map_err(|e| e.to_string())
        }).await.map_err(|e| e.to_string())??;
        // TODO(R-42): verify a checksum/signature if the list publisher offers one.
        if body.len() < 10_000 || !(body.starts_with('[') || body.starts_with('!')) { return Err(format!("{name}: unexpected content, kept old list")); }
        std::fs::write(dir.join(name), body).map_err(|e| e.to_string())?;
        n += 1;
    }
    { let a = app.clone(); let _ = tauri::async_runtime::spawn_blocking(move || danger::refresh(&a)).await; }
    rebuild(&app);
    #[cfg(target_os = "ios")] mobile::push_shards(&app);
    Ok(format!("{n} lists updated"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Empty engine until setup() loads persisted data + lists.
    let blocker = Arc::new(Blocker::from_lists(&[], &[]));
    let _ = BLOCKER.set(blocker.clone());

    let b = tauri::Builder::default().manage(AppState {
        blocker, tabs: Default::default(), active: Default::default(), next_id: AtomicUsize::new(1), store: Default::default(),
        layout: Mutex::new([52.0, 0.0, 0.0, 64.0]), panel_open: Default::default(), downloads: Default::default(),
        split: Default::default(), history: Default::default(), peek: Default::default(),
    });
    #[cfg(mobile)] let b = b.plugin(tabs_plugin::init());
    #[cfg(desktop)] let b = b
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| desktop::show_main(app)))
        .invoke_handler(tauri::generate_handler![toggle_shield, get_state, store_fresh, danger_allow, copy_secret, set_setting, bookmark_add, bookmark_remove,
            add_custom_filter, export_data, import_data, update_lists,
            site_dark, get_stats, history_add, history_list, history_clear, suggest, session_save,
            install_update, check_update, app_info, import_bookmarks, pwned_range, pdf_fetch, fetch_text, feed_get,
            desktop::page_action, desktop::set_split, desktop::set_rail, desktop::set_zoom, desktop::set_muted,
            desktop::toggle_fullscreen, desktop::capture_tab, desktop::peek_open, desktop::peek_close, desktop::peek_expand,
            desktop::screenshot, desktop::save_png, desktop::attention, desktop::keep_running, desktop::shield, desktop::tor_only_now, boost_set, remove_custom_filter, bookmarks_reorder,
            extensions::extension_list, extensions::extension_install, extensions::extension_remove,
            desktop::arc_import, desktop::set_split_more, desktop::set_split_mode, desktop::set_split_ratio, desktop::split_swap, desktop::page_text, desktop::page_query, desktop::open_tab, desktop::switch_tab, desktop::close_tab, desktop::navigate, desktop::nav,
            desktop::clear_data, desktop::start_picker, desktop::set_layout, desktop::set_pop, desktop::show_content,
            desktop::download_open, desktop::download_reveal, desktop::download_read, desktop::float_tab, desktop::float_close, tor::tor_start, tor::tor_new_identity, tor::tor_state, watch_check, msgnet::msg_ws_open, msgnet::site_icon, msgnet::public_feed, msgnet::scores_get, msgnet::news_get, msgnet::groq_chat, msgnet::msg_ws_send, msgnet::msg_ws_close, msgnet::net_clock, msgnet::blob_put, msgnet::blob_put_b64, msgnet::blob_get, msgnet::blob_del, msgnet::secret_set, msgnet::secret_get, msgnet::secret_del])
        .setup(desktop::setup);
    #[cfg(mobile)] let b = b
        .invoke_handler(tauri::generate_handler![toggle_shield, get_state, store_fresh, danger_allow, copy_secret, set_setting, bookmark_add, bookmark_remove,
            add_custom_filter, export_data, import_data, update_lists,
            site_dark, get_stats, history_add, history_list, history_clear, suggest, session_save,
            check_update, app_info, import_bookmarks, pwned_range, pdf_fetch, fetch_text, feed_get,
            mobile::page_action, mobile::page_query, mobile::native_call, boost_set, remove_custom_filter, bookmarks_reorder, tor::tor_start, tor::tor_new_identity, tor::tor_state, watch_check, msgnet::msg_ws_open, msgnet::site_icon, msgnet::public_feed, msgnet::scores_get, msgnet::news_get, msgnet::groq_chat, msgnet::msg_ws_send, msgnet::msg_ws_close, msgnet::net_clock, msgnet::blob_put, msgnet::blob_put_b64, msgnet::blob_get, msgnet::blob_del,
            mobile::open_tab, mobile::switch_tab, mobile::close_tab, mobile::navigate, mobile::nav,
            mobile::clear_data, mobile::set_chrome_inset, mobile::set_web_prefs])
        .setup(mobile::setup);
    b.build(tauri::generate_context!()).expect("hush failed to start").run(|app, ev| { if let tauri::RunEvent::Exit = ev { store::flush_all(app); } });
}

/// Security regression tests (run in CI on Windows, macOS and Linux).
#[cfg(test)]
mod security_tests {
    use super::*;
    fn cap(name: &str) -> Value { serde_json::from_str(&std::fs::read_to_string(format!("capabilities/{name}.json")).unwrap()).unwrap() }

    #[test] fn only_the_chrome_ui_can_call_hush_on_desktop() {
        // Web pages live in tab webviews; if a capability ever matched them, a website could call Hush commands.
        let c = cap("default");
        assert_eq!(c["webviews"], json!(["chrome"]));
        let panes = cap("panes"); assert_eq!(panes["webviews"], json!(["rail", "pop"])); assert_eq!(panes["permissions"], json!(["core:default"])); assert!(panes.get("remote").is_none());
        assert!(c.get("windows").is_none(), "a window-wide capability would include every tab");
        assert!(c.get("remote").is_none(), "remote URLs must never get IPC");
    }
    #[test] fn mobile_capability_is_the_local_chrome_only() {
        let c = cap("mobile");
        assert_eq!(c["windows"], json!(["main"]));
        assert!(c.get("remote").is_none());
    }
    #[test] fn csp_is_set_for_the_chrome_ui() {
        let conf: Value = serde_json::from_str(&std::fs::read_to_string("tauri.conf.json").unwrap()).unwrap();
        let csp = conf["app"]["security"]["csp"].as_str().unwrap_or("");
        assert!(csp.contains("default-src 'self'"), "chrome UI must not load remote code");
        assert!(!csp.replace("'wasm-unsafe-eval'", "").contains("unsafe-eval"), "only WebAssembly compile is allowed, never JS eval");
    }
    #[test] fn bare_site_names_and_hf_shortcut() {
        let s = store::Settings::default();
        assert_eq!(resolve_with(&s, "espn"), "https://www.espn.com");
        assert_eq!(resolve_with(&s, "USAToday"), "https://www.usatoday.com");
        assert_eq!(resolve_with(&s, "!hf"), "https://hyperfeast.com");
        assert_eq!(resolve_with(&s, "!g cats and dogs"), "https://www.google.com/search?q=cats+and+dogs");
        assert_eq!(resolve_with(&s, "!gcats"), "https://www.google.com/search?q=cats");
        assert!(resolve_with(&s, "!gh hush").starts_with("https://github.com/search"));
        assert_eq!(resolve_with(&s, "npr"), "https://www.npr.org");
        assert_eq!(resolve_with(&s, "mcdonalds"), "https://www.mcdonalds.com");
        assert_eq!(resolve_with(&s, "harvard"), "https://www.harvard.edu");
        assert!(!resolve_with(&s, "pizza").contains("pizza.com"));
        assert!(!resolve_with(&s, "espn scores").starts_with("https://www.espn.com"));
    }
    #[test] fn address_bar_never_produces_dangerous_schemes() {
        let s = store::Settings::default();
        for input in ["javascript:alert(1)", "file:///C:/Windows/win.ini", "data:text/html,<script>x</script>", "intent://x#Intent;end", "chrome://settings"] {
            let out = resolve_with(&s, input);
            assert!(out.starts_with("https://"), "{input} -> {out}");
        }
        assert_eq!(resolve_with(&s, "http://example.com"), "https://example.com");
    }
    #[test] fn page_actions_are_a_fixed_list_and_args_cannot_break_out() {
        assert!(page_action_js("eval", "x").is_err());
        let js = page_action_js("find", "\");fetch('//evil');(\"").unwrap();
        assert!(js.ends_with(r#"__hushPage.find("\");fetch('//evil');(\"",false);"#));
    }
    #[test] fn vault_fill_arg_cannot_break_out() {
        let js = page_action_js("fill", "{\"u\":\"a\"});fetch('//evil');({\"").unwrap();
        assert!(js.contains("JSON.parse(\"") && !js.contains("JSON.parse({"));
        assert!(page_query_js("forms").is_some() && page_query_js("eval").is_none() && page_query_js("scroll").is_some() && page_query_js("policy").is_some());
        let js = page_action_js("scroll-frac", "1);fetch('//evil');(0").unwrap();
        assert!(js.contains("const f=+\"1);fetch('//evil');(0\";"));
    }
    #[test] fn html_text_keeps_words_and_drops_scripts() {
        let t = html_to_text("<html><head><title>x</title><style>a{}</style></head><body><script>var s=1;</script><h1>Privacy</h1><p>We do not sell your data &amp; never will.</p><noscript>no</noscript><li>Item</li></body></html>");
        assert!(t.contains("Privacy") && t.contains("We do not sell your data & never will.") && t.contains("Item"));
        assert!(!t.contains("var s") && !t.contains("a{}") && !t.contains("<"));
    }
        #[test]
    fn tor_list_matches_the_site_and_its_subdomains_only() {
        let l = vec!["example.org".to_string()];
        assert!(host_listed("https://example.org/a", &l) && host_listed("https://www.example.org/", &l) && host_listed("https://m.example.org/", &l));
        assert!(!host_listed("https://notexample.org/", &l) && !host_listed("https://example.org.evil.com/", &l) && !host_listed("nonsense", &l));
    }
    #[test]
    fn read_later_keeps_the_bookmark() {
        let mut b = vec![];
        store::add_bookmark(&mut b, "Page".into(), "https://a.com/".into(), "Work".into());
        store::add_bookmark(&mut b, "Page".into(), "https://a.com/".into(), "reading".into());
        assert_eq!(b.len(), 2);
        store::add_bookmark(&mut b, "Page".into(), "https://a.com/".into(), "".into());   // starring again keeps its folder
        assert_eq!(b.len(), 2); assert_eq!(b[0].folder, "Work");
    }
    #[test]
    fn updater_only_accepts_hush_release_files() {
        assert!(update_url_ok("https://github.com/wmitch3ll/hush/releases/download/build-137/Hush-setup.exe"));
        assert!(!update_url_ok("https://github.com/evil/hush/releases/download/build-1/Hush-setup.exe"));
        assert!(!update_url_ok("http://github.com/wmitch3ll/hush/releases/download/b/x.exe"));
        assert!(!update_url_ok("https://github.com.evil.com/wmitch3ll/hush/releases/download/b/x.exe"));
        assert!(!update_url_ok("https://user@github.com/wmitch3ll/hush/releases/download/b/x.exe"));
    }
    #[test] fn updates_must_match_the_published_hash_and_be_newer() {
        let u = "https://github.com/wmitch3ll/hush/releases/download/build-150/Hush-setup.exe"; let d = "a".repeat(64);
        let r = json!([{ "tag_name": "build-150", "assets": [{ "browser_download_url": u, "digest": format!("sha256:{d}") }] }]);
        assert_eq!(update_digest(&r, u, 149), Some(d)); assert_eq!(update_digest(&r, u, 150), None); assert_eq!(update_digest(&r, "https://x/y.exe", 1), None);
        assert_eq!(update_digest(&json!([{ "tag_name": "build-150", "assets": [{ "browser_download_url": u }] }]), u, 1), None);
    }
    #[test] fn every_command_is_listed_for_the_chrome_only() {
        // build.rs lists the commands, the capability files allow them for Hush's own views. A command missing from either would be refused.
        let src = std::fs::read_to_string("src/lib.rs").unwrap(); let build = std::fs::read_to_string("commands.txt").unwrap();
        let listed: std::collections::BTreeSet<&str> = build.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
        for block in src.split("generate_handler![").skip(1).take(2) { for c in block.split(']').next().unwrap().split(',') {
            let c = c.trim().rsplit("::").next().unwrap(); if c.is_empty() { continue; }
            assert!(listed.contains(c), "{c} is missing from commands.txt");
            let id = format!("allow-{}", c.replace('_', "-"));
            assert!([cap("default"), cap("mobile")].iter().any(|k| k["permissions"].as_array().unwrap().iter().any(|p| p == &json!(id))), "{id} is in no capability");
        } }
    }
    #[test] fn only_public_https_sites_can_be_fetched() {
        assert_eq!(public_https_host("https://www.Example.com/privacy").as_deref(), Some("www.example.com"));
        for bad in ["http://example.com", "https://localhost/", "https://192.168.1.1/", "https://[::1]/", "https://printer.local/", "https://intranet/", "https://example.com:8443/", "file:///etc/passwd", "https://x.internal/"] { assert!(public_https_host(bad).is_none(), "{bad}"); }
    }
    #[test] fn search_shortcuts() {
        let mut s = store::Settings::default();
        assert_eq!(resolve_with(&s, "!w hush browser"), "https://en.wikipedia.org/w/index.php?search=hush+browser");
        s.ui.insert("bangs".into(), "x=javascript:alert(1)|my=https://example.com/?q=%s".into());
        assert!(bang(&s, "!x hi").is_none(), "custom shortcuts must be https");
        assert_eq!(bang(&s, "!my hi").unwrap(), "https://example.com/?q=hi");
    }
}
