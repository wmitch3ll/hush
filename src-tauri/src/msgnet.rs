//! Messenger network: WebSocket connections to Nostr relays, ALWAYS through Tor (no direct fallback).
//! The UI does all crypto (NIP-17/44/59, ui/vendor/nostr.js); Rust only carries opaque JSON frames.
use futures_util::{SinkExt, StreamExt};
use parking_lot::Mutex;
use std::collections::HashMap;
use std::sync::{Arc, LazyLock};
use tauri::{AppHandle, Emitter};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::Message;

static CONNS: LazyLock<Mutex<HashMap<u32, mpsc::UnboundedSender<Option<String>>>>> = LazyLock::new(Default::default);
static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(1);

fn ev(app: &AppHandle, id: u32, t: &str, d: &str) {
    let _ = app.emit("msg-ws", serde_json::json!({ "id": id, "t": t, "d": d }));
}

/// Open wss://relay through Tor. Returns a connection id; frames arrive as `msg-ws {id, t: open|msg|close, d}`.
#[tauri::command]
pub async fn msg_ws_open(app: AppHandle, url: String, lane: Option<String>) -> Result<u32, String> {
    let lane = match lane.as_deref() { None | Some("") => "ws", Some("out") => "ws-out", Some("sub") => "ws-sub", Some("bk") => "ws-bk", _ => return Err("bad lane".into()) };
    let u = url::Url::parse(&url).map_err(|e| e.to_string())?;
    if u.scheme() != "wss" { return Err("relays must use wss://".into()); }
    let host = u.host_str().ok_or("no host")?.to_string();
    let port = u.port().unwrap_or(443);
    let id = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let (tx, mut rx) = mpsc::unbounded_channel::<Option<String>>();
    CONNS.lock().insert(id, tx);
    tauri::async_runtime::spawn(async move {
        let r: Result<(), String> = async {
            // Connecting can hang for ever on a bad Tor circuit; give up after 75 s so the app retries with a fresh one.
            let up = async {
            let tor = crate::tor::connect(&app, &host, port, lane).await?;
            let mut roots = rustls::RootCertStore::empty();
            roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
            let cfg = rustls::ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
                .with_safe_default_protocol_versions().map_err(|e| e.to_string())?
                .with_root_certificates(roots).with_no_client_auth();
            let name = rustls::pki_types::ServerName::try_from(host.clone()).map_err(|e| e.to_string())?;
            let tls = tokio_rustls::TlsConnector::from(Arc::new(cfg)).connect(name, tor).await.map_err(|e| format!("TLS: {e}"))?;
            // A relay must not be able to fill the memory with one giant message (the default allows 64 MB).
            let mut limits = tokio_tungstenite::tungstenite::protocol::WebSocketConfig::default();
            limits.max_message_size = Some(2 << 20); limits.max_frame_size = Some(2 << 20);
            let (ws, _) = tokio_tungstenite::client_async_with_config(url.as_str(), tls, Some(limits)).await.map_err(|e| format!("WebSocket: {e}"))?;
            Ok::<_, String>(ws)
            };
            let ws = tokio::time::timeout(std::time::Duration::from_secs(75), up).await.map_err(|_| "Timed out reaching the relay through Tor".to_string())??;
            let (mut w, mut r) = ws.split();
            // Keep-alive: Tor circuits and NATs drop idle connections without telling us. Ping every 40 s; if nothing at all
            // (message, ping or pong) arrives for 120 s the link is dead, so close it and let the app reconnect.
            let mut beat = tokio::time::interval(std::time::Duration::from_secs(40));
            let mut last = std::time::Instant::now();
            ev(&app, id, "open", "");
            loop {
                tokio::select! {
                    out = rx.recv() => match out {
                        Some(Some(text)) => { w.send(Message::Text(text.into())).await.map_err(|e| e.to_string())?; }
                        _ => { let _ = w.close().await; break; }
                    },
                    _ = beat.tick() => {
                        if last.elapsed() > std::time::Duration::from_secs(120) { return Err("The connection went quiet".into()); }
                        w.send(Message::Ping(Vec::<u8>::new().into())).await.map_err(|e| e.to_string())?;
                    },
                    inc = r.next() => { last = std::time::Instant::now(); match inc {
                        Some(Ok(Message::Text(t))) => ev(&app, id, "msg", t.as_ref()),
                        Some(Ok(Message::Ping(p))) => { let _ = w.send(Message::Pong(p)).await; }
                        Some(Ok(Message::Close(_))) | None => break,
                        Some(Ok(_)) => {}
                        Some(Err(e)) => return Err(e.to_string()),
                    } }
                }
            }
            Ok(())
        }.await;
        CONNS.lock().remove(&id);
        ev(&app, id, "close", &r.err().unwrap_or_default());
    });
    Ok(id)
}
#[tauri::command]
pub fn msg_ws_send(id: u32, data: String) -> Result<(), String> {
    if data.len() > 512 * 1024 { return Err("too large".into()); }
    CONNS.lock().get(&id).ok_or("not connected")?.send(Some(data)).map_err(|_| "closed".to_string())
}
#[tauri::command]
pub fn msg_ws_close(id: u32) { if let Some(tx) = CONNS.lock().remove(&id) { let _ = tx.send(None); } }

