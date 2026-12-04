package com.heavymoose.listen.update

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.heavymoose.listen.BuildConfig
import com.heavymoose.listen.diag.Diagnostics
import java.io.File
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * In-app updates for directly distributed builds. Privacy: one anonymous GET for a static JSON file
 * (no identifiers, no cookies, a fixed User-Agent without the device model), on launch at most once a
 * day or when the listener asks. Safety: the APK is downloaded only after the listener taps Update,
 * must match the manifest's SHA-256, must be this package with a higher versionCode, and must be signed
 * by the certificate the installed app is signed with. Android's installer then asks the listener to
 * confirm and enforces the signature again.
 */
class Updater(private val context: Context) {
    private val prefs = context.getSharedPreferences("updates", Context.MODE_PRIVATE)
    private val pm = context.packageManager

    /** Test builds only: point the updater at a loopback server (MockWebServer / adb reverse). */
    var manifestUrl: String
        get() = (if (BuildConfig.TEST_HOOKS) prefs.getString("manifestOverride", null) else null) ?: UpdateManifest.PRODUCTION_MANIFEST
        set(value) { if (BuildConfig.TEST_HOOKS && UpdateManifest.isLoopback(value)) prefs.edit().putString("manifestOverride", value).putLong(KEY_LAST, 0).apply() }

    fun clearOverride() { if (BuildConfig.TEST_HOOKS) prefs.edit().remove("manifestOverride").putLong(KEY_LAST, 0).apply() }

    fun installedVersion(): Long = packageInfo(0).let { if (Build.VERSION.SDK_INT >= 28) it.longVersionCode else @Suppress("DEPRECATION") it.versionCode.toLong() }

    fun installedSigners(): Set<String> = signersOf(packageInfo(signingFlags()))

    /** Blocking; call off the main thread. */
    fun check(force: Boolean, source: String = "app"): UpdateCheck {
        val now = System.currentTimeMillis()
        if (!force && !UpdatePolicy.due(prefs.getLong(KEY_LAST, 0), now)) return UpdateCheck.NotDue
        prefs.edit().putLong(KEY_LAST, now).apply()
        val url = manifestUrl
        val result = try {
            val body = get(url) { it.readBytesLimited(UpdateManifest.MAX_MANIFEST_BYTES) }.toString(Charsets.UTF_8)
            val m = UpdateManifest.parse(body, url)
            UpdatePolicy.evaluate(m, context.packageName, installedVersion(), installedSigners(), Build.VERSION.SDK_INT)
        } catch (e: IllegalArgumentException) {
            UpdateCheck.Rejected(e.message ?: "invalid manifest")
        } catch (e: Exception) {
            UpdateCheck.Failed(e.javaClass.simpleName + (e.message?.let { ": " + it.take(120) } ?: ""))
        }
        Diagnostics.log("update_check", "source" to source, "forced" to force, "installed" to installedVersion(), "result" to result.javaClass.simpleName,
            "latest" to ((result as? UpdateCheck.Available)?.manifest?.versionCode ?: (result as? UpdateCheck.UpToDate)?.latest),
            "reason" to ((result as? UpdateCheck.Rejected)?.reason ?: (result as? UpdateCheck.Failed)?.reason))
        return result
    }

    /** Blocking download + verification. Returns the verified APK file or throws with a listener-readable reason. */
    fun downloadAndVerify(m: UpdateManifest, progress: (Long, Long) -> Unit = { _, _ -> }): File {
        val dir = File(context.cacheDir, "updates").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        val part = File(dir, "update.apk.part")
        val digest = MessageDigest.getInstance("SHA-256")
        Diagnostics.log("update_download", "versionCode" to m.versionCode, "bytes" to m.size)
        get(m.url) { input ->
            part.outputStream().use { out ->
                val buf = ByteArray(64 * 1024); var total = 0L
                while (true) {
                    val n = input.read(buf); if (n < 0) break
                    total += n
                    if (total > m.size) throw SecurityException("download is larger than the manifest says")
                    digest.update(buf, 0, n); out.write(buf, 0, n); progress(total, m.size)
                }
                if (total != m.size) throw SecurityException("download is incomplete ($total of ${m.size} bytes)")
            }
        }
        val sha = digest.digest().joinToString("") { "%02x".format(it) }
        if (sha != m.sha256) { part.delete(); fail("SHA-256 mismatch (got ${sha.take(12)}…)") }
        val apk = File(dir, "heavymoose-${m.versionCode}.apk")
        if (!part.renameTo(apk)) fail("could not store the download")
        verifyArchive(apk, m.versionCode)
        Diagnostics.log("update_verified", "versionCode" to m.versionCode, "sha256" to sha)
        return apk
    }

