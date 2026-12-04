package com.heavymoose.listen.playback

import android.net.Uri
import android.os.Bundle
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.session.MediaConstants
import com.heavymoose.listen.catalog.Catalog
import com.heavymoose.listen.catalog.Track
import com.heavymoose.listen.queue.QueueState

/**
 * The browse tree shown to Android Auto, Bluetooth/AVRCP browsing, system media controls and the
 * phone UI. It uses the car's standard media templates (tabs, lists, grids) — no custom driving UI.
 *
 *   root ─┬─ Home ── Shuffle everything (playable), Liked songs, playlists
 *         ├─ Albums ── album ── songs (playable; plays the album, then continues into the library)
 *         └─ Songs ── every playable song A–Z (plays the whole library from that song)
 *
 * Player items always use the stable catalog track ID as mediaId. Browse IDs carry their context.
 */
object LibraryTree {
    const val ROOT = "hm:root"
    const val RECENT_ROOT = "hm:recent"
    const val HOME = "hm:home"
    const val ALBUMS = "hm:albums"
    const val SONGS = "hm:songs"
    const val LIKES = "hm:likes"
    const val SHUFFLE_ALL = "hm:shuffle-all"
    const val EXTRA_APP_EXCLUSIVE = "hm.appExclusive"
    private const val ALBUM = "hm:album/"
    private const val ALBUM_TRACK = "hm:at/"
    private const val SONG_TRACK = "hm:st/"
    private const val LIKED_TRACK = "hm:lt/"
    private const val PLAYLIST = "hm:pl/"
    private const val PLAYLIST_TRACK = "hm:pt/"

    const val EXTRA_DOWNLOAD_ALLOWED = "com.heavymoose.listen.DOWNLOAD_ALLOWED"
    const val EXTRA_ALBUM_ID = "com.heavymoose.listen.ALBUM_ID"

    fun albumId(albumId: String) = ALBUM + albumId
    fun albumTrackId(albumId: String, trackId: String) = "$ALBUM_TRACK$albumId/$trackId"
    fun songTrackId(trackId: String) = SONG_TRACK + trackId

    /** How a chosen browse item should be queued. */
    data class Selection(
        val trackIds: List<String>,
        val startIndex: Int,
        val shuffle: Boolean,
        val repeatAll: Boolean,
        val source: String, // "all" (whole library) or "list" (album / playlist)
    )

    fun root(): MediaItem = folder(ROOT, "Heavy Moose", null, MediaMetadata.MEDIA_TYPE_FOLDER_MIXED)

