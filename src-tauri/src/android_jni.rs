//! Kotlin WebViewClient.shouldInterceptRequest runs on a worker thread and needs a SYNC answer,
//! so we expose the engine over JNI instead of going through Tauri IPC.
use jni::{objects::{JClass, JString}, sys::jboolean, JNIEnv};


#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_shouldBlock(
    mut env: JNIEnv, _c: JClass, url: JString, source: JString, kind: JString) -> jboolean {
    let get = |env: &mut JNIEnv, s: &JString| env.get_string(s).map(|s| s.into()).unwrap_or_else(|_| String::new());
    let (u, s, k): (String, String, String) = (get(&mut env, &url), get(&mut env, &source), get(&mut env, &kind));
    // A Rust panic must never cross into Java: it would abort the whole app (inside WebView's thread).
    std::panic::catch_unwind(|| crate::BLOCKER.get().map(|b| {
        let blocked = crate::danger::listed(&u) || b.check_request(&u, &s, &k);
        if blocked { b.total.fetch_add(1, std::sync::atomic::Ordering::Relaxed); }
        blocked
    }).unwrap_or(false)).unwrap_or(false) as jboolean
}

#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_cosmeticJs(
    mut env: JNIEnv, _c: JClass, url: JString) -> jni::sys::jstring {
    let u: String = env.get_string(&url).map(|s| s.into()).unwrap_or_default();
    let js = std::panic::catch_unwind(|| crate::page_start_js(&u)).unwrap_or_default();
    env.new_string(js).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut())
}

#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_darkJs(
    mut env: JNIEnv, _c: JClass, url: JString) -> jni::sys::jstring {
    let u: String = env.get_string(&url).map(|s| s.into()).unwrap_or_default();
    let js = std::panic::catch_unwind(|| if crate::dark_for(&u) { format!("{};__hushPage.dark(true);", crate::PAGE_JS) } else { String::new() })
        .unwrap_or_default();
    env.new_string(js).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut())
}

/// Document-start scriptlets (YouTube / anti-adblock fixes) for a new WebView.
#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_scriptletJs(env: JNIEnv, _c: JClass, fresh: jboolean) -> jni::sys::jstring {
    let js = std::panic::catch_unwind(|| crate::scriptlets_init_js(fresh != 0)).unwrap_or_default();
    env.new_string(js).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut())
}

#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_focusBlock(mut env: JNIEnv, _c: JClass, url: JString) -> jboolean {
    let u: String = env.get_string(&url).map(|s| s.into()).unwrap_or_default();
    std::panic::catch_unwind(|| crate::focus_blocks(&u)).unwrap_or(false) as jboolean
}

#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_torSite(mut env: JNIEnv, _c: JClass, url: JString) -> jboolean {
    let u: String = env.get_string(&url).map(|s| s.into()).unwrap_or_default();
    std::panic::catch_unwind(|| crate::tor_site(&u)).unwrap_or(false) as jboolean
}

#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_jsAllowed(mut env: JNIEnv, _c: JClass, url: JString) -> jboolean {
    let u: String = env.get_string(&url).map(|s| s.into()).unwrap_or_default();
    std::panic::catch_unwind(|| crate::js_allowed(&u)).unwrap_or(true) as jboolean
}

#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_pageJs(env: JNIEnv, _c: JClass) -> jni::sys::jstring {
    env.new_string(crate::PAGE_JS).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut())
}
#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_pickerJs(env: JNIEnv, _c: JClass) -> jni::sys::jstring {
    env.new_string(include_str!("picker.js")).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut())
}
#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_pageTextJs(env: JNIEnv, _c: JClass) -> jni::sys::jstring {
    env.new_string(crate::PAGE_TEXT_JS).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut())
}
#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_hardenJs(env: JNIEnv, _c: JClass) -> jni::sys::jstring {
    env.new_string(include_str!("harden.js")).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut())
}
#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_uniformJs(env: JNIEnv, _c: JClass) -> jni::sys::jstring {
    env.new_string(crate::UNIFORM_JS).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut())
}
#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_splitJs(env: JNIEnv, _c: JClass) -> jni::sys::jstring {
    env.new_string(include_str!("split.js")).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut())
}
#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_floatJs(env: JNIEnv, _c: JClass) -> jni::sys::jstring {
    env.new_string(include_str!("float.js")).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut())
}
/// The key for Hush's own files, from the Android Keystore. Called while the plugin loads, before the app reads its settings. "" = the Keystore didn't answer.
#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_setDiskKey(mut env: JNIEnv, _c: JClass, key: JString) {
    let k: String = env.get_string(&key).map(|s| s.into()).unwrap_or_default();
    *crate::seal::KEY.write() = crate::seal::unhex32(&k).map(crate::seal::Key::Ready).unwrap_or(crate::seal::Key::Error);
}
#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_danger(mut env: JNIEnv, _c: JClass, url: JString) -> jboolean {
    let u: String = env.get_string(&url).map(|s| s.into()).unwrap_or_default();
    std::panic::catch_unwind(|| crate::danger::listed(&u)).unwrap_or(false) as jboolean
}
#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_dangerAllow(mut env: JNIEnv, _c: JClass, host: JString) {
    let h: String = env.get_string(&host).map(|s| s.into()).unwrap_or_default(); let _ = std::panic::catch_unwind(|| crate::danger::allow(&h));
}
/// A page is being opened in Tor mode: give its site a route of its own.
#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_torVisit(mut env: JNIEnv, _c: JClass, host: JString) {
    let h: String = env.get_string(&host).map(|s| s.into()).unwrap_or_default(); let _ = std::panic::catch_unwind(|| crate::tor::visit(&h));
}
/// The class and VM the Tor engine needs to reach HushGuard from its own threads (those can't look up app classes themselves).
static GUARD: std::sync::OnceLock<(jni::JavaVM, jni::objects::GlobalRef)> = std::sync::OnceLock::new();
#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_guardInit(env: JNIEnv, _c: JClass, guard: JClass) {
    if let (Ok(vm), Ok(g)) = (env.get_java_vm(), env.new_global_ref(guard)) { let _ = GUARD.set((vm, g)); }
}
/// The guard is up: let the Tor connections that were already open past it.
#[no_mangle]
pub extern "system" fn Java_app_hush_browser_Native_guardUp(_e: JNIEnv, _c: JClass) { let _ = std::panic::catch_unwind(crate::tor_net::protect_all); }
pub fn protect(fd: i32) {
    let Some((vm, class)) = GUARD.get() else { return }; let Ok(mut env) = vm.attach_current_thread_permanently() else { return };
    let class: &JClass = class.as_obj().into();
    if env.call_static_method(class, "letPast", "(I)Z", &[jni::objects::JValue::Int(fd)]).is_err() { let _ = env.exception_clear(); }
}