    /** Package name, version and signing certificate of the downloaded APK must line up with the installed app. */
    fun verifyArchive(apk: File, expectedVersion: Long) {
        val info = pm.getPackageArchiveInfo(apk.path, signingFlags()) ?: run { apk.delete(); fail("not a valid Android package") }
        if (info.packageName != context.packageName) { apk.delete(); fail("package is ${info.packageName}") }
        val v = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
        if (v != expectedVersion || v <= installedVersion()) { apk.delete(); fail("unexpected version $v") }
        val theirs = signersOf(info)
        val ours = installedSigners()
        if (theirs.isEmpty() || theirs != ours) { apk.delete(); fail("signed by a different certificate") }
    }

    fun canInstall(): Boolean = Build.VERSION.SDK_INT < 26 || pm.canRequestPackageInstalls()

    fun unknownSourcesSettings(): Intent =
        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.packageName))

    /** Hands the verified APK to Android's package installer; Android asks the listener to confirm. */
    fun install(apk: File) {
        val installer = pm.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(apk.length())
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { s ->
            s.openWrite("base.apk", 0, apk.length()).use { out -> apk.inputStream().use { it.copyTo(out) }; s.fsync(out) }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            val pi = PendingIntent.getBroadcast(context, id, Intent(context, InstallResultReceiver::class.java).setPackage(context.packageName), flags)
            Diagnostics.log("update_install_requested", "session" to id)
            s.commit(pi.intentSender)
        }
    }

    // ---- helpers -----------------------------------------------------------------------------------

    private fun <T> get(url: String, read: (InputStream) -> T): T {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 15_000; c.readTimeout = 30_000
            c.useCaches = false; c.instanceFollowRedirects = true
            c.setRequestProperty("User-Agent", "HeavyMooseListen")
            c.setRequestProperty("Cache-Control", "no-cache")
            val code = c.responseCode
            if (code != 200) throw java.io.IOException("HTTP $code")
            // Redirects (GitHub Releases) must stay on HTTPS, or on loopback for test servers.
            val final = c.url.toString()
            if (!final.startsWith("https://") && !(BuildConfig.TEST_HOOKS && UpdateManifest.isLoopback(final))) throw SecurityException("redirected off HTTPS")
            return c.inputStream.use(read)
        } finally { c.disconnect() }
    }

    private fun InputStream.readBytesLimited(max: Int): ByteArray {
        val out = java.io.ByteArrayOutputStream(); val buf = ByteArray(8192)
        while (true) { val n = read(buf); if (n < 0) break; out.write(buf, 0, n); if (out.size() > max) throw IllegalArgumentException("manifest too large") }
        return out.toByteArray()
    }

    private fun packageInfo(flags: Int): PackageInfo = pm.getPackageInfo(context.packageName, flags)

    @Suppress("DEPRECATION")
    private fun signingFlags() = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES

    @Suppress("DEPRECATION")
    private fun signersOf(info: PackageInfo): Set<String> {
        val sigs = if (Build.VERSION.SDK_INT >= 28) {
            val si = info.signingInfo
            when {
                si == null -> info.signatures
                si.hasMultipleSigners() -> si.apkContentsSigners
                else -> si.signingCertificateHistory?.takeLast(1)?.toTypedArray()
            }
        } else info.signatures
        return sigs.orEmpty().map { sha256(it.toByteArray()) }.toSet()
    }

    private fun fail(why: String): Nothing { Diagnostics.log("update_rejected", "reason" to why); throw SecurityException(why) }

    companion object {
        private const val KEY_LAST = "lastCheckMs"
        fun sha256(b: ByteArray) = MessageDigest.getInstance("SHA-256").digest(b).joinToString("") { "%02x".format(it) }
    }
}

/** Result of the package-installer session: asks the listener to confirm, then records the outcome locally. */
class InstallResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        Diagnostics.init(context)
        Diagnostics.log("update_install_status", "status" to status, "message" to intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)?.take(160))
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            @Suppress("DEPRECATION")
            val confirm = (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java) else intent.getParcelableExtra(Intent.EXTRA_INTENT)) ?: return
            context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }
}
