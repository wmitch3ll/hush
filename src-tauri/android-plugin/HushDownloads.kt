package app.hush.browser

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.provider.MediaStore
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap

/**
 * Hush's own downloader (Android 10+). Android's shared download service is not used for web downloads: it runs outside Hush, so it can't go through
 * Tor, it keeps the address and your sign-in cookies in its own database, and it sends those cookies along to wherever the site redirects it.
 * Here every redirect is followed by hand: https only, and each address gets only the cookies that belong to it.
 */
object Downloader {
    class Job(val id: String, val uri: Uri, val url: String, val name: String, val ua: String, val torPort: Int, val refuse: (String) -> String?, val cookies: (String) -> String?) {
        @Volatile var cancelled = false; @Volatile var conn: HttpURLConnection? = null; var bytes = 0L; var total = 0L; var etag: String? = null }
    private class Refused(m: String) : Exception(m)
    val jobs = ConcurrentHashMap<String, Job>()
    private val pool = java.util.concurrent.Executors.newFixedThreadPool(4)
    fun supported() = Build.VERSION.SDK_INT >= 29
    fun uriOf(id: String): Uri? = if (Build.VERSION.SDK_INT >= 29) id.removePrefix("m").toLongOrNull()?.let { ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, it) } else null

    /** No path, no control characters, and none of the invisible ones that make a name read backwards. */
    fun cleanName(n: String): String { val s = n.filter { c -> !c.isISOControl() && c !in "/\\:*?\"<>|" && c.code !in 0x200B..0x200F && c.code !in 0x202A..0x202E && c.code !in 0x2060..0x2069 && c.code != 0xFEFF }.trim(' ', '.')
        if (s.isEmpty()) return "download"; val dot = s.lastIndexOf('.'); return if (s.length <= 120) s else if (dot > 0 && s.length - dot <= 12) s.take(108) + s.substring(dot) else s.take(120) }

    /** state: progress | paused | done | failed | cancelled */
    fun start(c: Context, url: String, wanted: String, mime: String?, ua: String, torPort: Int, refuse: (String) -> String?, cookies: (String) -> String?, tell: (Job, String, String?) -> Unit): Job {
        if (Build.VERSION.SDK_INT < 29) throw IllegalStateException("needs Android 10")
        val name = cleanName(wanted)
        val v = ContentValues().apply { put(MediaStore.Downloads.DISPLAY_NAME, name); put(MediaStore.Downloads.IS_PENDING, 1)
            if (!name.contains('.')) mime?.substringBefore(';')?.trim()?.takeIf { it.contains('/') }?.let { put(MediaStore.Downloads.MIME_TYPE, it) } }
        val uri = c.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v) ?: throw IOException("could not save the file")
        val j = Job("m" + ContentUris.parseId(uri), uri, url, name, ua, torPort, refuse, cookies); jobs[j.id] = j
        HushDownloads.start(c)
        pool.execute { var end = "failed"; var why: String? = null
            try { fetch(c, j, tell); end = "done" } catch (e: Refused) { why = e.message } catch (e: Throwable) { why = if ((e.message ?: "").contains("ENOSPC")) "not enough storage" else "network error" }
            try { if (j.cancelled) end = "cancelled"
                if (end == "done") c.contentResolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null) else c.contentResolver.delete(uri, null, null) } catch (e: Throwable) { if (end == "done") { end = "failed"; why = "could not save the file" } }
            jobs.remove(j.id); tell(j, end, why); if (jobs.isEmpty()) HushDownloads.stop(c) }
        return j }
    fun cancel(id: String) { jobs[id]?.let { it.cancelled = true; Thread { try { it.conn?.disconnect() } catch (e: Throwable) {} }.start() } }

    private fun open(j: Job): HttpURLConnection { var u = URL(j.url)
        for (hop in 0..10) {
            if (u.protocol != "https") throw Refused("the site sent it over an unprotected connection")
            j.refuse(u.toString())?.let { throw Refused(it) }
            // In Tor mode the name goes to Tor unresolved; if Tor is gone the connection fails, it never goes direct.
            val c = (if (j.torPort > 0) u.openConnection(java.net.Proxy(java.net.Proxy.Type.SOCKS, java.net.InetSocketAddress("127.0.0.1", j.torPort))) else u.openConnection()) as HttpURLConnection
            j.conn = c; c.instanceFollowRedirects = false; c.connectTimeout = if (j.torPort > 0) 60_000 else 20_000; c.readTimeout = 60_000; c.useCaches = false
            if (j.ua.isNotEmpty()) c.setRequestProperty("User-Agent", j.ua); c.setRequestProperty("Accept", "*/*"); c.setRequestProperty("Accept-Encoding", "identity")
            try { j.cookies(u.toString()) } catch (e: Throwable) { null }?.takeIf { it.isNotEmpty() && '\n' !in it && '\r' !in it }?.let { c.setRequestProperty("Cookie", it) }
            if (j.bytes > 0) { c.setRequestProperty("Range", "bytes=${j.bytes}-"); j.etag?.let { c.setRequestProperty("If-Range", it) } }
            val code = c.responseCode
            if (code in intArrayOf(301, 302, 303, 307, 308)) { val to = c.getHeaderField("Location") ?: throw Refused("bad redirect"); c.disconnect(); u = URL(u, to); continue }
            return c }
        throw Refused("too many redirects") }

    private fun fetch(c: Context, j: Job, tell: (Job, String, String?) -> Unit) { var tries = 0
        c.contentResolver.openFileDescriptor(j.uri, "rw")!!.use { fd -> java.io.FileOutputStream(fd.fileDescriptor).use { out -> val ch = out.channel
            while (true) { val before = j.bytes
                try { val h = open(j); val code = h.responseCode
                    if (code == 206 && j.bytes > 0) { if (h.getHeaderField("Content-Range")?.contains("bytes ${j.bytes}-") != true) throw Refused("could not resume") }
                    else if (code in 200..299) { j.bytes = 0; ch.truncate(0) } else throw Refused(if (code == 404) "the file isn’t there any more" else "the site refused it ($code)")
                    ch.position(j.bytes); j.etag = h.getHeaderField("ETag")?.takeIf { !it.startsWith("W/") } ?: h.getHeaderField("Last-Modified")
                    val len = h.getHeaderFieldLong("Content-Length", -1L); j.total = if (len >= 0) j.bytes + len else 0L
                    val buf = ByteArray(64 * 1024); var last = 0L
                    h.inputStream.use { s -> while (true) { if (j.cancelled) return; val n = s.read(buf); if (n < 0) break; ch.write(java.nio.ByteBuffer.wrap(buf, 0, n)); j.bytes += n
                        val t = System.currentTimeMillis(); if (t - last > 500) { last = t; tell(j, "progress", null) } } }
                    if (j.total > 0 && j.bytes < j.total) throw IOException("cut off")
                    ch.force(true); return
                } catch (e: IOException) { if (j.cancelled) return; if ((e.message ?: "").contains("ENOSPC")) throw e
                    if (j.bytes > before && j.etag != null) tries = 0; if (++tries > 5) throw e
                    if (j.etag == null) j.bytes = 0   // without a version mark the rest could belong to a different file
                    tell(j, "paused", null); for (k in 0 until 10 * (1 shl tries)) { if (j.cancelled) return; Thread.sleep(100) } } } } } }
}

