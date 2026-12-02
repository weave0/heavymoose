package com.heavymoose.listen.catalog

import android.content.Context
import com.heavymoose.listen.BuildConfig
import com.heavymoose.listen.diag.Diagnostics
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Loads the published catalog. The last verified copy (metadata only, ~70 KB) is cached on the
 * device so the library is browsable at once and survives offline starts; every refresh revalidates
 * against https://listen.heavymoose.com/catalog.json. No audio is stored.
 */
class CatalogRepository(private val context: Context) {

    private val cacheFile = File(context.filesDir, "catalog-cache.json")
    private val prefs = context.getSharedPreferences("catalog", Context.MODE_PRIVATE)

    @Volatile var lastCheckedAt: Long = prefs.getLong("checkedAt", 0L); private set
    @Volatile var lastError: String? = null; private set

    /** Test builds only (BuildConfig.TEST_HOOKS): lets instrumented tests point the app at a local fixture catalog. */
    val catalogUrl: String
        get() = (if (BuildConfig.TEST_HOOKS) prefs.getString(KEY_OVERRIDE, null) else null) ?: BuildConfig.CATALOG_URL

    fun setOverrideForTests(url: String?) {
        if (!BuildConfig.TEST_HOOKS) return
        prefs.edit().apply { if (url == null) remove(KEY_OVERRIDE) else putString(KEY_OVERRIDE, url) }.commit()
    }

    fun loadCached(): Catalog? = try {
        if (!cacheFile.exists()) null
        else Catalog.parse(cacheFile.readText(), prefs.getString("cachedFrom", catalogUrl) ?: catalogUrl)
    } catch (e: Exception) {
        Diagnostics.log("catalog_cache_invalid", "error" to e.javaClass.simpleName)
        null
    }

    /** Blocking network fetch; call off the main thread. Returns null on failure (cache stays). */
    fun fetch(): Catalog? {
        val url = catalogUrl
        val started = System.currentTimeMillis()
        return try {
            val conn = URL(url).openConnection() as HttpURLConnection
            conn.connectTimeout = 10_000
            conn.readTimeout = 15_000
            conn.useCaches = false
            conn.setRequestProperty("Cache-Control", "no-cache")
            conn.setRequestProperty("Accept", "application/json")
            val code = conn.responseCode
            if (code != 200) throw IllegalStateException("HTTP $code")
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            if (body.length > 4 * 1024 * 1024) throw IllegalStateException("catalog too large")
            val catalog = Catalog.parse(body, url)
            cacheFile.writeText(body)
            lastCheckedAt = System.currentTimeMillis()
            lastError = null
            prefs.edit().putLong("checkedAt", lastCheckedAt).putString("cachedFrom", url).apply()
            Diagnostics.log(
                "catalog_fetched", "tracks" to catalog.tracks.size, "albums" to catalog.playableAlbums.size,
                "release" to catalog.release, "ms" to (System.currentTimeMillis() - started),
            )
            catalog
        } catch (e: Exception) {
            lastError = e.javaClass.simpleName + (e.message?.let { ": " + it.take(80) } ?: "")
            Diagnostics.log("catalog_fetch_failed", "error" to lastError)
            null
        }
    }

    companion object { private const val KEY_OVERRIDE = "debugCatalogOverride" }
}