// ---------- Encrypted file hosting (Blossom) over Tor ----------
// The UI encrypts files (AES-256-GCM) before they get here; servers only ever store random-looking bytes, and every
// request goes through Tor, so a server sees neither who uploads nor who downloads.
async fn tls_over_tor(app: &AppHandle, host: &str, port: u16, lane: &str) -> Result<tokio_rustls::client::TlsStream<arti_client::DataStream>, String> {
    let tor = crate::tor::connect(app, host, port, lane).await?;
    let mut roots = rustls::RootCertStore::empty();
    roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    let mut cfg = rustls::ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
        .with_safe_default_protocol_versions().map_err(|e| e.to_string())?
        .with_root_certificates(roots).with_no_client_auth();
    cfg.alpn_protocols = vec![b"http/1.1".to_vec()];
    let name = rustls::pki_types::ServerName::try_from(host.to_string()).map_err(|e| e.to_string())?;
    tokio_rustls::TlsConnector::from(Arc::new(cfg)).connect(name, tor).await.map_err(|e| format!("TLS: {e}"))
}
/// Minimal HTTPS/1.1 request over Tor (one request per connection). Returns (status, body).
pub async fn https(app: &AppHandle, method: &str, url: &str, headers: &[(String, String)], body: &[u8], max: usize) -> Result<(u16, Vec<u8>), String> {
    let limit = std::time::Duration::from_secs(if body.len() > 1 << 20 || max > 8 << 20 { 600 } else { 90 });
    tokio::time::timeout(limit, request(app, method, url, headers, body, max)).await.map_err(|_| "Timed out over Tor".to_string())?.map(|(s, _, b)| (s, b))
}
/// How far this device's clock is from a server's, in seconds (calls and linking codes depend on it being close).
#[tauri::command]
pub async fn net_clock(app: AppHandle) -> Result<i64, String> {
    let (_, head, _) = tokio::time::timeout(std::time::Duration::from_secs(90), request(&app, "HEAD", "https://mastodon.social/", &[], &[], 65_536)).await.map_err(|_| "Timed out over Tor".to_string())??;
    let date = head.lines().find_map(|l| l.split_once(':').filter(|(k, _)| k.eq_ignore_ascii_case("date")).map(|(_, v)| v.trim().to_string())).ok_or("no date in reply")?;
    let server = http_date(&date).ok_or("unreadable date")?;
    let mine = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|e| e.to_string())?.as_secs() as i64;
    Ok(mine - server)
}
/// "Wed, 23 Dec 2026 20:41:07 GMT" -> seconds since 1970.
fn http_date(s: &str) -> Option<i64> {
    let p: Vec<&str> = s.split_whitespace().collect();
    if p.len() < 5 { return None; }
    let d: i64 = p[1].parse().ok()?;
    let m = 1 + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].iter().position(|x| *x == p[2])? as i64;
    let y: i64 = p[3].parse().ok()?;
    let t: Vec<i64> = p[4].split(':').filter_map(|x| x.parse().ok()).collect();
    if t.len() != 3 { return None; }
    let y = if m <= 2 { y - 1 } else { y };
    let (era, yoe) = (y.div_euclid(400), y.rem_euclid(400));
    let doy = (153 * ((m + 9) % 12) + 2) / 5 + d - 1;
    let days = era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468;
    Some(days * 86400 + t[0] * 3600 + t[1] * 60 + t[2])
}
#[cfg(test)] mod clock_tests {
    #[test] fn reads_http_dates() {
        assert_eq!(super::http_date("Thu, 01 Jan 1970 00:00:00 GMT"), Some(0));
        assert_eq!(super::http_date("Wed, 23 Dec 2026 20:41:07 GMT"), Some(1798058467));
        assert_eq!(super::http_date("nonsense"), None);
    }
}
async fn request(app: &AppHandle, method: &str, url: &str, headers: &[(String, String)], body: &[u8], max: usize) -> Result<(u16, String, Vec<u8>), String> {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let u = url::Url::parse(url).map_err(|e| e.to_string())?;
    if u.scheme() != "https" { return Err("https only".into()); }
    let host = u.host_str().ok_or("no host")?.to_string();
    let mut s = tls_over_tor(app, &host, u.port().unwrap_or(443), if matches!(method, "PUT" | "DELETE") { "once" } else { "web" }).await?;   // two uploads never look like the same person
    let path = match u.query() { Some(q) => format!("{}?{}", u.path(), q), None => u.path().to_string() };
    let mut req = format!("{method} {path} HTTP/1.1\r\nHost: {host}\r\nUser-Agent: Mozilla/5.0\r\nAccept: */*\r\nConnection: close\r\nContent-Length: {}\r\n", body.len());
    for (k, v) in headers { if k.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') && !v.contains(['\r', '\n']) { req.push_str(&format!("{k}: {v}\r\n")); } }
    req.push_str("\r\n");
    s.write_all(req.as_bytes()).await.map_err(|e| e.to_string())?;
    if !body.is_empty() { s.write_all(body).await.map_err(|e| e.to_string())?; }
    s.flush().await.map_err(|e| e.to_string())?;
    let mut buf = Vec::new();
    let mut chunk = vec![0u8; 64 * 1024];
    loop {
        match s.read(&mut chunk).await { Ok(0) => break, Ok(n) => { buf.extend_from_slice(&chunk[..n]); if buf.len() > max + 64 * 1024 { return Err("response too large".into()); } }
            Err(e) if buf.is_empty() => return Err(e.to_string()), Err(_) => break }   // some servers drop TLS without close_notify
    }
    parse_response(&buf, method == "HEAD")
}
/// Split a raw HTTP reply into (status, headers, body). The bytes come from servers a stranger may have chosen, and a release build
/// stops completely on a panic, so nothing in here may index or add without checking.
fn parse_response(buf: &[u8], head_only: bool) -> Result<(u16, String, Vec<u8>), String> {
    let end = buf.windows(4).position(|w| w == b"\r\n\r\n").ok_or("bad response")?;
    let head = String::from_utf8_lossy(&buf[..end]).to_string();
    let status: u16 = head.split_whitespace().nth(1).and_then(|x| x.parse().ok()).ok_or("bad status")?;
    if head_only { return Ok((status, head, Vec::new())); }
    let lower = head.to_ascii_lowercase();
    let mut rest = buf.get(end + 4..).unwrap_or_default().to_vec();
    if lower.contains("transfer-encoding: chunked") {
        let mut out = Vec::new(); let mut left: &[u8] = &rest;
        loop {
            let nl = left.windows(2).position(|w| w == b"\r\n").ok_or("bad chunk")?;
            let n = usize::from_str_radix(String::from_utf8_lossy(&left[..nl]).split(';').next().unwrap_or("0").trim(), 16).map_err(|e| e.to_string())?;
            if n == 0 { break; }
            left = &left[nl + 2..];
            out.extend_from_slice(left.get(..n).ok_or("truncated")?);
            left = left.get(n..).and_then(|l| l.get(2..)).ok_or("truncated")?;
        }
        rest = out;
    } else if let Some(cl) = lower.lines().find_map(|l| l.strip_prefix("content-length:")).and_then(|v| v.trim().parse::<usize>().ok()) {
        rest.truncate(cl);
    }
    Ok((status, head, rest))
}
#[cfg(test)] mod hostile_reply_tests {
    use super::*;
    #[test] fn a_huge_chunk_size_is_an_error_not_a_crash() {
        for n in ["ffffffffffffffff", "fffffffffffffff0", "7fffffffffffffff", "-1", "", "zz"] {
            let r = format!("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n{n}\r\nhello\r\n0\r\n\r\n");
            assert!(parse_response(r.as_bytes(), false).is_err(), "{n}");
        }
        let ok = parse_response(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5;x=1\r\nhello\r\n1\r\n!\r\n0\r\n\r\n", false).unwrap();
        assert_eq!(ok.2, b"hello!");
    }
    /// Random damage to replies, pages, pictures and feeds: any answer is fine, a panic is not.
    #[test] fn random_garbage_never_panics() {
        let mut x = 0x9E3779B97F4A7C15u64; let mut rnd = move || { x ^= x << 13; x ^= x >> 7; x ^= x << 17; x };
        let seeds: Vec<Vec<u8>> = vec![
            b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n0\r\n\r\n".to_vec(), b"HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello".to_vec(),
            "<html><script>a</script><p>caf\u{e9} \u{1F600}</p><li>x<style>y</style><svg></svg><link rel=icon href='/a.png'>".as_bytes().to_vec(),
            vec![0xFF, 0xD8, 0xFF, 0xE1, 0, 8, b'E', b'x', b'i', b'f', 0, 0, 0xFF, 0xDA, 0, 2, 9, 9, 0xFF, 0xD9],
            [&[137u8, 80, 78, 71, 13, 10, 26, 10][..], &[0, 0, 0, 2, b't', b'E', b'X', b't', 1, 2, 0, 0, 0, 0, 0, 0, 0, 0, b'I', b'E', b'N', b'D', 0, 0, 0, 0]].concat(),
            b"Wed, 23 Dec 2026 20:41:07 GMT".to_vec()];
        for _ in 0..200_000 {
            let mut b = seeds[(rnd() % seeds.len() as u64) as usize].clone();
            for _ in 0..1 + rnd() % 4 { if b.is_empty() { break; } let i = (rnd() % b.len() as u64) as usize;
                match rnd() % 4 { 0 => b[i] = rnd() as u8, 1 => { b.remove(i); } 2 => b.insert(i, rnd() as u8), _ => b.truncate(i) } }
            let _ = parse_response(&b, false); let _ = crate::strip_jpeg(&b); let _ = crate::strip_png(&b);
            let t = String::from_utf8_lossy(&b); let _ = crate::html_to_text(&t); let _ = http_date(&t); let _ = attr(&t, "href");
            let _ = crate::public_https_host(&t); let _ = crate::resolve_with(&crate::store::Settings::default(), &t);
            #[cfg(desktop)] crate::extensions::fuzz_header(&b);
        }
    }
}
async fn put_blob(app: &AppHandle, server: &str, auth: &str, data: &[u8]) -> Result<serde_json::Value, String> {
    if data.len() > 120 << 20 { return Err("file too large".into()); }
    let url = format!("{}/upload", server.trim_end_matches('/'));
    let (st, body) = https(app, "PUT", &url, &[("Authorization".into(), format!("Nostr {auth}")), ("Content-Type".into(), "application/octet-stream".into())], data, 1 << 20).await?;
    if !(200..300).contains(&st) { return Err(format!("{} said {}: {}", server, st, String::from_utf8_lossy(&body).chars().take(160).collect::<String>())); }
    serde_json::from_slice(&body).map_err(|_| "bad reply from server".to_string())
}
/// Upload an (already encrypted) blob: raw request body, headers x-hush-server + x-hush-auth. Returns the server's JSON.
/// Some Android WebViews can't send raw bodies, so the bytes may also arrive as a JSON array of numbers or a base64 string; the headers
/// then come from `x-hush-*` or, failing that, the JSON object `{server, auth, data}`.
#[tauri::command]
pub async fn blob_put(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<serde_json::Value, String> {
    let h = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).map(str::to_string);
    let (mut server, mut auth) = (h("x-hush-server"), h("x-hush-auth"));
    let data: Vec<u8> = match request.body() {
        tauri::ipc::InvokeBody::Raw(d) => d.clone(),
        tauri::ipc::InvokeBody::Json(v) => {
            let from_val = |x: &serde_json::Value| -> Option<Vec<u8>> { use base64::Engine; match x {
                serde_json::Value::Array(a) => a.iter().map(|n| n.as_u64().filter(|n| *n < 256).map(|n| n as u8)).collect(),
                serde_json::Value::String(s) => base64::engine::general_purpose::STANDARD.decode(s).ok(), _ => None } };
            if let Some(d) = from_val(v) { d } else if let Some(d) = v.get("data").and_then(from_val) {
                if server.is_none() { server = v.get("server").and_then(|x| x.as_str()).map(str::to_string); }
                if auth.is_none() { auth = v.get("auth").and_then(|x| x.as_str()).map(str::to_string); } d
            } else { return Err("expected bytes".into()) }
        }
    };
    put_blob(&app, &server.ok_or("no server")?, &auth.ok_or("no auth")?, &data).await
}
/// Same upload with the bytes as base64 text and everything in ordinary arguments (works on every platform; used when raw bodies don't).
#[tauri::command]
pub async fn blob_put_b64(app: AppHandle, server: String, auth: String, data: String) -> Result<serde_json::Value, String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|_| "bad data".to_string())?;
    put_blob(&app, &server, &auth, &bytes).await
}
/// Take an upload down again (Blossom DELETE /<sha256>), through Tor.
#[tauri::command]
pub async fn blob_del(app: AppHandle, server: String, sha: String, auth: String) -> Result<(), String> {
    if sha.len() != 64 || !sha.chars().all(|c| c.is_ascii_hexdigit()) { return Err("bad hash".into()); }
    let (st, _) = https(&app, "DELETE", &format!("{}/{sha}", server.trim_end_matches('/')), &[("Authorization".into(), format!("Nostr {auth}"))], &[], 65_536).await?;
    if (200..300).contains(&st) { Ok(()) } else { Err(format!("server said {st}")) }
}
/// Download a blob through Tor; returns raw bytes (an ArrayBuffer in JS).
#[tauri::command]
pub async fn blob_get(app: AppHandle, url: String) -> Result<tauri::ipc::Response, String> {
    let (st, body) = https(&app, "GET", &url, &[], &[], 120 << 20).await?;
    if st == 301 || st == 302 || st == 307 || st == 308 { return Err("redirect not followed".into()); }
    if !(200..300).contains(&st) { return Err(format!("download failed ({st})")); }
    Ok(tauri::ipc::Response::new(body))
}

