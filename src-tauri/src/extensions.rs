//! Desktop browser extensions (Windows WebView2): install Chrome Web Store extensions as unpacked folders in
//! <app data>/extensions/<id>/, loaded into every tab. Each extension keeps its Web Store ID (the publisher's public key
//! from the .crx is written into manifest.json), so chrome-extension://<id>/ pages and the extension's own data work.
use serde_json::{json, Value};
use std::{fs, io::Read, path::PathBuf};
use tauri::AppHandle;

pub fn dir(app: &AppHandle) -> PathBuf { let d = crate::store::dir(app).join("extensions"); let _ = fs::create_dir_all(&d); d }

/// Chrome extension IDs are 32 letters a–p.
fn is_id(s: &str) -> bool { s.len() == 32 && s.bytes().all(|b| (b'a'..=b'p').contains(&b)) }
fn id_from(input: &str) -> Option<String> {
    let t = input.trim().trim_end_matches('/');
    if is_id(t) { return Some(t.to_string()); }
    t.split(['/', '?', '#']).find(|p| is_id(p)).map(str::to_string)
}
fn id_of_key(key: &[u8]) -> String {
    use sha2::Digest;
    sha2::Sha256::digest(key)[..16].iter().flat_map(|b| [b >> 4, b & 15]).map(|n| (b'a' + n) as char).collect()
}
/// Minimal protobuf walk over the CRX3 header: CrxFileHeader { 2 (RSA) | 3 (ECDSA): AsymmetricKeyProof { 1: public_key, 2: signature }, 10000: signed_header_data }.
fn crx_parts(h: &[u8]) -> (Vec<(u64, Vec<u8>, Vec<u8>)>, Vec<u8>) {
    fn varint(b: &[u8], i: &mut usize) -> Option<u64> { let (mut v, mut s) = (0u64, 0); loop { let x = *b.get(*i)?; *i += 1; v |= ((x & 0x7f) as u64) << s; if x < 0x80 { return Some(v); } s += 7; if s > 63 { return None; } } }
    fn fields(b: &[u8]) -> Vec<(u64, Vec<u8>)> { let mut out = vec![]; let mut i = 0;
        while i < b.len() { let Some(tag) = varint(b, &mut i) else { break }; match tag & 7 {
            0 => { if varint(b, &mut i).is_none() { break } }
            2 => { let Some(n) = varint(b, &mut i) else { break }; let Some(e) = usize::try_from(n).ok().and_then(|n| i.checked_add(n)).filter(|e| *e <= b.len()) else { break }; out.push((tag >> 3, b[i..e].to_vec())); i = e; }
            5 => i += 4, 1 => i += 8, _ => break } }
        out }
    let all = fields(h); let one = |v: &[(u64, Vec<u8>)], n: u64| v.iter().find(|(f, _)| *f == n).map(|(_, b)| b.clone()).unwrap_or_default();
    (all.iter().filter(|(f, _)| *f == 2 || *f == 3).map(|(f, p)| { let p = fields(p); (*f, one(&p, 1), one(&p, 2)) }).collect(), one(&all, 10000))
}
/// The bare key inside a DER SubjectPublicKeyInfo: SEQUENCE { SEQUENCE algorithm, BIT STRING key }.
fn bare_key(der: &[u8]) -> Option<&[u8]> {
    fn tlv(b: &[u8]) -> Option<(u8, &[u8], &[u8])> { let (t, l) = (*b.first()?, *b.get(1)? as usize);
        let (n, at) = if l < 0x80 { (l, 2) } else { let c = l & 0x7f; if c == 0 || c > 3 { return None; } (b.get(2..2 + c)?.iter().fold(0, |a, x| a << 8 | *x as usize), 2 + c) };
        Some((t, b.get(at..at + n)?, &b[at + n..])) }
    let (0x30, inner, _) = tlv(der)? else { return None }; let (0x30, _, rest) = tlv(inner)? else { return None };
    let (0x03, bits, _) = tlv(rest)? else { return None }; bits.strip_prefix(&[0])
}
/// Checks a package end to end: the key must belong to this extension ID, and that key must have signed exactly these contents. Returns the key and the zip.
fn verify_crx<'a>(bytes: &'a [u8], id: &str) -> Result<(Vec<u8>, &'a [u8]), String> {
    use ring::signature as sg;
    if bytes.len() < 16 || &bytes[..4] != b"Cr24" { return Err("That isn't an extension package (is the ID right?)".into()); }
    let int = |at: usize| u32::from_le_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]]);
    if int(4) != 3 { return Err("Unsupported extension format".into()); }
    let end = 12usize.checked_add(int(8) as usize).ok_or("Damaged extension package")?;
    let (header, archive) = (bytes.get(12..end).ok_or("Damaged extension package")?, &bytes[end..]);
    let (proofs, signed) = crx_parts(header);
    let msg = [b"CRX3 SignedData\0".as_slice(), &(signed.len() as u32).to_le_bytes(), &signed, archive].concat();
    for (kind, key, sig) in proofs { if id_of_key(&key) != id { continue; } let Some(raw) = bare_key(&key) else { continue };
        let alg: &dyn sg::VerificationAlgorithm = if kind == 2 { &sg::RSA_PKCS1_1024_8192_SHA256_FOR_LEGACY_USE_ONLY } else { &sg::ECDSA_P256_SHA256_ASN1 };
        if sg::UnparsedPublicKey::new(alg, raw).verify(&msg, &sig).is_ok() { return Ok((key, archive)); } }
    Err("The package isn't signed by this extension's publisher, so it wasn't installed".into())
}
#[cfg(test)] pub fn fuzz_header(b: &[u8]) { let _ = crx_parts(b); let _ = bare_key(b); let _ = verify_crx(b, "a"); }
fn localized(dir: &PathBuf, m: &Value, field: &str) -> String {
    let v = m[field].as_str().unwrap_or("").to_string();
    let Some(key) = v.strip_prefix("__MSG_").and_then(|x| x.strip_suffix("__")) else { return v };
    let loc = m["default_locale"].as_str().unwrap_or("en");
    fs::read_to_string(dir.join("_locales").join(loc).join("messages.json")).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|j| j.as_object().and_then(|o| o.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v["message"].as_str().unwrap_or("").to_string())))
        .unwrap_or(v)
}
fn describe(id: &str, d: &PathBuf) -> Option<Value> {
    let m: Value = serde_json::from_str(&fs::read_to_string(d.join("manifest.json")).ok()?).ok()?;
    let popup = m["action"]["default_popup"].as_str().or(m["browser_action"]["default_popup"].as_str()).map(str::to_string);
    let options = m["options_ui"]["page"].as_str().or(m["options_page"].as_str()).map(str::to_string);
    Some(json!({ "id": id, "name": localized(d, &m, "name"), "version": m["version"], "popup": popup, "options": options }))
}
pub fn installed(app: &AppHandle, id: &str) -> bool { is_id(id) && dir(app).join(id).join("manifest.json").exists() }