/** Keeps Hush running while something downloads. The notification names neither the file nor the site. */
class HushDownloads : Service() {
    override fun onBind(i: Intent?): IBinder? = null
    override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
        try { val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(NotificationChannel(CH, "Downloads", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
            val open = android.app.PendingIntent.getActivity(this, 12, (packageManager.getLaunchIntentForPackage(packageName) ?: Intent()).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), android.app.PendingIntent.FLAG_IMMUTABLE)
            val n = (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CH) else @Suppress("DEPRECATION") Notification.Builder(this)).setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle("Downloading").setContentText("Progress is in Hush").setProgress(0, 0, true).setOngoing(true).setShowWhen(false).setContentIntent(open).build()
            if (Build.VERSION.SDK_INT >= 29) startForeground(1912, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else startForeground(1912, n) } catch (e: Throwable) { stopSelf() }
        if (Downloader.jobs.isEmpty()) stopSelf()
        return START_NOT_STICKY }
    override fun onTimeout(startId: Int, type: Int) { stopSelf() }
    companion object { const val CH = "hush-downloads"
        fun start(c: Context) { try { val i = Intent(c, HushDownloads::class.java); if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i) else c.startService(i) } catch (e: Throwable) {} }
        fun stop(c: Context) { try { c.stopService(Intent(c, HushDownloads::class.java)) } catch (e: Throwable) {} } }
}
