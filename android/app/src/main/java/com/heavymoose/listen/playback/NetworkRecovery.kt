package com.heavymoose.listen.playback

/**
 * Decides what to do after a network failure. Rules:
 * - Never skip a recording because the connection dropped: retry the same song at the same position.
 * - Resume sound automatically only if the listener still wanted playback and the outage was short
 *   ([resumeWindowMs]); otherwise reconnect paused so nothing starts playing unexpectedly.
 * - An explicit pause during the outage always wins.
 */
class NetworkRecovery(private val resumeWindowMs: Long = 10 * 60_000L) {
    enum class Action { NONE, RETRY_PLAYING, RETRY_PAUSED }

    var awaiting = false; private set
    var wantsPlayback = false; private set
    var since = 0L; private set
    var attempts = 0; private set

    fun onNetworkError(playWhenReady: Boolean, now: Long) {
        if (!awaiting) { since = now; attempts = 0; wantsPlayback = playWhenReady }
        awaiting = true
    }

    fun onUserPause() { wantsPlayback = false }
    fun onUserPlay() { wantsPlayback = true }

    /** Called when a network becomes available or on the periodic retry tick. */
    fun decide(now: Long): Action {
        if (!awaiting) return Action.NONE
        attempts++
        return if (wantsPlayback && now - since <= resumeWindowMs) Action.RETRY_PLAYING else Action.RETRY_PAUSED
    }

    /** Playback reached READY again. */
    fun onRecovered() { awaiting = false; attempts = 0 }
}