#[tauri::command]
pub async fn extension_list(app: AppHandle) -> Vec<Value> {
    let d = dir(&app);
    let mut v: Vec<Value> = fs::read_dir(&d).map(|r| r.flatten().filter_map(|e| { let id = e.file_name().to_string_lossy().to_string();
        if is_id(&id) { describe(&id, &e.path()) } else { None } }).collect()).unwrap_or_default();
    v.sort_by(|a, b| a["name"].as_str().cmp(&b["name"].as_str()));
    v
}
#[tauri::command]
pub async fn extension_remove(app: AppHandle, id: String) -> Result<(), String> {
    if !is_id(&id) { return Err("bad id".into()); }
    fs::remove_dir_all(dir(&app).join(&id)).map_err(|e| e.to_string())
}
/// Download from the Chrome Web Store (link or ID), verify the ID matches the publisher key, unpack safely.
#[tauri::command]
pub async fn extension_install(app: AppHandle, input: String) -> Result<Value, String> {
    let id = id_from(&input).ok_or("Paste a Chrome Web Store link or a 32-letter extension ID")?;
    let url = format!("https://clients2.google.com/service/update2/crx?response=redirect&prodversion=131.0.0.0&acceptformat=crx3&x=id%3D{id}%26installsource%3Dondemand%26uc");
    let bytes = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let r = ureq::get(&url).set("User-Agent", "Mozilla/5.0 Hush").call().map_err(|e| format!("download failed: {e}"))?;
        let mut b = vec![]; r.into_reader().take(60 << 20).read_to_end(&mut b).map_err(|e| e.to_string())?; Ok(b)
    }).await.map_err(|e| e.to_string())??;
    let (key, archive) = verify_crx(&bytes, &id)?;
    let target = dir(&app).join(&id);
    let tmp = dir(&app).join(format!("{id}.tmp"));
    let _ = fs::remove_dir_all(&tmp);
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(archive)).map_err(|e| e.to_string())?;
    if zip.len() > 20_000 { return Err("This extension has too many files".into()); }
    let mut room: u64 = 400 << 20;   // what it may unpack to in total
    for i in 0..zip.len() {
        let mut f = zip.by_index(i).map_err(|e| e.to_string())?;
        let Some(rel) = f.enclosed_name() else { continue };          // refuses ../ and absolute paths
        let out = tmp.join(rel);
        if f.is_dir() { fs::create_dir_all(&out).map_err(|e| e.to_string())?; continue; }
        if let Some(p) = out.parent() { fs::create_dir_all(p).map_err(|e| e.to_string())?; }
        let mut buf = vec![]; (&mut f).take(room + 1).read_to_end(&mut buf).map_err(|e| e.to_string())?;
        room = match room.checked_sub(buf.len() as u64) { Some(r) => r, None => { let _ = fs::remove_dir_all(&tmp); return Err("This extension is too large".into()); } };
        fs::write(&out, buf).map_err(|e| e.to_string())?;
    }
    let mp = tmp.join("manifest.json");
    let mut m: Value = serde_json::from_str(&fs::read_to_string(&mp).map_err(|_| "No manifest in package")?).map_err(|e| e.to_string())?;
    use base64::Engine;
    m["key"] = Value::String(base64::engine::general_purpose::STANDARD.encode(&key));
    fs::write(&mp, serde_json::to_string_pretty(&m).unwrap()).map_err(|e| e.to_string())?;
    let _ = fs::remove_dir_all(&target);
    fs::rename(&tmp, &target).map_err(|e| e.to_string())?;
    describe(&id, &target).ok_or("Installed, but couldn't read it".into())
}

#[cfg(test)]
mod tests { use super::*;
    #[test] fn package_signature() {
        for (f, name) in [(&include_bytes!("../tests/rsa.crx")[..], "rsa"), (&include_bytes!("../tests/ec.crx")[..], "ec")] {
            let h = u32::from_le_bytes(f[8..12].try_into().unwrap()) as usize; let id = id_of_key(&crx_parts(&f[12..12 + h]).0[0].1);
            let (_, zip) = verify_crx(f, &id).unwrap_or_else(|e| panic!("{name}: {e}")); assert!(zip.starts_with(b"PK"));
            assert!(verify_crx(f, "abcdefghijklmnopabcdefghijklmnop").is_err(), "someone else's extension");
            for at in [12 + h, 12 + h + 40, f.len() - 1, 12 + h - 1] { let mut b = f.to_vec(); b[at] ^= 1; assert!(verify_crx(&b, &id).is_err(), "{name}: changed at {at}"); }
        }
    }
}
