//! Local-only persistence, encrypted on disk (seal.rs): one JSON file in the app data dir (settings, bookmarks, custom filters, allow list).
//! No network, no accounts. Downloaded filter-list overrides live in <data>/lists/.
use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf};
use tauri::{AppHandle, Manager};
use crate::seal::{self, Key, KEY};

#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
pub struct Settings { pub search: String, pub custom_search: String, pub theme: String, pub counter: bool,
    /// UI preferences set from the chrome (`ui.<name>` keys): tabs_pos, tabs_mode, hide_delay, bar_pos, density...
    pub ui: std::collections::BTreeMap<String, String> }
impl Default for Settings {
    fn default() -> Self { Self { search: "duckduckgo".into(), custom_search: String::new(), theme: "system".into(), counter: !cfg!(mobile),
        ui: Default::default() } }
}
impl Settings {
    /// URL template with %s for the encoded query.
    pub fn search_template(&self) -> String {
        match self.search.as_str() {
            "brave" => "https://search.brave.com/search?q=%s".to_string(),
            "startpage" => "https://www.startpage.com/do/search?q=%s".to_string(),
            "ecosia" => "https://www.ecosia.org/search?q=%s".to_string(),
            "custom" if self.custom_search.starts_with("https://") && self.custom_search.contains("%s") => self.custom_search.clone(),
            _ => "https://duckduckgo.com/?q=%s".to_string(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Bookmark { pub title: String, pub url: String, #[serde(default)] pub folder: String }

/// One open tab remembered for "restore tabs" (opt-in).
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
pub struct SessionTab { pub url: String, pub ws: String }

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
pub struct Boost { pub font: String, pub scale: u32, pub tone: String, pub hide_images: bool, pub css: String }

/// Blocked-request totals for the start-page stats. Counts only, never URLs.
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
pub struct Stats { pub total: u64, pub week: u64, pub week_id: u64 }

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
pub struct Store { pub settings: Settings, pub bookmarks: Vec<Bookmark>, pub custom_filters: Vec<String>, pub allow_sites: Vec<String>,
    /// Per-site "force dark" override: host -> on/off (absent = follow the global setting).
    pub site_dark: std::collections::BTreeMap<String, bool>,
    pub session: Vec<SessionTab>,
    /// Boosts: per-site look (font, size, tone, hidden images, custom CSS), keyed by host without www.
    pub site_boost: std::collections::BTreeMap<String, Boost>,
    pub stats: Stats }

/// Opt-in browsing history, kept in its own file (history.json) so the main store stays small.
#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Hist { pub url: String, pub title: String, pub t: u64 }
pub fn load_history(app: &AppHandle) -> Vec<Hist> {
    let p = dir(app).join("history.json"); let _ = fs::remove_file(dir(app).join("history.json.tmp"));
    match read_file(&p, "history.json") { Found::Ok(h, sealed) => { let h: Vec<Hist> = h; if !sealed { write_history(app, &h); } h } _ => vec![] }
}
pub fn save_history(app: &AppHandle, h: &[Hist]) {
    if h.is_empty() { HIST_DIRTY.store(false, SeqCst); let _w = WRITING.lock(); write_history(app, h); return; }   // clearing is immediate
    HIST_DIRTY.store(true, SeqCst); schedule(app);
}
fn write_history(app: &AppHandle, h: &[Hist]) {
    let p = dir(app).join("history.json");
    if h.is_empty() { if !LOCKED.load(SeqCst) { let _ = fs::remove_file(p); } return; }
    if let Ok(j) = serde_json::to_vec(h) { write_file(app, "history.json", &j); }
}

/// Save a page. Bookmarks and the reading list are separate, so a page can be in both; saving it again never moves it.
pub fn add_bookmark(list: &mut Vec<Bookmark>, title: String, url: String, folder: String) {
    let reading = folder == "reading";
    match list.iter_mut().find(|b| b.url == url && (b.folder == "reading") == reading) {
        Some(b) => { if !folder.is_empty() { b.folder = folder; } if !title.trim().is_empty() { b.title = title; } }
        None => list.push(Bookmark { title, url, folder }),
    }
}
pub fn dir(app: &AppHandle) -> PathBuf {
    let d = app.path().app_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("hush"));
    let _ = fs::create_dir_all(&d);
    d
}
/// Set while sealed files are there but the key can't be had: nothing is written, so nothing is lost.
pub static LOCKED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
enum Found<T> { Ok(T, bool), Locked, Bad }
fn decode<T: serde::de::DeserializeOwned>(b: &[u8], name: &str, key: &Key) -> Found<T> {
    if !seal::is_sealed(b) { return serde_json::from_slice(b).map(|v| Found::Ok(v, false)).unwrap_or(Found::Bad); }
    let Key::Ready(k) = key else { return Found::Locked };
    match seal::open(k, name, b).and_then(|j| serde_json::from_slice(&j).ok()) { Some(v) => Found::Ok(v, true), None => Found::Bad }
}
fn read_file<T: serde::de::DeserializeOwned>(p: &PathBuf, name: &str) -> Found<T> {
    match fs::read(p) { Ok(b) => decode(&b, name, &KEY.read()), Err(_) => Found::Bad }
}
fn write_file(app: &AppHandle, name: &str, json: &[u8]) -> bool {
    if LOCKED.load(SeqCst) { return false; }
    let out = match &*KEY.read() { Key::Ready(k) => match seal::seal(k, name, json) { Some(b) => b, None => return false }, _ => json.to_vec() };
    let (p, tmp) = (dir(app).join(name), dir(app).join(format!("{name}.tmp")));
    let mut o = fs::OpenOptions::new(); o.write(true).create(true).truncate(true);
    #[cfg(unix)] { use std::os::unix::fs::OpenOptionsExt; o.mode(0o600); }
    use std::io::Write;
    o.open(&tmp).and_then(|mut f| { f.write_all(&out)?; f.sync_all() }).is_ok() && fs::rename(&tmp, &p).is_ok()
}
/// The user chose to start over: the sealed files that can't be opened are deleted.
pub fn start_fresh(app: &AppHandle) {
    for n in ["store.json", "store.backup.json", "history.json"] { let _ = fs::remove_file(dir(app).join(n)); }
    if *KEY.read() == Key::Error { *KEY.write() = Key::None; #[cfg(desktop)] { let _ = crate::msgnet::secret_del(app.clone(), "disk-key".into()); seal::init(app); } #[cfg(target_os = "android")] crate::mobile::fresh_key(app); }
    LOCKED.store(false, SeqCst);
}
pub fn load(app: &AppHandle) -> Store {
    let d = dir(app); let (main, backup) = (d.join("store.json"), d.join("store.backup.json"));
    LOCKED.store(false, SeqCst);
    // The backup is a byte-for-byte copy, so it opens under the same name.
    let read = |p: &PathBuf| read_file::<Store>(p, "store.json");
    match read(&main) {
        Found::Ok(s, true) => { let _ = fs::copy(&main, &backup); return s; }
        Found::Ok(s, false) => {   // written by an older version, or no secure store here
            if matches!(&*KEY.read(), Key::Ready(_)) { if let Ok(j) = serde_json::to_vec(&s) { if write_file(app, "store.json", &j) && matches!(read(&main), Found::Ok(_, true)) {
                let _ = fs::copy(&main, &backup); for n in ["store.damaged.json", "store.json.tmp"] { let _ = fs::remove_file(d.join(n)); } } } }
            else { let _ = fs::copy(&main, &backup); }
            return s; }
        Found::Locked => { LOCKED.store(true, SeqCst); return Store::default(); }
        Found::Bad => {} }
    // Damaged file (power cut, full disk): keep it aside and use the copy from the last good start instead of losing everything.
    if main.exists() { let _ = fs::rename(&main, d.join("store.damaged.json")); }
    match read(&backup) { Found::Ok(s, _) => s, Found::Locked => { LOCKED.store(true, SeqCst); Store::default() } Found::Bad => Store::default() }
}
// Saving used to rewrite the whole (pretty-printed) file on the spot, under a lock, for every blocked-request batch and every page visit.
// Now a save just marks the data as changed; one background write a moment later covers everything that changed in between.
static STORE_DIRTY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static HIST_DIRTY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static FLUSH_PENDING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static WRITING: parking_lot::Mutex<()> = parking_lot::Mutex::new(());
use std::sync::atomic::Ordering::SeqCst;
fn schedule(app: &AppHandle) {
    if FLUSH_PENDING.swap(true, SeqCst) { return; }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(350)).await;
        FLUSH_PENDING.store(false, SeqCst);
        let a2 = app.clone();
        let _ = tauri::async_runtime::spawn_blocking(move || flush_all(&a2)).await;
    });
}
/// Write anything waiting. Called by the timer above and when the app exits.
pub fn flush_all(app: &AppHandle) {
    // One writer at a time, and the copy is taken inside the lock: an older copy can never land on top of a newer one
    // (that could have brought cleared history back).
    let _w = WRITING.lock();
    let st = app.state::<crate::AppState>();
    if STORE_DIRTY.swap(false, SeqCst) {
        let snapshot = st.store.lock().clone();
        if let Ok(j) = serde_json::to_vec(&snapshot) { write_file(app, "store.json", &j); }
    }
    if HIST_DIRTY.swap(false, SeqCst) {
        let h = st.history.lock().clone();
        write_history(app, &h);
    }
}
pub fn save(app: &AppHandle, _s: &Store) { STORE_DIRTY.store(true, SeqCst); schedule(app); }
/// Updated lists downloaded by the user (if any). None -> use the bundled lists.
pub fn lists_override(app: &AppHandle) -> Option<Vec<String>> {
    let rd = fs::read_dir(dir(app).join("lists")).ok()?;
    let mut v: Vec<(String, String)> = rd.flatten().filter_map(|e| {
        let n = e.file_name().to_string_lossy().to_string();
        n.ends_with(".txt").then(|| fs::read_to_string(e.path()).ok().map(|t| (n, t))).flatten()
    }).collect();
    v.sort();
    if v.is_empty() { None } else { Some(v.into_iter().map(|(_, t)| t).collect()) }
}

#[cfg(test)]
mod tests { use super::*;
    #[test] fn sealed_files_are_never_mistaken() {
        let k = seal::random32(); let mut s = Store::default(); s.bookmarks.push(Bookmark { title: "SECRET".into(), ..Default::default() });
        let j = serde_json::to_vec(&s).unwrap(); let b = seal::seal(&k, "store.json", &j).unwrap();
        assert!(matches!(decode::<Store>(&b, "store.json", &Key::Ready(k)), Found::Ok(x, true) if x.bookmarks.len() == 1));
        assert!(matches!(decode::<Store>(&b, "store.json", &Key::Error), Found::Locked)); assert!(matches!(decode::<Store>(&b, "store.json", &Key::None), Found::Locked));
        assert!(matches!(decode::<Store>(&j, "store.json", &Key::Ready(k)), Found::Ok(_, false)), "older version's file still opens");
        assert!(matches!(decode::<Store>(b"{half", "store.json", &Key::Ready(k)), Found::Bad));
    }
}
