package com.heavymoose.listen.queue

import org.json.JSONArray
import org.json.JSONObject

data class Playlist(val id: String, val name: String, val ids: List<String>)

/**
 * Persisted listening state. Field names and limits follow the web app's player.mjs `restore`, so the
 * collection backup format (gfv-listening-room-collection v1) round-trips between web and native.
 * `shuffleOrder` is native-only: the remaining no-repeat cycle as track IDs.
 */
data class QueueState(
    val queue: List<String> = emptyList(),
    val current: String? = null,
    val time: Double = 0.0,
    val shuffle: Boolean = false,
    val shuffleOrder: List<String> = emptyList(),
    val repeat: String = "off",
    val queueSource: String? = null,
    val release: String? = null,
    val likes: List<String> = emptyList(),
    val playlists: List<Playlist> = emptyList(),
    val recent: List<String> = emptyList(),
    val continuous: Boolean = true,
    val volume: Double = 0.8,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("queue", JSONArray(queue))
        put("current", current ?: JSONObject.NULL)
        put("time", time)
        put("shuffle", shuffle)
        put("shuffleOrder", JSONArray(shuffleOrder))
        put("repeat", repeat)
        put("queueSource", queueSource ?: JSONObject.NULL)
        put("release", release ?: JSONObject.NULL)
        put("likes", JSONArray(likes))
        put("playlists", JSONArray(playlists.map { p ->
            JSONObject().put("id", p.id).put("name", p.name).put("ids", JSONArray(p.ids))
        }))
        put("recent", JSONArray(recent))
        put("continuous", continuous)
        put("volume", volume)
    }

    companion object {
        private val PLAYLIST_ID = Regex("^[a-z0-9-]{1,80}$", RegexOption.IGNORE_CASE)

        /** Port of player.mjs restore(): drops unknown IDs, duplicates and out-of-range values. */
        fun restore(raw: String?, trackIds: Set<String>): QueueState {
            val saved = try { raw?.let { JSONObject(it) } } catch (_: Exception) { null } ?: JSONObject()
            fun valid(key: String, o: JSONObject = saved, max: Int = 10000): List<String> {
                val arr = o.optJSONArray(key) ?: return emptyList()
                val out = LinkedHashSet<String>()
                for (i in 0 until arr.length()) {
                    val id = arr.opt(i) as? String ?: continue
                    if (id in trackIds) out.add(id)
                }
                return out.take(max)
            }
            val queue = valid("queue")
            val queueSet = queue.toSet()
            val playlists = saved.optJSONArray("playlists")?.let { arr ->
                (0 until minOf(arr.length(), 30)).mapNotNull { i ->
                    val p = arr.optJSONObject(i) ?: return@mapNotNull null
                    val id = p.opt("id") as? String ?: return@mapNotNull null
                    val name = (p.opt("name") as? String)?.trim().orEmpty()
                    if (!PLAYLIST_ID.matches(id) || name.isEmpty()) null
                    else Playlist(id, name.take(50), valid("ids", p))
                }
            } ?: emptyList()
            val current = (saved.opt("current") as? String)?.takeIf { it in trackIds }
            val time = (saved.opt("time") as? Number)?.toDouble()?.takeIf { it.isFinite() }?.coerceAtLeast(0.0) ?: 0.0
            val volume = (saved.opt("volume") as? Number)?.toDouble()?.takeIf { it.isFinite() }?.coerceIn(0.0, 1.0) ?: 0.8
            return QueueState(
                queue = queue,
                current = current,
                time = time,
                shuffle = saved.opt("shuffle") == true,
                shuffleOrder = valid("shuffleOrder").filter { it in queueSet },
                repeat = (saved.opt("repeat") as? String)?.takeIf { it in setOf("off", "all", "one") } ?: "off",
                queueSource = (saved.opt("queueSource") as? String)?.takeIf { it == "all" || it == "list" },
                release = (saved.opt("release") as? String)?.take(64),
                likes = valid("likes"),
                playlists = playlists,
                recent = valid("recent", max = 30),
                continuous = saved.opt("continuous") != false,
                volume = volume,
            )
        }

        /** player.mjs looksLikeLibraryQueue. */
        fun looksLikeLibraryQueue(state: QueueState, albumOf: Map<String, String>): Boolean {
            state.queueSource?.let { return it == "all" }
            if (state.queue.isEmpty()) return false
            if (state.repeat == "all") return true
            return state.queue.mapNotNull { albumOf[it] }.toSet().size >= 3
        }

        /** player.mjs extendQueue: requested order first, then the rest of the library once. */
        fun extendQueue(queue: List<String>, library: List<String>): List<String> {
            val seen = LinkedHashSet(queue)
            for (id in library) seen.add(id)
            return seen.toList()
        }
    }
}

/** Result of adopting a new catalog release (player.mjs reconcileRelease). */
data class Reconciled(val state: QueueState, val changed: Boolean, val rebuilt: Boolean)

object Reconcile {
    fun apply(state: QueueState, release: String, library: List<String>, albumOf: Map<String, String>): Reconciled {
        if (state.release == release) return Reconciled(state, changed = false, rebuilt = false)
        if (!QueueState.looksLikeLibraryQueue(state, albumOf)) {
            return Reconciled(state.copy(release = release), changed = true, rebuilt = false)
        }
        val lib = library.toSet()
        // Keep the played part of the cycle; every new song joins the not-yet-played remainder.
        val order = state.shuffleOrder.filter { it in lib }
        return Reconciled(
            state.copy(
                release = release,
                queue = library,
                queueSource = "all",
                shuffleOrder = order,
                current = state.current?.takeIf { it in lib },
            ),
            changed = true, rebuilt = true,
        )
    }
}
