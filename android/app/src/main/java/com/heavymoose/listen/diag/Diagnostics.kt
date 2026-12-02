package com.heavymoose.listen.diag

import android.content.Context
import android.os.Build
import android.os.SystemClock
import com.heavymoose.listen.BuildConfig
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.ArrayDeque
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.Executors

/**
 * Optional, bounded, local-only playback diagnostics.
 *
 * - Ring buffer of the most recent [CAPACITY] events in memory, mirrored to an app-private file that
 *   is compacted back to [CAPACITY] lines whenever it doubles (bounded to roughly 1 MB on disk).
 * - Never transmitted anywhere: there is no network code here. The user exports it on purpose.
 * - No personal data: no account, location, contacts, device names or Bluetooth addresses. Events
 *   carry catalog track IDs, reason codes, transport/device *types* and controller package names
 *   (e.g. com.google.android.projection.gearhead for Android Auto).
 */
object Diagnostics {
    const val CAPACITY = 3000
    private const val FILE = "diagnostics.jsonl"
    const val LOG_TAG = "HMDiag"

    private val lock = Any()
    private val ring = ArrayDeque<String>(CAPACITY)
    private val io = Executors.newSingleThreadExecutor { r -> Thread(r, "hm-diagnostics").apply { isDaemon = true } }
    private var file: File? = null
    private var fileLines = 0
    @Volatile var enabled: Boolean = BuildConfig.DIAGNOSTICS_DEFAULT_ON; private set
    @Volatile private var appContext: Context? = null

    private val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSXXX", Locale.US)

    fun init(context: Context) {
        synchronized(lock) {
            if (appContext != null) return
            appContext = context.applicationContext
            val prefs = context.getSharedPreferences("diagnostics", Context.MODE_PRIVATE)
            enabled = prefs.getBoolean("enabled", BuildConfig.DIAGNOSTICS_DEFAULT_ON)
            val f = File(context.filesDir, FILE)
            file = f
            if (f.exists()) {
                val lines = try { f.readLines() } catch (_: Exception) { emptyList() }
                lines.takeLast(CAPACITY).forEach { ring.addLast(it) }
                fileLines = lines.size
            }
        }
    }

    fun setEnabled(context: Context, on: Boolean) {
        context.getSharedPreferences("diagnostics", Context.MODE_PRIVATE).edit().putBoolean("enabled", on).apply()
        if (!on) log("diagnostics_disabled")
        enabled = on
        if (on) log("diagnostics_enabled")
    }

    fun log(event: String, vararg fields: Pair<String, Any?>) {
        if (!enabled) return
        val o = JSONObject()
        val now = System.currentTimeMillis()
        o.put("t", synchronized(iso) { iso.format(Date(now)) })
        o.put("up", SystemClock.elapsedRealtime())
        o.put("e", event)
        for ((k, v) in fields) if (v != null) o.put(k, v)
        val line = o.toString()
        synchronized(lock) {
            if (ring.size >= CAPACITY) ring.removeFirst()
            ring.addLast(line)
        }
        // Test builds: mirror to the device log so host-side harnesses can read events without
        // run-as (the signed test APK is not debuggable). Logcat stays on the device.
        if (BuildConfig.TEST_HOOKS) android.util.Log.i(LOG_TAG, line)
        val f = file ?: return
        io.execute {
            try {
                f.appendText(line + "\n")
                fileLines++
                if (fileLines > CAPACITY * 2) {
                    val keep = synchronized(lock) { ring.toList() }
                    f.writeText(keep.joinToString("\n", postfix = "\n"))
                    fileLines = keep.size
                }
            } catch (_: Exception) { /* Diagnostics must never affect playback. */ }
        }
    }

    fun snapshot(): List<String> = synchronized(lock) { ring.toList() }

    fun events(name: String): List<JSONObject> = snapshot().mapNotNull {
        try { JSONObject(it).takeIf { o -> o.optString("e") == name } } catch (_: Exception) { null }
    }

    fun clear() {
        synchronized(lock) { ring.clear() }
        val f = file
        io.execute { try { f?.writeText(""); fileLines = 0 } catch (_: Exception) {} }
    }

    /** Blocks until queued writes reach disk (tests and export). */
    fun flush() { try { io.submit {}.get() } catch (_: Exception) {} }

    /** Human-shareable report: a JSON header followed by one JSON event per line. */
    fun exportReport(stateSummary: JSONObject): String {
        val header = JSONObject().apply {
            put("format", "heavymoose-android-diagnostics")
            put("version", 1)
            put("exportedAt", iso.format(Date()))
            put("timeZone", TimeZone.getDefault().id)
            put("app", BuildConfig.VERSION_NAME + " (" + BuildConfig.VERSION_CODE + ", " + BuildConfig.BUILD_TYPE + ")")
            put("android", Build.VERSION.RELEASE + " / SDK " + Build.VERSION.SDK_INT)
            put("device", Build.MANUFACTURER + " " + Build.MODEL)
            put("state", stateSummary)
            put("privacy", "Local diagnostics only. No account, location, contacts, device names or addresses.")
        }
        return header.toString(2) + "\n" + snapshot().joinToString("\n") + "\n"
    }
}
