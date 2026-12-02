package com.heavymoose.listen.queue

import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant

/**
 * The web Listening Room's collection backup (library-backup.mjs): format
 * `gfv-listening-room-collection`, version 1. Preferences and catalog IDs only — never audio,
 * filenames, tokens or device data. Files exported here import into the web app and vice versa.
 */
object CollectionBackup {
    const val FORMAT = "gfv-listening-room-collection"
    const val VERSION = 1
    const val MAX_CHARS = 1024 * 1024

    data class Summary(
        val addedLikes: Int,
        val addedPlaylists: Int,
        val restoredQueue: Boolean,
        val skippedUnknownTrackReferences: Int,
        val wasMerged: Boolean,
    )

    fun create(state: QueueState, trackIds: Set<String>, now: Instant = Instant.now()): String {
        val s = QueueState.restore(state.toJson().toString(), trackIds)
        val collection = JSONObject().apply {
            put("likes", JSONArray(s.likes))
            put("playlists", JSONArray(s.playlists.map { JSONObject().put("id", it.id).put("name", it.name).put("ids", JSONArray(it.ids)) }))
            put("queue", JSONArray(s.queue))
            put("recent", JSONArray(s.recent))
            put("current", s.current ?: JSONObject.NULL)
            put("time", s.time)
            put("shuffle", s.shuffle)
            put("repeat", s.repeat)
            put("continuous", s.continuous)
            put("volume", s.volume)
        }
        return JSONObject().put("format", FORMAT).put("version", VERSION)
            .put("exportedAt", now.toString()).put("collection", collection).toString(2) + "\n"
    }

    private fun union(a: List<String>, b: List<String>, limit: Int = 10000) = LinkedHashSet(a + b).take(limit)

    fun merge(raw: String, current: QueueState, trackIds: Set<String>): Pair<QueueState, Summary> {
        require(raw.length <= MAX_CHARS) { "This is not a supported Listening Room backup (1 MB maximum)." }
        val payload = try { JSONObject(raw) } catch (_: Exception) { throw IllegalArgumentException("The backup is not valid JSON.") }
        val collection = payload.optJSONObject("collection")
        if (payload.optString("format") != FORMAT || payload.optInt("version", -1) != VERSION || collection == null ||
            collection.optJSONArray("likes") == null || collection.optJSONArray("playlists") == null
        ) throw IllegalArgumentException("This file is not a compatible Listening Room collection backup.")

        val previous = QueueState.restore(current.toJson().toString(), trackIds)
        val incoming = QueueState.restore(collection.toString(), trackIds)
        val fresh = previous.current == null && previous.queue.isEmpty() && previous.likes.isEmpty() && previous.playlists.isEmpty()
        val playlists = previous.playlists.toMutableList()
        for (entry in incoming.playlists) {
            val i = playlists.indexOfFirst { it.id == entry.id }
            if (i >= 0) playlists[i] = playlists[i].copy(ids = union(playlists[i].ids, entry.ids))
            else if (playlists.size < 30) playlists.add(entry)
        }
        val merged = previous.copy(
            likes = union(previous.likes, incoming.likes),
            playlists = playlists,
            recent = union(previous.recent, incoming.recent, 30),
            queue = previous.queue.ifEmpty { incoming.queue },
            current = previous.current ?: incoming.current,
            time = if (previous.current != null) previous.time else incoming.time,
            shuffle = if (fresh) incoming.shuffle else previous.shuffle,
            repeat = if (fresh) incoming.repeat else previous.repeat,
            continuous = if (fresh) incoming.continuous else previous.continuous,
            volume = if (fresh) incoming.volume else previous.volume,
        )
        val safe = QueueState.restore(merged.toJson().toString(), trackIds)
        fun ids(arr: JSONArray?) = if (arr == null) emptyList() else (0 until arr.length()).map { arr.opt(it) }
        val pl = collection.getJSONArray("playlists")
        val claimed = ids(collection.optJSONArray("likes")) + ids(collection.optJSONArray("queue")) +
            ids(collection.optJSONArray("recent")) +
            (0 until pl.length()).flatMap { ids(pl.optJSONObject(it)?.optJSONArray("ids")) }
        val skipped = claimed.count { it !is String || it !in trackIds }
        return safe to Summary(
            addedLikes = safe.likes.size - previous.likes.size,
            addedPlaylists = safe.playlists.size - previous.playlists.size,
            restoredQueue = fresh && safe.queue.isNotEmpty(),
            skippedUnknownTrackReferences = skipped,
            wasMerged = !fresh,
        )
    }

    /**
     * The service's collection/preferences after a confirmed import of [merged]. [merge] already
     * decided which preferences win (the backup's on a fresh install, the device's otherwise), so the
     * merged continuous-play and volume values are adopted as they are.
     */
    fun adoptImported(prefs: QueueState, merged: QueueState): QueueState =
        prefs.copy(
            likes = merged.likes, playlists = merged.playlists, recent = merged.recent,
            continuous = merged.continuous, volume = merged.volume,
        )
}
