package com.heavymoose.listen.playback

import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.ShuffleOrder
import androidx.media3.session.MediaSession
import com.heavymoose.listen.diag.Diagnostics
import com.heavymoose.listen.queue.ShuffleCycle

/**
 * The player the media session exposes. Everything is forwarded to ExoPlayer; this layer only
 * (1) records each command and which controller sent it (Bluetooth, Android Auto, system UI, the
 * app), (2) separates explicit user pauses from automatic interruptions, and (3) starts a fresh
 * no-repeat shuffle cycle at the chosen song whenever a queue is set or shuffle is switched on.
 */
@UnstableApi
class HeavyMoosePlayer(
    val exo: ExoPlayer,
    private val session: () -> MediaSession?,
    private val onUserPause: () -> Unit,
    private val onUserPlay: () -> Unit,
) : ForwardingPlayer(exo) {

    fun source(): String = try { session()?.controllerForCurrentRequest?.packageName } catch (_: Exception) { null } ?: "app"

    private fun cmd(name: String, vararg extra: Pair<String, Any?>) {
        Diagnostics.log("command", "cmd" to name, "source" to source(), "track" to exo.currentMediaItem?.mediaId,
            "index" to exo.currentMediaItemIndex, "size" to exo.mediaItemCount, *extra)
    }

    override fun play() { cmd("play"); onUserPlay(); super.play() }
    override fun pause() { cmd("pause"); onUserPause(); super.pause() }
    override fun setPlayWhenReady(playWhenReady: Boolean) {
        cmd(if (playWhenReady) "play" else "pause")
        if (playWhenReady) onUserPlay() else onUserPause()
        super.setPlayWhenReady(playWhenReady)
    }
    override fun stop() { cmd("stop"); onUserPause(); super.stop() }
    override fun seekToNext() { cmd("next"); super.seekToNext() }
    override fun seekToPrevious() { cmd("previous", "positionMs" to exo.currentPosition); super.seekToPrevious() }
    override fun seekToNextMediaItem() { cmd("next_item"); super.seekToNextMediaItem() }
    override fun seekToPreviousMediaItem() { cmd("previous_item"); super.seekToPreviousMediaItem() }
    override fun seekTo(positionMs: Long) { cmd("seek", "toMs" to positionMs); super.seekTo(positionMs) }
    override fun seekTo(mediaItemIndex: Int, positionMs: Long) { cmd("seek_item", "toIndex" to mediaItemIndex, "toMs" to positionMs); super.seekTo(mediaItemIndex, positionMs) }
    override fun setRepeatMode(repeatMode: Int) { cmd("repeat", "mode" to repeatMode); super.setRepeatMode(repeatMode) }

    override fun setShuffleModeEnabled(shuffleModeEnabled: Boolean) {
        cmd("shuffle", "on" to shuffleModeEnabled)
        super.setShuffleModeEnabled(shuffleModeEnabled)
        if (shuffleModeEnabled) startCycleAt(exo.currentMediaItemIndex)
    }

    override fun setMediaItems(mediaItems: MutableList<MediaItem>) = setMediaItems(mediaItems, true)

    override fun setMediaItems(mediaItems: MutableList<MediaItem>, resetPosition: Boolean) {
        cmd("set_queue", "items" to mediaItems.size)
        super.setMediaItems(mediaItems, resetPosition)
        if (exo.shuffleModeEnabled) startCycleAt(exo.currentMediaItemIndex)
    }

    override fun setMediaItems(mediaItems: MutableList<MediaItem>, startIndex: Int, startPositionMs: Long) {
        cmd("set_queue", "items" to mediaItems.size, "start" to startIndex)
        super.setMediaItems(mediaItems, startIndex, startPositionMs)
        if (exo.shuffleModeEnabled) startCycleAt(if (startIndex == C.INDEX_UNSET) exo.currentMediaItemIndex else startIndex)
    }

    fun startCycleAt(index: Int) {
        val n = exo.mediaItemCount
        if (n == 0) return
        setOrder(ShuffleCycle.newCycle(n, index.coerceIn(0, n - 1)))
        Diagnostics.log("shuffle_cycle_start", "size" to n, "first" to exo.getMediaItemAt(index.coerceIn(0, n - 1)).mediaId)
    }

    fun setOrder(order: IntArray) {
        if (order.size == exo.mediaItemCount) exo.setShuffleOrder(ShuffleOrder.DefaultShuffleOrder(order, System.nanoTime()))
    }

    companion object {
        /** The shuffle traversal the player will follow, read back from the timeline. */
        fun shuffledIndices(t: Timeline): IntArray {
            if (t.isEmpty) return IntArray(0)
            val out = ArrayList<Int>(t.windowCount)
            var i = t.getFirstWindowIndex(true)
            while (i != C.INDEX_UNSET && out.size < t.windowCount) {
                out.add(i)
                i = t.getNextWindowIndex(i, Player.REPEAT_MODE_OFF, true)
            }
            return out.toIntArray()
        }
    }
}