    fun rootExtras(): Bundle = Bundle().apply {
        putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_BROWSABLE, MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_LIST_ITEM)
        putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_PLAYABLE, MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_LIST_ITEM)
        putBoolean("android.media.browse.SEARCH_SUPPORTED", true)
    }

    fun children(parentId: String, catalog: Catalog, state: QueueState, art: (String?) -> Uri?): List<MediaItem>? {
        return when {
            parentId == ROOT -> listOf(
                folder(HOME, "Home", null, MediaMetadata.MEDIA_TYPE_FOLDER_MIXED),
                folder(ALBUMS, "Albums", "${catalog.playableAlbums.size} releases", MediaMetadata.MEDIA_TYPE_FOLDER_ALBUMS,
                    Bundle().apply { putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_BROWSABLE, MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_GRID_ITEM) }),
                folder(SONGS, "Songs", "${catalog.tracks.size} songs", MediaMetadata.MEDIA_TYPE_FOLDER_MIXED),
            )
            parentId == HOME -> buildList {
                add(shuffleItem(catalog))
                if (state.likes.isNotEmpty()) add(folder(LIKES, "Liked songs", "${state.likes.size} songs", MediaMetadata.MEDIA_TYPE_PLAYLIST))
                state.playlists.filter { it.ids.isNotEmpty() }.forEach {
                    add(folder(PLAYLIST + it.id, it.name, "${it.ids.size} songs", MediaMetadata.MEDIA_TYPE_PLAYLIST))
                }
            }
            parentId == ALBUMS -> catalog.playableAlbums.map { a ->
                val count = catalog.albumTracks(a.id).size
                MediaItem.Builder().setMediaId(albumId(a.id)).setMediaMetadata(
                    MediaMetadata.Builder()
                        .setTitle(a.title)
                        .setSubtitle(listOf(catalog.artistName(a.artistId), a.year, "$count songs").filter { it.isNotBlank() }.joinToString(" · "))
                        .setArtist(catalog.artistName(a.artistId))
                        .setAlbumTitle(a.title)
                        .setArtworkUri(art(a.coverUrl))
                        .setIsBrowsable(true).setIsPlayable(false)
                        .setMediaType(MediaMetadata.MEDIA_TYPE_ALBUM)
                        .setExtras(android.os.Bundle().apply { putBoolean(EXTRA_APP_EXCLUSIVE, a.appExclusive) })
                        .build(),
                ).build()
            }
            parentId.startsWith(ALBUM) -> {
                val album = catalog.albumsById[parentId.removePrefix(ALBUM)] ?: return null
                catalog.albumTracks(album.id).mapIndexed { i, t -> track(t, catalog, art, albumTrackId(album.id, t.id), i + 1) }
            }
            parentId == SONGS -> catalog.tracks.sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.title })
                .map { track(it, catalog, art, songTrackId(it.id)) }
            parentId == LIKES -> state.likes.mapNotNull { catalog.tracksById[it] }.map { track(it, catalog, art, LIKED_TRACK + it.id) }
            parentId.startsWith(PLAYLIST) -> {
                val p = state.playlists.firstOrNull { it.id == parentId.removePrefix(PLAYLIST) } ?: return null
                p.ids.mapNotNull { catalog.tracksById[it] }.map { track(it, catalog, art, "$PLAYLIST_TRACK${p.id}/${it.id}") }
            }
            else -> null
        }
    }

    fun item(mediaId: String, catalog: Catalog, state: QueueState, art: (String?) -> Uri?): MediaItem? = when {
        mediaId == ROOT -> root()
        mediaId == SHUFFLE_ALL -> shuffleItem(catalog)
        catalog.tracksById.containsKey(mediaId) -> playerItem(catalog.tracksById.getValue(mediaId), catalog, art)
        resolveTrackId(mediaId) != null ->
            catalog.tracksById[resolveTrackId(mediaId)]?.let { track(it, catalog, art, mediaId) }
        else -> children(parentOf(mediaId), catalog, state, art)?.firstOrNull { it.mediaId == mediaId }
    }

    private fun parentOf(mediaId: String): String = when {
        mediaId in setOf(HOME, ALBUMS, SONGS) -> ROOT
        mediaId.startsWith(ALBUM) -> ALBUMS
        else -> HOME
    }

    private fun resolveTrackId(mediaId: String): String? = when {
        mediaId.startsWith(ALBUM_TRACK) -> mediaId.removePrefix(ALBUM_TRACK).substringAfter('/')
        mediaId.startsWith(SONG_TRACK) -> mediaId.removePrefix(SONG_TRACK)
        mediaId.startsWith(LIKED_TRACK) -> mediaId.removePrefix(LIKED_TRACK)
        mediaId.startsWith(PLAYLIST_TRACK) -> mediaId.removePrefix(PLAYLIST_TRACK).substringAfter('/')
        else -> null
    }

    /** Turns a chosen browse/search/player ID into a full queue. Null if the ID is unknown. */
    fun select(mediaId: String, catalog: Catalog, state: QueueState, random: kotlin.random.Random = kotlin.random.Random.Default): Selection? {
        val library = catalog.libraryIds
        if (mediaId == SHUFFLE_ALL) {
            if (library.isEmpty()) return null
            return Selection(library, random.nextInt(library.size), shuffle = true, repeatAll = true, source = "all")
        }
        fun inList(ids: List<String>, id: String, repeatAll: Boolean, source: String): Selection? {
            val list = ids.filter { catalog.tracksById.containsKey(it) }.distinct()
            val i = list.indexOf(id); if (i < 0) return null
            return Selection(list, i, shuffle = false, repeatAll = repeatAll, source = source)
        }
        return when {
            mediaId.startsWith(ALBUM_TRACK) -> {
                val rest = mediaId.removePrefix(ALBUM_TRACK)
                inList(catalog.albumsById[rest.substringBefore('/')]?.trackIds ?: emptyList(), rest.substringAfter('/'), false, "list")
            }
            mediaId.startsWith(SONG_TRACK) -> inList(library, mediaId.removePrefix(SONG_TRACK), true, "all")
            mediaId.startsWith(LIKED_TRACK) -> inList(state.likes, mediaId.removePrefix(LIKED_TRACK), false, "list")
            mediaId.startsWith(PLAYLIST_TRACK) -> {
                val rest = mediaId.removePrefix(PLAYLIST_TRACK)
                inList(state.playlists.firstOrNull { it.id == rest.substringBefore('/') }?.ids ?: emptyList(), rest.substringAfter('/'), false, "list")
            }
            mediaId.startsWith(ALBUM) -> catalog.albumsById[mediaId.removePrefix(ALBUM)]?.let { a ->
                a.trackIds.firstOrNull { catalog.tracksById.containsKey(it) }?.let { inList(a.trackIds, it, false, "list") }
            }
            catalog.tracksById.containsKey(mediaId) -> {
                val t = catalog.tracksById.getValue(mediaId)
                inList(catalog.albumsById[t.albumId]?.trackIds ?: listOf(mediaId), mediaId, false, "list")
            }
            else -> null
        }
    }

    fun search(query: String, catalog: Catalog, art: (String?) -> Uri?): List<MediaItem> {
        val q = query.lowercase().trim()
        if (q.isEmpty()) return listOf(shuffleItem(catalog))
        val albums = catalog.playableAlbums.filter { "${it.title} ${catalog.artistName(it.artistId)} ${it.genre}".lowercase().contains(q) }
        val tracks = catalog.tracks.filter {
            "${it.title} ${catalog.artistName(it.artistId)} ${catalog.albumsById[it.albumId]?.title}".lowercase().contains(q)
        }
        return albums.flatMap { a -> catalog.albumTracks(a.id).take(1).map { track(it, catalog, art, albumTrackId(a.id, it.id)) } } +
            tracks.map { track(it, catalog, art, albumTrackId(it.albumId, it.id)) }.distinctBy { it.mediaId }
    }

    fun shuffleItem(catalog: Catalog): MediaItem = MediaItem.Builder().setMediaId(SHUFFLE_ALL).setMediaMetadata(
        MediaMetadata.Builder()
            .setTitle("Shuffle everything")
            .setSubtitle("${catalog.tracks.size} songs · every song once before any repeats")
            .setArtist("Heavy Moose")
            .setIsBrowsable(false).setIsPlayable(true)
            .setMediaType(MediaMetadata.MEDIA_TYPE_PLAYLIST)
            .build(),
    ).build()

    /** The item handed to ExoPlayer: stable track ID, absolute HTTPS URL, full metadata. */
    fun playerItem(t: Track, catalog: Catalog, art: (String?) -> Uri?): MediaItem =
        track(t, catalog, art, t.id).buildUpon().setUri(t.audioUrl).build()

    private fun track(t: Track, catalog: Catalog, art: (String?) -> Uri?, mediaId: String, number: Int? = null): MediaItem {
        val album = catalog.albumsById[t.albumId]
        val n = number ?: album?.trackIds?.indexOf(t.id)?.takeIf { it >= 0 }?.plus(1)
        return MediaItem.Builder().setMediaId(mediaId).setMediaMetadata(
            MediaMetadata.Builder()
                .setTitle(t.title)
                .setArtist(catalog.artistName(t.artistId))
                .setAlbumTitle(album?.title)
                .setAlbumArtist(album?.let { catalog.artistName(it.artistId) })
                .setDisplayTitle(t.title)
                .setSubtitle(listOfNotNull(catalog.artistName(t.artistId).ifBlank { null }, album?.title).joinToString(" · "))
                .setTrackNumber(n)
                .setTotalTrackCount(album?.trackIds?.size)
                .setArtworkUri(art(album?.coverUrl))
                .setIsBrowsable(false).setIsPlayable(true)
                .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
                .setExtras(Bundle().apply {
                    putBoolean(EXTRA_DOWNLOAD_ALLOWED, t.downloadAllowed)
                    putString(EXTRA_ALBUM_ID, t.albumId)
                })
                .build(),
        ).build()
    }

    private fun folder(id: String, title: String, subtitle: String?, type: Int, extras: Bundle? = null): MediaItem =
        MediaItem.Builder().setMediaId(id).setMediaMetadata(
            MediaMetadata.Builder().setTitle(title).setSubtitle(subtitle)
                .setIsBrowsable(true).setIsPlayable(false).setMediaType(type).setExtras(extras).build(),
        ).build()
}
