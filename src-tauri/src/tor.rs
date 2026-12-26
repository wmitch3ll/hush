//! Tor, built in (Arti — the Tor Project's Rust implementation). Nothing to install.
//! Hush runs a small SOCKS5 proxy on 127.0.0.1 that sends every connection through Tor.
//! Desktop: Tor tabs (their own profile, routed through the proxy). Android: Tor mode (whole app).
use arti_client::{config::TorClientConfigBuilder, IsolationToken, StreamPrefs, TorClient};
use parking_lot::Mutex;
use futures_util::StreamExt;
use std::sync::atomic::{AtomicU32, Ordering::SeqCst};
use std::sync::{Arc, LazyLock};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
#[cfg(unix)] use crate::tor_net::Rt;
#[cfg(not(unix))] use tor_rtcompat::PreferredRuntime as Rt;

#[derive(Default)]
struct Tor { client: Option<Arc<TorClient<Rt>>>, port: u16, iso: Option<IsolationToken>, starting: bool }
static TOR: LazyLock<Mutex<Tor>> = LazyLock::new(Default::default);

fn status(app: &AppHandle, state: &str, msg: &str) {
    let _ = app.emit("tor-status", serde_json::json!({ "state": state, "msg": msg, "port": TOR.lock().port }));
}

/// Start Tor (if needed) and return the local SOCKS port. Bootstrapping takes ~5–30 s the first time.
///
/// The start-up runs as its own task. Callers only wait for it, so a caller that gives up (a relay connection has a
/// shorter time limit than Tor's first start) cannot cancel it half way and leave Tor marked "starting" for ever.
#[tauri::command]
pub async fn tor_start(app: AppHandle) -> Result<u16, String> {
    {
        let mut t = TOR.lock();
        if t.client.is_some() && t.port != 0 { return Ok(t.port); }
        if !t.starting {
            t.starting = true;
            *LAST_ERR.lock() = None;
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let r = match tokio::time::timeout(std::time::Duration::from_secs(180), start(&app)).await {
                    Ok(r) => r,
                    Err(_) => Err(format!("Tor took too long to connect{} — check your internet connection, VPN, firewall and that the clock is right", LAST_STEP.lock().as_deref().map(|s| format!(" ({s})")).unwrap_or_default())),
                };
                if r.is_err() { note_failure(&app); } else { FAILS.store(0, SeqCst); }
                *LAST_ERR.lock() = r.as_ref().err().cloned();
                TOR.lock().starting = false;
                match &r { Ok(_) => status(&app, "ready", "Connected to Tor"), Err(e) => status(&app, "error", e) }
            });
        }
    }
    while TOR.lock().starting { tokio::time::sleep(std::time::Duration::from_millis(300)).await; }
    let t = TOR.lock();
    if t.client.is_some() && t.port != 0 { return Ok(t.port); }
    Err(LAST_ERR.lock().clone().unwrap_or_else(|| "Couldn’t reach Tor".into()))
}
static LAST_ERR: LazyLock<Mutex<Option<String>>> = LazyLock::new(Default::default);
static LAST_STEP: LazyLock<Mutex<Option<String>>> = LazyLock::new(Default::default);
static FAILS: AtomicU32 = AtomicU32::new(0);
/// Two failed starts in a row: throw away the downloaded directory cache, in case it is damaged. It is fetched again.
fn note_failure(app: &AppHandle) {
    if FAILS.fetch_add(1, SeqCst) >= 1 {
        if let Ok(d) = app.path().app_data_dir() { let _ = std::fs::remove_dir_all(d.join("tor").join("cache")); }
        FAILS.store(0, SeqCst);
    }
}
async fn start(app: &AppHandle) -> Result<u16, String> {
    status(app, "starting", "Connecting to the Tor network…");
    *LAST_STEP.lock() = None;
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?.join("tor");
    let mut cb = TorClientConfigBuilder::from_directories(base.join("state"), base.join("cache"));
    // The folders are inside Hush's own app-data folder; skip Arti's Unix-style permission checks (they fail on Android/Windows).
    cb.storage().permissions().dangerously_trust_everyone();
    let cfg = cb.build().map_err(|e| e.to_string())?;
    #[cfg(unix)] let builder = TorClient::with_runtime(crate::tor_net::runtime().map_err(|e| e.to_string())?);
    #[cfg(not(unix))] let builder = TorClient::builder();
    let client = builder.config(cfg).create_unbootstrapped().map_err(|e| format!("Couldn’t start Tor: {e}"))?;
    let mut progress = client.bootstrap_events();
    let a = app.clone();
    let watch = tauri::async_runtime::spawn(async move {
        let mut shown = 101;
        while let Some(p) = progress.next().await {
            let pct = (p.as_frac() * 100.0) as u32;
            *LAST_STEP.lock() = Some(match p.blocked() { Some(b) => format!("stopped at {pct}%: {b}"), None => format!("reached {pct}%") });
            if pct != shown { shown = pct; status(&a, "starting", &format!("Connecting to the Tor network… {pct}%")); }
        }
    });
    let done = client.bootstrap().await.map_err(|e| format!("Couldn’t reach Tor: {e}"));
    watch.abort();
    done?;
    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    { let mut t = TOR.lock(); t.client = Some(client); t.port = port; t.iso = Some(IsolationToken::new()); }
    tauri::async_runtime::spawn(async move {
        loop {
            match listener.accept().await {
                Ok((sock, peer)) => { if peer.ip().is_loopback() { tokio::spawn(async move { let _ = serve(sock).await; }); } }
                // One failed accept (out of file handles, a dropped connection) must not close the proxy for good.
                Err(_) => tokio::time::sleep(std::time::Duration::from_millis(200)).await,
            }
        }
    });
    Ok(port)
}