/// Public posts from open networks for Echo's Discover feed (Bluesky, Mastodon), fetched through Tor so those
/// services never see your IP. Read-only GETs to a fixed list of public servers; returns the JSON reply as text.
pub const PUBLIC_FEED_HOSTS: &[&str] = &["public.api.bsky.app", "mastodon.social", "mastodon.online", "mstdn.social", "mastodon.world", "fosstodon.org", "flipboard.social", "newsie.social", "mas.to", "hachyderm.io", "infosec.exchange", "techhub.social", "journa.host", "press.coop"];
pub fn public_feed_ok(url: &str) -> bool {
    url::Url::parse(url).ok().filter(|u| u.scheme() == "https" && u.port().is_none())
        .and_then(|u| u.host_str().map(|h| PUBLIC_FEED_HOSTS.contains(&h) && (u.path().starts_with("/xrpc/app.bsky.") || u.path().starts_with("/api/v1/")))).unwrap_or(false)
}
#[tauri::command]
pub async fn public_feed(app: AppHandle, url: String) -> Result<String, String> {
    if !public_feed_ok(&url) { return Err("not an allowed public feed address".into()); }
    let (st, body) = https(&app, "GET", &url, &[("Accept".into(), "application/json".into())], &[], 4 << 20).await?;
    if !(200..300).contains(&st) { return Err(format!("feed error ({st})")); }
    String::from_utf8(body).map_err(|_| "bad reply".into())
}
/// Live scores for the start-page widget. Read-only GET of ESPN's public scoreboard (no account, no key). Unlike the
/// messenger this goes direct (not over Tor) so scores stay fast, so ESPN can see your IP; the widget is off unless you turn it on.
/// Only a fixed list of leagues and a plain YYYYMMDD date are accepted, so this can't be used to fetch anything else.
pub fn scores_url(league: &str, date: Option<&str>) -> Option<String> {
    let (sport, lg, extra) = match league {
        "nfl" => ("football", "nfl", ""), "cfb" => ("football", "college-football", "&groups=80"),
        "nba" => ("basketball", "nba", ""), "cbb" => ("basketball", "mens-college-basketball", "&groups=50"), "wcbb" => ("basketball", "womens-college-basketball", "&groups=50"),
        "nhl" => ("hockey", "nhl", ""), "mlb" => ("baseball", "mlb", ""), "mls" => ("soccer", "usa.1", ""), _ => return None };
    let d = match date { Some(d) if d.len() == 8 && d.bytes().all(|b| b.is_ascii_digit()) => format!("&dates={d}"), Some(_) => return None, None => String::new() };
    Some(format!("https://site.api.espn.com/apis/site/v2/sports/{sport}/{lg}/scoreboard?limit=300{extra}{d}"))
}
/// Headlines for a league from ESPN's public news feed (fixed leagues only, like scores).
pub fn news_url(league: &str) -> Option<String> {
    let (sport, lg) = match league { "nfl" => ("football", "nfl"), "cfb" => ("football", "college-football"), "nba" => ("basketball", "nba"), "cbb" => ("basketball", "mens-college-basketball"),
        "wcbb" => ("basketball", "womens-college-basketball"), "nhl" => ("hockey", "nhl"), "mlb" => ("baseball", "mlb"), "mls" => ("soccer", "usa.1"), _ => return None };
    Some(format!("https://site.api.espn.com/apis/site/v2/sports/{sport}/{lg}/news?limit=12"))
}
#[tauri::command]
pub async fn news_get(league: String) -> Result<String, String> {
    let url = news_url(&league).ok_or("not a supported league")?;
    tauri::async_runtime::spawn_blocking(move || match ureq::get(&url).set("Accept", "application/json").timeout(std::time::Duration::from_secs(10)).call() {
        Ok(r) => r.into_string().map_err(|_| "bad reply".to_string()), Err(_) => Err("couldn't reach the news service".to_string()) }).await.map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn scores_get(league: String, date: Option<String>) -> Result<String, String> {
    let url = scores_url(&league, date.as_deref()).ok_or("not a supported league")?;
    tauri::async_runtime::spawn_blocking(move || {
        match ureq::get(&url).set("Accept", "application/json").timeout(std::time::Duration::from_secs(10)).call() {
            Ok(r) => r.into_string().map_err(|_| "bad reply".to_string()),
            Err(ureq::Error::Status(st, _)) => Err(format!("scores error ({st})")),
            Err(_) => Err("couldn't reach the scores service".to_string()) } }).await.map_err(|e| e.to_string())?
}
#[cfg(test)] mod scores_tests {
    #[test] fn only_known_leagues_and_dates() {
        assert!(super::scores_url("nfl", None).unwrap().starts_with("https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard"));
        assert!(super::scores_url("nba", Some("20261107")).unwrap().ends_with("&dates=20261107"));
        assert!(super::scores_url("evil", None).is_none());
        assert!(super::news_url("nba").unwrap().ends_with("/basketball/nba/news?limit=12") && super::news_url("x/../y").is_none());
        assert!(super::scores_url("nfl", Some("2026/../x")).is_none());
        assert!(super::scores_url("nfl", Some("2026110a")).is_none());
    }
}
/// Cloud assistant (Groq, with the user's own free key). path = "chat/completions" (POST body) or "models" (GET).
/// Tries Tor first (Groq never sees your IP); Groq's firewall often blocks Tor, so on any refusal it goes direct.
/// Returns {"via":"tor"|"direct","body":"…"}. Only ever talks to api.groq.com/openai/v1; the key goes only to Groq.
#[tauri::command]
pub async fn groq_chat(app: AppHandle, key: String, body: Option<String>, direct: Option<bool>, path: Option<String>, only_tor: Option<bool>) -> Result<serde_json::Value, String> {
    let only_tor = only_tor.unwrap_or(false); let direct = if only_tor { None } else { direct };
    if key.len() < 20 || key.len() > 200 || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') { return Err("That doesn’t look like a Groq key".into()); }
    let path = path.unwrap_or_else(|| "chat/completions".into());
    if path != "chat/completions" && path != "models" { return Err("not allowed".into()); }
    let body = body.unwrap_or_default(); if body.len() > 400_000 { return Err("too much text".into()); }
    let url = format!("https://api.groq.com/openai/v1/{path}");
    let method = if path == "models" { "GET" } else { "POST" };
    let check = |st: u16, txt: &str| -> Result<(), String> {
        if st == 401 { return Err("Groq didn’t accept the key — check it and paste it again".into()); }
        if st == 429 { return Err("You’ve hit Groq’s free limit for now — try again in a minute (or tomorrow)".into()); }
        if !(200..300).contains(&st) {
            let msg = serde_json::from_str::<serde_json::Value>(txt).ok().and_then(|j| j["error"]["message"].as_str().map(str::to_string)).unwrap_or_else(|| txt.chars().take(160).collect());
            return Err(format!("Groq error {st}: {msg}")); }
        Ok(()) };
    if direct != Some(true) {
        let hs = [("Authorization".to_string(), format!("Bearer {key}")), ("Content-Type".into(), "application/json".into()), ("Accept".into(), "application/json".into())];
        if let Ok((st, out)) = https(&app, method, &url, &hs, body.as_bytes(), 2 << 20).await {
            let txt = String::from_utf8_lossy(&out).to_string();
            // A real answer from Groq's API (JSON) is final; anything else (firewall page, 403/404 from the edge) → go direct.
            let api = txt.trim_start().starts_with('{') && (st == 401 || st == 429 || (200..300).contains(&st));
            if api { check(st, &txt)?; return Ok(serde_json::json!({ "via": "tor", "body": txt })); }
        }
    }
    if only_tor { return Err("Groq couldn’t be reached through Tor. Leave Tor to let the assistant connect directly.".into()); }
    let (k, b, u, m) = (key.clone(), body.clone(), url.clone(), method);
    let (st, txt) = tauri::async_runtime::spawn_blocking(move || {
        let req = if m == "GET" { ureq::get(&u) } else { ureq::post(&u) }
            .set("Authorization", &format!("Bearer {k}")).set("Content-Type", "application/json").set("Accept", "application/json").timeout(std::time::Duration::from_secs(60));
        match if m == "GET" { req.call() } else { req.send_string(&b) } {
            Ok(r) => { let st = r.status(); (st, r.into_string().unwrap_or_default()) }
            Err(ureq::Error::Status(st, r)) => (st, r.into_string().unwrap_or_default()),
            Err(e) => (0, e.to_string()) } }).await.map_err(|e| e.to_string())?;
    if st == 0 { return Err(format!("Couldn’t reach Groq: {txt}")); }
    check(st, &txt)?;
    Ok(serde_json::json!({ "via": "direct", "body": txt }))
}
#[cfg(test)] mod feed_tests {
    #[test] fn only_public_feed_reads() {
        assert!(super::public_feed_ok("https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=nasa.gov&limit=5"));
        assert!(super::public_feed_ok("https://mastodon.social/api/v1/accounts/lookup?acct=Gargron"));
        assert!(!super::public_feed_ok("https://evil.example/api/v1/x"));
        assert!(!super::public_feed_ok("http://mastodon.social/api/v1/x"));
        assert!(!super::public_feed_ok("https://mastodon.social/oauth/token"));
    }
}


