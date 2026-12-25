package app.hush.browser
object Native {
    init { System.loadLibrary("hush_lib") }
    external fun shouldBlock(url: String, source: String, kind: String): Boolean
    external fun cosmeticJs(url: String): String
    /** Force-dark script for this URL, or "" when dark mode is off for it. */
    external fun darkJs(url: String): String
    /** uBlock Origin scriptlets for YouTube / anti-adblock sites, run at document start. */
    external fun scriptletJs(fresh: Boolean): String
    external fun setDiskKey(key: String)
    external fun guardInit(guard: Class<*>)
    external fun guardUp()
    external fun danger(url: String): Boolean
    external fun dangerAllow(host: String)
    external fun torVisit(host: String)
    /** True when Focus mode is on and this page's site is on the focus list. */
    external fun focusBlock(url: String): Boolean
    /** "Always open through Tor" sites. */
    external fun torSite(url: String): Boolean
    /** Script that returns the page title + main text (assistant). */
    external fun pageTextJs(): String
    /** Popup / click-jack guard + link cleanup, run at document start. */
    external fun hardenJs(): String
    /** Security levels: may this page run JavaScript? */
    external fun jsAllowed(url: String): Boolean
    /** The shared page-tools script (reader, find, text extraction…). */
    external fun pageJs(): String
    /** The element picker script (Boosts → zap elements). */
    external fun pickerJs(): String
    /** Fingerprint protection (hidden GPU, canvas noise; with __HUSH_UNIFORM='tor' also UTC, letterboxing…). */
    external fun uniformJs(): String
    /** The floating-video player script. */
    external fun floatJs(): String
    /** Split screen: video fills its half with full controls; the tapped half gets the sound. */
    external fun splitJs(): String
}
