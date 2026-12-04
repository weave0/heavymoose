package com.heavymoose.listen.update

import org.json.JSONObject
import java.net.URI

/**
 * The public update manifest (https://listen.heavymoose.com/android/latest.json). It is a small static
 * file next to the APK; nothing about the phone is sent to fetch it. The manifest itself is only a hint:
 * the downloaded APK must match its SHA-256 AND be signed by the same certificate as the installed app,
 * and Android's package installer enforces the signature again before it lets the user update.
 */
data class UpdateManifest(
    val packageName: String,
    val versionCode: Long,
    val versionName: String,
    val url: String,
    val sha256: String,
    val size: Long,
    val signerSha256: String,
    val minSdk: Int,
    val notes: String,
) {
    companion object {
        const val PRODUCTION_MANIFEST = "https://listen.heavymoose.com/android/latest.json"
        const val MAX_MANIFEST_BYTES = 64 * 1024
        const val MAX_APK_BYTES = 100L * 1024 * 1024
        private val HEX64 = Regex("^[0-9a-f]{64}$")

        /** Where an APK may come from. Loopback is only accepted in hook-enabled test builds, and only when the manifest itself came from loopback. */
        fun apkUrlAllowed(url: String, manifestUrl: String): Boolean {
            val u = runCatching { URI(url) }.getOrNull() ?: return false
            val host = u.host?.lowercase() ?: return false
            if (u.userInfo != null || u.fragment != null) return false
            val path = u.rawPath ?: return false
            if (!path.endsWith(".apk") || path.contains("..")) return false
            if (u.scheme == "https" && host == "listen.heavymoose.com" && u.port == -1 && path.startsWith("/android/")) return true
            if (u.scheme == "https" && host == "github.com" && u.port == -1 && path.startsWith("/weave0/heavymoose/releases/download/")) return true
            return com.heavymoose.listen.BuildConfig.TEST_HOOKS && isLoopback(manifestUrl) && isLoopback(url) && u.scheme == "http"
        }

        /** Always false in the public APK (compile-time constant), so no loopback address is compiled in. */
        fun isLoopback(url: String): Boolean {
            if (!com.heavymoose.listen.BuildConfig.TEST_HOOKS) return false
            val u = runCatching { URI(url) }.getOrNull() ?: return false
            return u.scheme == "http" && (u.host == "127.0.0.1" || u.host == "localhost")
        }

        /** Parses and validates; throws IllegalArgumentException with a short reason on anything unexpected. */
        fun parse(json: String, manifestUrl: String): UpdateManifest {
            val o = try { JSONObject(json) } catch (e: Exception) { throw IllegalArgumentException("manifest is not JSON") }
            require(o.optInt("schema", 0) == 1) { "unknown manifest schema" }
            val base = URI(manifestUrl)
            val rawUrl = o.optString("url")
            require(rawUrl.isNotEmpty()) { "manifest has no url" }
            val url = base.resolve(rawUrl).toString()
            val m = UpdateManifest(
                packageName = o.optString("packageName"),
                versionCode = o.optLong("versionCode", -1),
                versionName = o.optString("versionName"),
                url = url,
                sha256 = o.optString("sha256").lowercase(),
                size = o.optLong("size", -1),
                signerSha256 = o.optString("signerSha256").lowercase().replace(":", ""),
                minSdk = o.optInt("minSdk", 26),
                notes = o.optString("notes").take(500),
            )
            require(m.packageName.isNotEmpty()) { "manifest has no packageName" }
            require(m.versionCode > 0) { "manifest has no versionCode" }
            require(m.versionName.isNotEmpty() && m.versionName.length <= 40) { "bad versionName" }
            require(HEX64.matches(m.sha256)) { "bad sha256" }
            require(HEX64.matches(m.signerSha256)) { "bad signerSha256" }
            require(m.size in 1..MAX_APK_BYTES) { "bad size" }
            require(apkUrlAllowed(url, manifestUrl)) { "APK url not on an allowed host" }
            return m
        }
    }
}

/** What a check concluded. [Available] is only returned when the manifest is newer AND names our package and signer. */
sealed class UpdateCheck {
    data class Available(val manifest: UpdateManifest) : UpdateCheck()
    data class UpToDate(val latest: Long) : UpdateCheck()
    data class Rejected(val reason: String) : UpdateCheck()
    data class Failed(val reason: String) : UpdateCheck()
    data object NotDue : UpdateCheck()
}

object UpdatePolicy {
    const val CHECK_INTERVAL_MS = 24L * 60 * 60 * 1000

    fun due(lastCheckMs: Long, nowMs: Long): Boolean = lastCheckMs <= 0 || nowMs < lastCheckMs || nowMs - lastCheckMs >= CHECK_INTERVAL_MS

    fun evaluate(m: UpdateManifest, packageName: String, installedVersion: Long, installedSigners: Set<String>, sdk: Int): UpdateCheck = when {
        m.packageName != packageName -> UpdateCheck.Rejected("manifest is for another app")
        m.signerSha256 !in installedSigners -> UpdateCheck.Rejected("manifest names a different signing certificate")
        m.versionCode <= installedVersion -> UpdateCheck.UpToDate(m.versionCode)
        sdk < m.minSdk -> UpdateCheck.Rejected("needs Android API ${m.minSdk}")
        else -> UpdateCheck.Available(m)
    }
}
