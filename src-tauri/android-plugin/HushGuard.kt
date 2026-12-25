package app.hush.browser

import android.content.Intent
import android.net.VpnService
import android.os.ParcelFileDescriptor
import android.system.Os
import android.system.OsConstants
import android.system.StructPollfd

/**
 * Tor mode's safety net. Android hands ALL of Hush's own traffic to this service, which throws it away. Only the Tor engine's connections are let
 * past it (tor_net.rs → protect). So whatever a page tries — early name lookups, video-call features, a browser bug — can't reach the network around Tor.
 * It is not a VPN to anywhere: nothing leaves through it, no other app is touched, and it needs no server.
 */
class HushGuard : VpnService() {
    private var tun: ParcelFileDescriptor? = null; private var wake: java.io.FileDescriptor? = null
    override fun onCreate() { super.onCreate(); me = this; open() }
    private fun open() { if (tun != null) return
        try {
            tun = Builder().setSession("Hush Tor mode").addAddress("10.111.222.1", 32).addAddress("fd00:6875:7368::1", 128)
                .addRoute("0.0.0.0", 0).addRoute("::", 0).addDnsServer("10.111.222.2").addAllowedApplication(packageName).setBlocking(true).setMtu(1500).establish()
        } catch (e: Throwable) { android.util.Log.w("HushGuard", e) }
        val t = tun; up = t != null
        if (t != null) { try { Native.guardUp() } catch (e: Throwable) {}
            val stop = Os.pipe(); wake = stop[1]
            Thread { val b = ByteArray(4096); val ps = arrayOf(StructPollfd().apply { fd = t.fileDescriptor; events = OsConstants.POLLIN.toShort() }, StructPollfd().apply { fd = stop[0]; events = OsConstants.POLLIN.toShort() })
                try { while (true) { Os.poll(ps, -1); if (ps[1].revents.toInt() != 0) break; if (ps[0].revents.toInt() and OsConstants.POLLIN == 0) break; Os.read(t.fileDescriptor, b, 0, b.size) } } catch (e: Throwable) {}
                // closing the interface while something still reads from it would leave it up, so the reader itself closes it
                try { t.close() } catch (e: Throwable) {}; try { Os.close(stop[0]) } catch (e: Throwable) {} }.apply { isDaemon = true }.start() }
        ready?.invoke(up); ready = null }
    /** Android keeps this service alive for as long as the interface is open, so it has to be closed here, not just let go of. */
    private fun down() { up = false; tun = null
        wake?.let { try { Os.write(it, byteArrayOf(1), 0, 1); Os.close(it) } catch (e: Throwable) {} }; wake = null }
    /** Another VPN was started, or you switched this one off in Android's settings. */
    override fun onRevoke() { val was = up; down(); if (was) lost?.invoke(); super.onRevoke() }
    override fun onDestroy() { val was = up; down(); if (me === this) me = null; if (was) lost?.invoke(); super.onDestroy() }
    companion object {
        @Volatile var me: HushGuard? = null; @Volatile var up = false
        var ready: ((Boolean) -> Unit)? = null; var lost: (() -> Unit)? = null
        /** The service can still be around from last time; then it only has to open the interface again. */
        fun reopen() { me?.open() }
        fun stop() { me?.down() }
        /** Called from the Tor engine for each connection it opens. */
        @JvmStatic fun letPast(fd: Int): Boolean = try { me?.protect(fd) ?: true } catch (e: Throwable) { false }
    }
}
