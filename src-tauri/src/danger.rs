//! "Dangerous site" warnings (phishing, malware, scams), decided on this device: the address you open is never sent anywhere.
//! The list is HaGeZi's Threat Intelligence Feeds, mini (GPLv3). One copy ships with each build; while the warning is on, Hush fetches a newer one once a day.
use parking_lot::RwLock;
use std::{hash::{Hash, Hasher}, sync::atomic::{AtomicBool, Ordering::SeqCst}, time::Duration};
use tauri::AppHandle;

pub static ON: AtomicBool = AtomicBool::new(true);
/// Sorted hashes of the listed names (1 MB instead of the 10 MB the names would take).
static LIST: RwLock<Vec<u64>> = RwLock::new(Vec::new());
/// Sites you chose to open anyway, until Hush closes.
static ALLOWED: RwLock<Vec<String>> = RwLock::new(Vec::new());
const URL: &str = "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/tif.mini-onlydomains.txt";

fn h(s: &str) -> u64 { let mut x = std::collections::hash_map::DefaultHasher::new(); s.hash(&mut x); x.finish() }
/// A list is only used if it looks right: big enough, and without names that would make it absurd (a broken or tampered copy).
fn parse(t: &str) -> Option<Vec<u64>> {
    const NEVER: &[&str] = &["google.com", "youtube.com", "github.com", "wikipedia.org", "microsoft.com", "apple.com", "amazon.com", "torproject.org", "duckduckgo.com", "com", "org", "net"];
    let mut v = Vec::with_capacity(130_000);
    for l in t.lines() { let l = l.trim(); if l.is_empty() || l.starts_with('#') { continue; }
        if NEVER.contains(&l) || !l.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-' | b'_')) { return None; } v.push(h(l)); }
    if v.len() < 20_000 || v.len() > 2_000_000 { return None; }
    v.sort_unstable(); v.dedup(); Some(v)
}
fn file(app: &AppHandle) -> std::path::PathBuf { crate::store::dir(app).join("danger.txt") }
/// Loads the newest copy and keeps it fresh. Runs on its own thread for as long as the app does.
pub fn start(app: AppHandle) { std::thread::spawn(move || {
    let saved = std::fs::read_to_string(file(&app)).ok().and_then(|t| parse(&t));
    if let Some(v) = saved.or_else(|| parse(include_str!("../lists/danger.dat"))) { *LIST.write() = v; }
    std::thread::sleep(Duration::from_secs(600));
    loop {
        let old = std::fs::metadata(file(&app)).and_then(|m| m.modified()).ok().and_then(|m| m.elapsed().ok()).map(|e| e.as_secs() > 86_000).unwrap_or(true);
        // Never while Tor is running: this request would go around it.
        if old && ON.load(SeqCst) && crate::tor::port().is_none() { let _ = refresh(&app); }
        std::thread::sleep(Duration::from_secs(3 * 3600));
    } }); }
pub fn refresh(app: &AppHandle) -> Result<(), String> {
    let t = ureq::get(URL).timeout(Duration::from_secs(60)).call().map_err(|e| e.to_string())?.into_string().map_err(|e| e.to_string())?;
    let v = parse(&t).ok_or("The list of dangerous sites looked wrong, so the old one was kept")?;
    std::fs::write(file(app), t).map_err(|e| e.to_string())?; *LIST.write() = v; Ok(())
}
pub fn allow(host: &str) { let mut a = ALLOWED.write(); if a.len() < 500 { a.push(host.to_ascii_lowercase()); } }
pub fn host_listed(host: &str) -> bool {
    if !ON.load(SeqCst) { return false; }
    let host = host.trim_end_matches('.').to_ascii_lowercase(); if ALLOWED.read().contains(&host) { return false; }
    let l = LIST.read(); let mut p = host.as_str();
    loop { if l.binary_search(&h(p)).is_ok() { return true; } match p.split_once('.') { Some((_, r)) if r.contains('.') => p = r, _ => return false } }
}
pub fn listed(url: &str) -> bool { url::Url::parse(url).ok().and_then(|u| u.host_str().map(host_listed)).unwrap_or(false) }
#[cfg(test)]
mod tests { use super::*;
    #[test] fn warns_only_about_listed_sites() {
        let t = include_str!("../lists/danger.dat"); let v = parse(t).expect("shipped list is usable"); let first = t.lines().find(|l| !l.starts_with('#')).unwrap().to_string(); *LIST.write() = v;
        assert!(host_listed(&first)); assert!(host_listed(&format!("login.{first}"))); assert!(host_listed(&first.to_uppercase()));
        for s in ["example.com", "en.wikipedia.org", "github.com", "paypal.com", "www.chase.com", "check.torproject.org", "localhost", ""] { assert!(!host_listed(s), "{s}"); }
        allow(&first); assert!(!host_listed(&first));
        assert!(parse("google.com\n").is_none()); assert!(parse(&format!("{t}\ngoogle.com\n")).is_none()); assert!(parse("<html>").is_none());
    } }
