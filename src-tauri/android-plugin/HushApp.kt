package app.hush.browser

/**
 * Android's web engine puts the app's name (X-Requested-With: app.hush.browser) on every request to every site, and the setting that should stop it
 * is ignored by the engine. It reads the name once, from here. When it does, it gets the engine's own name, which sites can see anyway.
 */
class HushApp : android.app.Application() {
    private var engine: String? = null
    private var busy = false
    private fun engineName(): String? {
        if (engine == null && !busy) { busy = true
            try { engine = androidx.webkit.WebViewCompat.getCurrentWebViewPackage(this)?.packageName } catch (e: Throwable) {}
            busy = false }
        return engine
    }
    override fun getPackageName(): String {
        val real = super.getPackageName()
        try { val s = Throwable().stackTrace
            for (i in 1 until minOf(s.size, 10)) if (s[i].className == "org.chromium.base.BuildInfo" || s[i].className == "org.chromium.base.ApkInfo") return engineName() ?: real
        } catch (e: Throwable) {}
        return real
    }
}