/// Every site you open in a Tor tab gets a route (and so an address) of its own: two sites can't recognise you by sharing one.
/// Things from other places that pages load (scripts, pictures) keep the common route; a route per server would make pages crawl.
static SITES: LazyLock<Mutex<std::collections::HashMap<String, IsolationToken>>> = LazyLock::new(Default::default);
/// "news.bbc.co.uk" -> "bbc.co.uk". Rough on purpose: a wrong guess only means two names share a route.
fn site(host: &str) -> String {
    let h = host.trim_end_matches('.').to_ascii_lowercase(); let p: Vec<&str> = h.split('.').collect();
    if p.len() < 3 || h.parse::<std::net::IpAddr>().is_ok() { return h; }
    let n = if p[p.len() - 1].len() == 2 && p[p.len() - 2].len() <= 3 { 3 } else { 2 }; p[p.len() - n..].join(".")
}
pub fn visit(host: &str) { if host.is_empty() { return; } let mut s = SITES.lock(); if s.len() > 2000 { s.clear(); } s.entry(site(host)).or_insert_with(IsolationToken::new); }
#[cfg(test)]
mod tests { use super::*;
    #[test] fn routes_per_site() {
        assert_eq!(site("www.example.com"), "example.com"); assert_eq!(site("news.bbc.co.uk"), "bbc.co.uk"); assert_eq!(site("192.168.1.1"), "192.168.1.1"); assert_eq!(site("abc.onion"), "abc.onion");
        visit("a.first.example"); visit("second.example"); let s = SITES.lock(); assert!(s["first.example"] != s["second.example"]); assert!(!s.contains_key("third.example"));
    }
    #[test] fn lanes_never_share_a_route() {
        let t = |l, h| lane_token(l, h);
        assert!(t("ws", "relay.a.example") == t("ws", "relay.a.example")); assert!(t("ws", "relay.a.example") != t("ws-out", "relay.a.example"));
        assert!(t("ws", "relay.a.example") != t("ws", "relay.b.test")); assert!(t("ws", "relay.p.example") != t("web", "files.p.example")); assert!(t("once", "x.example") != t("once", "x.example"));
    } }

