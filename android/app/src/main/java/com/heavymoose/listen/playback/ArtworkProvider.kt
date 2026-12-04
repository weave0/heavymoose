package com.heavymoose.listen.playback

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.util.Base64
import com.heavymoose.listen.catalog.Catalog
import java.io.File
import java.io.FileNotFoundException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.security.MessageDigest

/**
 * Serves album artwork as content:// URIs, which is what Android Auto and system media surfaces
 * expect for browse items. Covers are downloaded from the Listening Room origin on first use and
 * kept as small JPEGs in the app cache (images only — audio is never stored).
 */
class ArtworkProvider : ContentProvider() {

    override fun onCreate() = true

    override fun getType(uri: Uri) = "image/jpeg"

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        val ctx = context ?: throw FileNotFoundException()
        if (uri.lastPathSegment == BRAND) return ParcelFileDescriptor.open(brand(ctx), ParcelFileDescriptor.MODE_READ_ONLY)
        val url = decode(uri) ?: throw FileNotFoundException("bad artwork uri")
        // A cover that cannot be fetched (offline, moved) falls back to the After Dark brand art, so the
        // notification, lock screen and car never show an empty square.
        val file = try { cached(ctx, url) } catch (_: Exception) { brand(ctx) }
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun query(uri: Uri, p: Array<out String>?, s: String?, a: Array<out String>?, o: String?): Cursor? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, s: String?, a: Array<out String>?) = 0
    override fun update(uri: Uri, v: ContentValues?, s: String?, a: Array<out String>?) = 0

    companion object {
        const val AUTHORITY = "com.heavymoose.listen.artwork"
        private const val MAX_EDGE = 640
        private const val BRAND = "brand"

        /** After Dark brand artwork (bundled), used when a release has no cover or it cannot be loaded. */
        val BRAND_URI: Uri = Uri.Builder().scheme("content").authority(AUTHORITY).appendPath(BRAND).build()

        @Synchronized
        private fun brand(ctx: Context): File {
            val out = File(File(ctx.cacheDir, "artwork").apply { mkdirs() }, "brand-after-dark.jpg")
            if (!out.exists() || out.length() == 0L) {
                ctx.resources.openRawResource(com.heavymoose.listen.R.raw.hm_brand_art).use { i -> out.outputStream().use { i.copyTo(it) } }
            }
            return out
        }

        fun uriFor(httpsUrl: String?): Uri? {
            if (httpsUrl.isNullOrBlank()) return null
            val token = Base64.encodeToString(httpsUrl.toByteArray(), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
            return Uri.Builder().scheme("content").authority(AUTHORITY).appendPath(token).build()
        }

        private fun decode(uri: Uri): String? = try {
            val url = String(Base64.decode(uri.lastPathSegment ?: return null, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING))
            val u = URI(url)
            if (u.scheme == "https" && u.host == Catalog.PRODUCTION_HOST) url else null
        } catch (_: Exception) { null }

        @Synchronized
        private fun cached(ctx: Context, url: String): File {
            val dir = File(ctx.cacheDir, "artwork").apply { mkdirs() }
            val name = MessageDigest.getInstance("SHA-256").digest(url.toByteArray()).joinToString("") { "%02x".format(it) }.take(32)
            val out = File(dir, "$name.jpg")
            if (out.exists() && out.length() > 0) return out
            val conn = URL(url).openConnection() as HttpURLConnection
            conn.connectTimeout = 10_000; conn.readTimeout = 15_000
            if (conn.responseCode != 200) throw FileNotFoundException("HTTP ${conn.responseCode}")
            val bytes = conn.inputStream.use { it.readBytes() }
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            var sample = 1
            while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= MAX_EDGE) sample *= 2
            val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
                ?: throw FileNotFoundException("undecodable artwork")
            val tmp = File(dir, "$name.tmp")
            tmp.outputStream().use { bmp.compress(Bitmap.CompressFormat.JPEG, 88, it) }
            bmp.recycle()
            tmp.renameTo(out)
            return out
        }
    }
}
