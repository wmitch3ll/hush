//! Encryption of Hush's own files (settings, bookmarks, history, open tabs): AES-256-GCM. The key is kept by the system's secure store:
//! Windows DPAPI (msgnet::secret_*), Android Keystore (TabsPlugin.load hands it over before the app is set up).
use parking_lot::RwLock;
use ring::{aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM}, rand::{SecureRandom, SystemRandom}};

const MAGIC: &[u8] = b"HUSH1\n";
#[derive(Clone, PartialEq)]
pub enum Key { /// No secure store on this system: files stay as they were.
    None, /// The store is there but didn't answer: sealed files must not be touched.
    Error, Ready([u8; 32]) }
pub static KEY: RwLock<Key> = RwLock::new(Key::None);

pub fn random32() -> [u8; 32] { let mut k = [0u8; 32]; SystemRandom::new().fill(&mut k).expect("random"); k }
pub fn hex(b: &[u8]) -> String { b.iter().map(|x| format!("{x:02x}")).collect() }
pub fn unhex32(s: &str) -> Option<[u8; 32]> { if s.len() != 64 || !s.is_ascii() { return None; } let mut o = [0u8; 32]; for i in 0..32 { o[i] = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()?; } Some(o) }
pub fn is_sealed(b: &[u8]) -> bool { b.starts_with(MAGIC) }
/// `name` is authenticated with the data, so one file can't be passed off as another.
pub fn seal(key: &[u8; 32], name: &str, plain: &[u8]) -> Option<Vec<u8>> {
    let mut n = [0u8; 12]; SystemRandom::new().fill(&mut n).ok()?;
    let mut data = plain.to_vec();
    LessSafeKey::new(UnboundKey::new(&AES_256_GCM, key).ok()?).seal_in_place_append_tag(Nonce::assume_unique_for_key(n), Aad::from(name.as_bytes()), &mut data).ok()?;
    Some([MAGIC, &n, &data].concat())
}
pub fn open(key: &[u8; 32], name: &str, b: &[u8]) -> Option<Vec<u8>> {
    let r = b.strip_prefix(MAGIC)?; if r.len() < 28 { return None; }
    let mut data = r[12..].to_vec();
    let k = LessSafeKey::new(UnboundKey::new(&AES_256_GCM, key).ok()?);
    let n = k.open_in_place(Nonce::try_assume_unique_for_key(&r[..12]).ok()?, Aad::from(name.as_bytes()), &mut data).ok()?.len();
    data.truncate(n); Some(data)
}
/// Windows/desktop: fetch the key, or make one if there has never been one.
#[cfg(desktop)]
pub fn init(app: &tauri::AppHandle) {
    use crate::msgnet::{secret_get, secret_set};
    let get = || { let mut e = String::new(); for i in 0..4 { match secret_get(app.clone(), "disk-key".into()) { Ok(v) => return Ok(v), Err(x) => e = x } std::thread::sleep(std::time::Duration::from_millis(120 * (i + 1))); } Err(e) };
    let k = match get() {
        Ok(Some(h)) => unhex32(&h).map(Key::Ready).unwrap_or(Key::Error),
        // Encrypted files without their key: a new key would make them unreadable for good, so ask first (store::LOCKED).
        Ok(None) if ["store.json", "history.json"].iter().any(|n| std::fs::read(crate::store::dir(app).join(n)).is_ok_and(|b| is_sealed(&b))) => Key::Error,
        Ok(None) => { let k = random32();   // used only if it can really be read back
            if secret_set(app.clone(), "disk-key".into(), hex(&k)).is_ok() && matches!(get(), Ok(Some(h)) if h == hex(&k)) { Key::Ready(k) } else { Key::None } }
        Err(_) => Key::Error };
    *KEY.write() = k;
}

#[cfg(test)]
mod tests { use super::*;
    #[test] fn seals_and_opens() {
        let (k, k2) = (random32(), random32()); let s = seal(&k, "store.json", b"SECRET bookmark").unwrap();
        assert!(!s.windows(6).any(|w| w == b"SECRET")); assert_eq!(open(&k, "store.json", &s).unwrap(), b"SECRET bookmark");
        assert!(open(&k2, "store.json", &s).is_none(), "wrong key"); assert!(open(&k, "history.json", &s).is_none(), "swapped file");
        for i in 0..s.len() { let mut b = s.clone(); b[i] ^= 1; assert!(open(&k, "store.json", &b).is_none(), "changed byte {i}"); }
        for n in 0..s.len() { assert!(open(&k, "store.json", &s[..n]).is_none()); }
        assert_ne!(s, seal(&k, "store.json", b"SECRET bookmark").unwrap()); assert_eq!(unhex32(&hex(&k)), Some(k)); assert!(unhex32("zz").is_none());
    }
}