/// New identity: every new connection uses fresh Tor circuits (new exit, new IP). Tabs should be reloaded.
#[tauri::command]
pub async fn tor_new_identity(app: AppHandle) -> Result<(), String> {
    let mut t = TOR.lock();
    if t.client.is_none() { return Err("Tor isn’t on".into()); }
    t.iso = Some(IsolationToken::new());
    drop(t); SITES.lock().clear();
    LANES.lock().clear();   // Murmur's connections too (they reconnect on fresh circuits)
    status(&app, "ready", "New identity — reload pages to use it");
    Ok(())
}
#[tauri::command]
pub fn tor_state() -> serde_json::Value {
    let t = TOR.lock();
    serde_json::json!({ "on": t.client.is_some(), "port": t.port, "starting": t.starting })
}
/// A direct Tor stream to host:port (used by the messenger; always isolated from browsing circuits).
/// `lane` says what it is for. Every lane has a route of its own to every site, so a server (or two run by the same people) can't tell that
/// your inbox, the messages you send, your backup and your uploads belong together. "once" is a fresh route each time.
pub async fn connect(app: &AppHandle, host: &str, port: u16, lane: &str) -> Result<arti_client::DataStream, String> {
    if TOR.lock().client.is_none() { tor_start(app.clone()).await?; }
    let client = TOR.lock().client.clone().ok_or("Tor isn’t connected")?;
    let mut prefs = StreamPrefs::new();
    prefs.set_isolation(lane_token(lane, host));
    client.connect_with_prefs((host, port), &prefs).await.map_err(|e| format!("Tor couldn’t reach {host}: {e}"))
}
static LANES: LazyLock<Mutex<std::collections::HashMap<String, IsolationToken>>> = LazyLock::new(Default::default);
fn lane_token(lane: &str, host: &str) -> IsolationToken {
    if lane == "once" { return IsolationToken::new(); }
    let mut l = LANES.lock(); if l.len() > 1000 { l.clear(); } *l.entry(format!("{lane}|{}", site(host))).or_insert_with(IsolationToken::new)
}
pub fn port() -> Option<u16> { let t = TOR.lock(); (t.client.is_some() && t.port != 0).then_some(t.port) }


/// Minimal SOCKS5 (no auth, CONNECT only) -> Tor stream. Hostnames are resolved by Tor (no DNS leaks).
async fn serve(mut s: TcpStream) -> std::io::Result<()> {
    let mut b = [0u8; 2];
    s.read_exact(&mut b).await?;
    if b[0] != 5 { return Ok(()); }
    let mut m = vec![0u8; b[1] as usize]; s.read_exact(&mut m).await?;
    s.write_all(&[5, 0]).await?;
    let mut h = [0u8; 4]; s.read_exact(&mut h).await?;
    if h[1] != 1 { s.write_all(&[5, 7, 0, 1, 0, 0, 0, 0, 0, 0]).await?; return Ok(()); }   // only CONNECT
    let host = match h[3] {
        1 => { let mut a = [0u8; 4]; s.read_exact(&mut a).await?; std::net::Ipv4Addr::from(a).to_string() }
        3 => { let mut l = [0u8; 1]; s.read_exact(&mut l).await?; let mut d = vec![0u8; l[0] as usize]; s.read_exact(&mut d).await?; String::from_utf8_lossy(&d).into_owned() }
        4 => { let mut a = [0u8; 16]; s.read_exact(&mut a).await?; std::net::Ipv6Addr::from(a).to_string() }
        _ => return Ok(()),
    };
    let mut p = [0u8; 2]; s.read_exact(&mut p).await?;
    let port = u16::from_be_bytes(p);
    let (client, iso) = { let t = TOR.lock(); (t.client.clone(), t.iso) };
    let Some(client) = client else { s.write_all(&[5, 1, 0, 1, 0, 0, 0, 0, 0, 0]).await?; return Ok(()) };
    let mut prefs = StreamPrefs::new();
    let own = SITES.lock().get(&site(&host)).copied();
    if let Some(i) = own.or(iso) { prefs.set_isolation(i); }
    prefs.connect_to_onion_services(arti_client::config::BoolOrAuto::Explicit(true));   // .onion sites
    match client.connect_with_prefs((host.as_str(), port), &prefs).await {
        Ok(tor) => {
            s.write_all(&[5, 0, 0, 1, 0, 0, 0, 0, 0, 0]).await?;
            let (mut tr, mut tw) = tokio::io::split(tor);
            let (mut sr, mut sw) = s.into_split();
            let up = async { let r = tokio::io::copy(&mut sr, &mut tw).await; let _ = tw.shutdown().await; r };
            let down = async { let r = tokio::io::copy(&mut tr, &mut sw).await; let _ = sw.shutdown().await; r };
            let _ = tokio::join!(up, down);
        }
        Err(_) => { s.write_all(&[5, 4, 0, 1, 0, 0, 0, 0, 0, 0]).await?; }
    }
    Ok(())
}
