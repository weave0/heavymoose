package com.heavymoose.listen.queue

import android.content.Context

/** App-private persistence for the listening state (queue, position, likes, playlists). */
class StateStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("listening_state", Context.MODE_PRIVATE)

    fun raw(): String? = prefs.getString(KEY, null)

    fun load(trackIds: Set<String>): QueueState = QueueState.restore(raw(), trackIds)

    /** Loads without catalog validation (used before any catalog is available). */
    fun loadUnchecked(): QueueState = QueueState.restore(raw(), AnyId)

    fun save(state: QueueState) { prefs.edit().putString(KEY, state.toJson().toString()).apply() }

    fun saveNow(state: QueueState) { prefs.edit().putString(KEY, state.toJson().toString()).commit() }

    private object AnyId : AbstractSet<String>() {
        override val size = Int.MAX_VALUE
        override fun contains(element: String) = true
        override fun iterator(): Iterator<String> = emptyList<String>().iterator()
    }

    companion object { private const val KEY = "state" }
}
