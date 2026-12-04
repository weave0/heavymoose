package com.heavymoose.listen.catalog

import com.heavymoose.listen.BuildConfig

import org.json.JSONArray
import org.json.JSONObject
import java.net.URI

data class Artist(val id: String, val name: String, val imageUrl: String?)

data class Album(
    val id: String,
    val artistId: String,
    val title: String,
    val year: String,
    val genre: String,
    val coverUrl: String?,
    val expectedTracks: Int,
    /** Playable track IDs in release order (metadata-only albums have none). */
    val trackIds: List<String>,
    /** Released only in the Listening Room apps (e.g. Mooseium); shown with an "App exclusive" tag. */
    val appExclusive: Boolean = false,
)

data class Track(
    val id: String,
    val albumId: String,
    val artistId: String,
    val title: String,
    /** Absolute HTTPS URL resolved against the catalog origin. Never bundled or copied. */
    val audioUrl: String,
    /** Artist-approved download permission. The native app never saves restricted recordings. */
    val downloadAllowed: Boolean,
    val metadataStatus: String?,
)

/**
 * The Listening Room catalog exactly as published at https://listen.heavymoose.com/catalog.json.
 * Track IDs are the stable identity shared with the web app (saved queues, likes, playlists, backups).
 */
class Catalog(
    val label: String,
    val artists: List<Artist>,
    val albums: List<Album>,
    val tracks: List<Track>,
) {
    val artistsById: Map<String, Artist> = artists.associateBy { it.id }
    val albumsById: Map<String, Album> = albums.associateBy { it.id }
    val tracksById: Map<String, Track> = tracks.associateBy { it.id }

    /** Same fingerprint the web app stores as `release` (player.mjs catalogRelease). */
    val release: String by lazy { catalogRelease(tracks.map { it.id }) }

    /** Whole library in catalog order (album order, then track order), playable tracks only. */
    val libraryIds: List<String> by lazy {
        val seen = LinkedHashSet<String>()
        for (a in albums) for (id in a.trackIds) if (tracksById.containsKey(id)) seen.add(id)
        seen.toList()
    }

    /** Albums that currently have at least one playable recording. */
    val playableAlbums: List<Album> by lazy { albums.filter { a -> a.trackIds.any { tracksById.containsKey(it) } } }

    fun albumTracks(albumId: String): List<Track> =
        albumsById[albumId]?.trackIds?.mapNotNull { tracksById[it] } ?: emptyList()

    fun artistName(artistId: String): String = artistsById[artistId]?.name ?: ""

    companion object {
        const val PRODUCTION_HOST = "listen.heavymoose.com"

        /**
         * Parses and validates the catalog. Relative `src`/`cover` paths resolve against [catalogUrl].
         * Audio must be HTTPS on the catalog host or the production Listening Room host; anything else
         * is dropped rather than played.
         */
        fun parse(json: String, catalogUrl: String): Catalog {
            val root = JSONObject(json)
            val base = URI(catalogUrl)
            val allowedHosts = setOf(base.host, PRODUCTION_HOST)
            val localTest = BuildConfig.TEST_HOOKS && base.scheme == "http" && (base.host == "127.0.0.1" || base.host == "localhost")

            fun resolve(path: String?): String? {
                if (path.isNullOrBlank()) return null
                val uri = try { base.resolve(path.trim()) } catch (_: Exception) { return null }
                val okScheme = uri.scheme == "https" || (localTest && uri.scheme == "http" && uri.host == base.host)
                return if (okScheme && uri.host in allowedHosts) uri.toString() else null
            }

            val artists = root.optJSONArray("artists").objects().mapNotNull { o ->
                val id = o.optString("id"); if (id.isBlank()) null
                else Artist(id, o.optString("name", id), resolve(o.optString("image", "")))
            }
            val rawTracks = root.optJSONArray("tracks").objects().mapNotNull { o ->
                val id = o.optString("id")
                val src = resolve(o.optString("src", ""))
                if (id.isBlank() || src == null) null
                else Track(
                    id = id,
                    albumId = o.optString("albumId"),
                    artistId = o.optString("artistId"),
                    title = o.optString("title", id),
                    audioUrl = src,
                    downloadAllowed = o.optBoolean("downloadAllowed", false),
                    metadataStatus = if (o.has("metadataStatus")) o.optString("metadataStatus") else null,
                )
            }
            // Keep the first occurrence of any duplicated ID, like a Map keyed by ID in the web app.
            val tracks = rawTracks.distinctBy { it.id }
            val albums = root.optJSONArray("albums").objects().mapNotNull { o ->
                val id = o.optString("id"); if (id.isBlank()) return@mapNotNull null
                Album(
                    id = id,
                    artistId = o.optString("artistId"),
                    title = o.optString("title", id),
                    year = o.optString("year", ""),
                    genre = o.optString("genre", ""),
                    coverUrl = resolve(o.optString("cover", "")),
                    expectedTracks = o.optInt("expectedTracks", 0),
                    trackIds = o.optJSONArray("tracks").strings(),
                    appExclusive = o.optBoolean("appExclusive", false),
                )
            }
            require(tracks.isNotEmpty()) { "Catalog has no playable tracks" }
            return Catalog(root.optString("label", "Heavy Moose"), artists, albums, tracks)
        }

        /**
         * Port of player.mjs catalogRelease: track count plus FNV-1a (32-bit) of the sorted IDs joined
         * by '\n', iterating Unicode code points, printed in base 36.
         */
        fun catalogRelease(ids: List<String>): String {
            val sorted = ids.sortedWith { a, b -> compareUtf16(a, b) }
            val joined = sorted.joinToString("\n")
            var h = 2166136261L.toInt()
            var i = 0
            while (i < joined.length) {
                val cp = joined.codePointAt(i)
                h = h xor cp
                h *= 16777619
                i += Character.charCount(cp)
            }
            return sorted.size.toString() + "-" + (h.toLong() and 0xffffffffL).toString(36)
        }

        /** JavaScript's default sort compares UTF-16 code units, which is what String.compareTo does. */
        private fun compareUtf16(a: String, b: String) = a.compareTo(b)

        private fun JSONArray?.objects(): List<JSONObject> =
            if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }

        private fun JSONArray?.strings(): List<String> =
            if (this == null) emptyList() else (0 until length()).mapNotNull { optString(it, null) }
    }
}