// ---------- Site icons for bookmarks ----------
// Fetched through Tor (the site never learns it came from your device) for sites you bookmarked; only the page's own
// <link rel=icon> or /favicon.ico is read. The UI shrinks it and keeps it on the device.
fn attr(tag: &str, name: &str) -> Option<String> {
    let lower = tag.to_ascii_lowercase(); let mut from = 0;
    while let Some(i) = lower[from..].find(name) { let at = from + i; from = at + name.len();
        let before = lower[..at].chars().last().unwrap_or(' '); if !(before.is_whitespace() || before == '"' || before == '\'') { continue; }
        let rest = tag[from..].trim_start(); let Some(rest) = rest.strip_prefix('=') else { continue }; let rest = rest.trim_start();
        let (q, body) = match rest.chars().next() { Some(c @ ('"' | '\'')) => (Some(c), &rest[1..]), _ => (None, rest) };
        let end = match q { Some(c) => body.find(c), None => body.find(|c: char| c.is_whitespace() || c == '>') }.unwrap_or(body.len());
        return Some(body[..end].to_string()); }
    None
}
#[tauri::command]
pub async fn site_icon(app: AppHandle, host: String) -> Result<tauri::ipc::Response, String> {
    if host.len() > 100 || host.is_empty() || !host.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-') || !host.contains('.') { return Err("bad host".into()); }
    let base = url::Url::parse(&format!("https://{host}/")).map_err(|e| e.to_string())?;
    let mut cands: Vec<String> = Vec::new();
    if let Ok((200, body)) = https(&app, "GET", base.as_str(), &[], &[], 400_000).await {
        let html = String::from_utf8_lossy(&body[..body.len().min(200_000)]).to_string(); let lower = html.to_ascii_lowercase(); let mut at = 0;
        while let Some(i) = lower[at..].find("<link") { let st = at + i; let en = lower[st..].find('>').map(|e| st + e).unwrap_or(lower.len()); at = en.max(st + 5);
            let tag = &html[st..en.min(html.len())]; let rel = attr(tag, "rel").unwrap_or_default().to_ascii_lowercase();
            if rel.contains("icon") { if let Some(h) = attr(tag, "href") { if let Ok(u) = base.join(&h) { if u.scheme() == "https" && u.host_str().map_or(false, |x| x == host || x.ends_with(&format!(".{host}")) || host.ends_with(&format!(".{x}")) || true) { cands.push(u.to_string()); } } } } }
    }
    cands.push(base.join("/favicon.ico").map_err(|e| e.to_string())?.to_string());
    for c in cands.into_iter().take(4) {
        if let Ok((200, b)) = https(&app, "GET", &c, &[], &[], 250_000).await { if b.len() > 60 && !b.starts_with(b"<!") && !b.starts_with(b"<html") { return Ok(tauri::ipc::Response::new(b)); } }
    }
    Err("no icon".into())
}

