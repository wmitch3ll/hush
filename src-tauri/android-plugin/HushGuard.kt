package app.hush.browser

import android.content.Intent
import android.net.VpnService
import android.os.ParcelFileDescriptor

/**
 * Tor mode's safety net. Android hands ALL of Hush's own traffic to this service, which throws it away. Only the Tor engine's connections are let
 * past it (tor_net.rs → protect). So whatever a page tries — early name lookups, video-call features, a browser bug — can't reach the network around Tor.
 * It is not a VPN to anywhere: nothing leaves through it, no other app is touched, and it needs no server.
 */
class HushGuard : VpnService() {
    private var tun: ParcelFileDescriptor? = null
    override fun onCreate() { super.onCreate()
        try {
            tun = Builder().setSession("Hush Tor mode").addAddress("10.111.222.1", 32).addAddress("fd00:6875:7368::1", 128)
                .addRoute("0.0.0.0", 0).addRoute("::", 0).addDnsServer("10.111.222.2").addAllowedApplication(packageName).setBlocking(true).setMtu(1500).establish()
        } catch (e: Throwable) { android.util.Log.w("HushGuard", e) }
        val t = tun; me = this; up = t != null
        if (t != null) { try { Native.guardUp() } catch (e: Throwable) {}
            Thread { val b = ByteArray(4096); try { java.io.FileInputStream(t.fileDescriptor).use { s -> while (s.read(b) >= 0) {} } } catch (e: Throwable) {} }.apply { isDaemon = true }.start() }
        ready?.invoke(up); ready = null }
    private fun down() { up = false; if (me === this) me = null; try { tun?.close() } catch (e: Throwable) {}; tun = null }
    /** Another VPN was started, or you switched this one off in Android's settings. */
    override fun onRevoke() { down(); lost?.invoke(); super.onRevoke() }
    override fun onDestroy() { down(); super.onDestroy() }
    companion object {
        @Volatile var me: HushGuard? = null; @Volatile var up = false
        var ready: ((Boolean) -> Unit)? = null; var lost: (() -> Unit)? = null
        /** Called from the Tor engine for each connection it opens. */
        @JvmStatic fun letPast(fd: Int): Boolean = try { me?.protect(fd) ?: true } catch (e: Throwable) { false }
    }
}