// ---------- Secrets (the Murmur / Echo identity key) in the OS vault ----------
// Windows: DPAPI (encrypted to your Windows account). Other desktops: a file only your user can read.
// Android uses the Keystore from Kotlin (TabsPlugin.secretGet/Set), not these commands.
fn secret_path(app: &AppHandle, name: &str) -> Result<std::path::PathBuf, String> {
    use tauri::Manager;
    if name.is_empty() || name.len() > 40 || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') { return Err("bad name".into()); }
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?.join("vault");
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d.join(format!("{name}.bin")))
}
#[cfg(windows)]
fn dpapi(data: &[u8], decrypt: bool) -> Result<Vec<u8>, String> {
    use windows::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN};
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    unsafe {
        let inb = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
        let mut out = CRYPT_INTEGER_BLOB::default();
        if decrypt { CryptUnprotectData(&inb, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out) }
        else { CryptProtectData(&inb, windows::core::w!("Hush"), None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out) }.map_err(|e| e.to_string())?;
        let v = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(out.pbData as _)));
        Ok(v)
    }
}
#[tauri::command]
pub fn secret_set(app: AppHandle, name: String, value: String) -> Result<(), String> {
    let p = secret_path(&app, &name)?;
    #[cfg(windows)] let bytes = dpapi(value.as_bytes(), false)?;
    #[cfg(not(windows))] let bytes = value.into_bytes();
    // Written next to the old one and swapped in: these files hold the keys to everything else, so a power cut must not leave half of one.
    use std::io::Write;
    let tmp = p.with_extension("new"); let mut o = std::fs::OpenOptions::new(); o.write(true).create(true).truncate(true);
    #[cfg(unix)] { use std::os::unix::fs::OpenOptionsExt; o.mode(0o600); }
    let mut f = o.open(&tmp).map_err(|e| e.to_string())?; f.write_all(&bytes).and_then(|_| f.sync_all()).map_err(|e| e.to_string())?; drop(f);
    std::fs::rename(&tmp, &p).map_err(|e| e.to_string())
}
#[tauri::command]
pub fn secret_get(app: AppHandle, name: String) -> Result<Option<String>, String> {
    let p = secret_path(&app, &name)?;
    let bytes = match std::fs::read(&p) { Ok(b) => b, Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None), Err(e) => return Err(e.to_string()) };
    #[cfg(windows)] let bytes = dpapi(&bytes, true)?;
    String::from_utf8(bytes).map(Some).map_err(|e| e.to_string())
}
#[tauri::command]
pub fn secret_del(app: AppHandle, name: String) -> Result<(), String> { let p = secret_path(&app, &name)?; let _ = std::fs::remove_file(p); Ok(()) }
