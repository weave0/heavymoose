package com.heavymoose.listen.playback

import android.app.PendingIntent
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import androidx.core.content.IntentCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSourceBitmapLoader
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.session.CacheBitmapLoader
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaLibraryService.LibraryParams
import androidx.media3.session.MediaLibraryService.MediaLibrarySession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionError
import androidx.media3.session.SessionResult
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.heavymoose.listen.BuildConfig
import com.heavymoose.listen.R
import com.heavymoose.listen.catalog.Catalog
import com.heavymoose.listen.catalog.CatalogRepository
import com.heavymoose.listen.diag.Diagnostics
import com.heavymoose.listen.queue.CollectionBackup
import com.heavymoose.listen.queue.QueueState
import com.heavymoose.listen.queue.Reconcile
import com.heavymoose.listen.queue.ShuffleCycle
import com.heavymoose.listen.queue.StateStore
import com.heavymoose.listen.ui.MainActivity
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.guava.future
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject

/**
 * The native playback engine: a Media3 MediaLibraryService running ExoPlayer in a media-playback
 * foreground service. The whole queue lives in ExoPlayer, so song-to-song transitions, media
 * buttons, audio focus and Bluetooth all work with the screen locked and without any Activity,
 * WebView or JavaScript timer.
 */
@UnstableApi
class PlaybackService : MediaLibraryService() {

    private val scope = MainScope()
    private val main = Handler(Looper.getMainLooper())
    private lateinit var exo: ExoPlayer
    private lateinit var player: HeavyMoosePlayer
    private var session: MediaLibrarySession? = null
    private lateinit var repo: CatalogRepository
    private lateinit var store: StateStore
    private lateinit var monitors: SystemMonitors
    private val powerManager by lazy { getSystemService(android.os.PowerManager::class.java) }
    private val recovery = NetworkRecovery()

    private var catalog: Catalog? = null
    private val firstCatalog = CompletableDeferred<Catalog>()
    /** Collection (likes, playlists, recent) and queue preferences that are not player state. */
    private var prefsState = QueueState()
    private var queueSource: String? = null
    private var continuous = true
    private var lastIndex = C.INDEX_UNSET
    private var consecutiveSkips = 0
    private var refreshing = false
    private var refreshAgain: String? = null
    /** Test builds only: after each new song becomes ready, jump to [testSkimMs] before its end so a
     *  Doze/locked transition test can observe many natural end-of-song transitions in minutes. */
    private var testSkimMs = 0L
    private var skimPending = false

    private val art: (String?) -> android.net.Uri? = { ArtworkProvider.uriFor(it) ?: ArtworkProvider.BRAND_URI }

    override fun onCreate() {
        super.onCreate()
        Diagnostics.init(this)
        Diagnostics.log("service_create")
        repo = CatalogRepository(this)
        store = StateStore(this)

        val http = DefaultHttpDataSource.Factory()
            .setUserAgent("HeavyMooseListeningRoom/${BuildConfig.VERSION_NAME} (Android)")
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(20_000)
            .setAllowCrossProtocolRedirects(false)
        val dataSource = DefaultDataSource.Factory(this, http)
        exo = ExoPlayer.Builder(this)
            .setAudioAttributes(
                AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(),
                /* handleAudioFocus= */ true,
            )
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .setLoadControl(
                DefaultLoadControl.Builder()
                    // Deep buffer so tunnels and cell handovers do not interrupt the song.
                    .setBufferDurationsMs(60_000, 240_000, 2_500, 5_000)
                    .setPrioritizeTimeOverSizeThresholds(true)
                    .build(),
            )
            .setMediaSourceFactory(
                DefaultMediaSourceFactory(dataSource).setLoadErrorHandlingPolicy(DefaultLoadErrorHandlingPolicy(8)),
            )
            .setSeekBackIncrementMs(10_000)
            .setSeekForwardIncrementMs(10_000)
            .build()
        exo.addListener(playerListener)

        player = HeavyMoosePlayer(
            exo,
            session = { session },
            onUserPause = { recovery.onUserPause() },
            onUserPlay = { recovery.onUserPlay(); if (recovery.awaiting) retryAfterNetworkError() },
        )

        val openApp = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        session = MediaLibrarySession.Builder(this, player, LibraryCallback())
            .setSessionActivity(openApp)
            .setBitmapLoader(CacheBitmapLoader(DataSourceBitmapLoader.Builder(this).setMaximumOutputDimension(768).build()))
            .build()

        setMediaNotificationProvider(DefaultMediaNotificationProvider.Builder(this).build().also { it.setSmallIcon(R.drawable.ic_stat_moose) })
        setListener(object : MediaSessionService.Listener {
            override fun onForegroundServiceStartNotAllowedException() {
                Diagnostics.log("foreground_start_not_allowed")
            }
        })

        monitors = SystemMonitors(this, isPlaying = { exo.isPlaying }, onNetworkAvailable = {
            if (recovery.awaiting) retryAfterNetworkError()
            if (System.currentTimeMillis() - repo.lastCheckedAt > 15 * 60_000L) refreshCatalog("network")
        })
        monitors.start()

        // Cached catalog first: the library and the saved queue are ready instantly, even offline.
        repo.loadCached()?.let { applyCatalog(it, "cache") }
        refreshCatalog("startup")
        main.postDelayed(periodic, PERIODIC_MS)
    }

    // ---- Catalog --------------------------------------------------------------------------------

    fun refreshCatalog(reason: String) {
        // A refresh asked for while another is running (e.g. "Refresh catalog now" right after the
        // startup check) runs once more afterwards instead of being dropped.
        if (refreshing) { refreshAgain = reason; return }
        refreshing = true
        Diagnostics.log("catalog_refresh", "reason" to reason)
        scope.launch {
            val fresh = withContext(Dispatchers.IO) { repo.fetch() }
            refreshing = false
            if (fresh != null) applyCatalog(fresh, "network")
            refreshAgain?.let { again -> refreshAgain = null; refreshCatalog(again) }
        }
    }

    /** Adopts a catalog. Whole-library queues gain new songs in place; playback is not interrupted. */
    private fun applyCatalog(fresh: Catalog, from: String) {
        val previous = catalog
        catalog = fresh
        if (!firstCatalog.isCompleted) firstCatalog.complete(fresh)
        val ids = fresh.tracksById.keys
        // The release the current queue was built for (before this catalog was adopted).
        var priorRelease = previous?.release

        if (previous == null) {
            val saved = store.load(ids)
            priorRelease = saved.release
            prefsState = saved
            queueSource = saved.queueSource
            continuous = saved.continuous
            if (exo.mediaItemCount == 0 && saved.queue.isNotEmpty()) restoreQueue(saved, fresh)
        }
        if (previous != null && previous.release == fresh.release && sameMetadata(previous, fresh)) {
            Diagnostics.log("catalog_unchanged", "from" to from, "release" to fresh.release)
            return
        }

        var removed = 0; var updated = 0; var added = 0
        if (exo.mediaItemCount > 0) {
            // 1. Drop withdrawn recordings.
            for (i in exo.mediaItemCount - 1 downTo 0) {
                val id = exo.getMediaItemAt(i).mediaId
                if (!fresh.tracksById.containsKey(id)) {
                    if (i == exo.currentMediaItemIndex) Diagnostics.log("current_track_withdrawn", "track" to id)
                    exo.removeMediaItem(i); removed++
                }
            }
            // 2. Refresh titles/artwork/URLs in place.
            for (i in 0 until exo.mediaItemCount) {
                val old = exo.getMediaItemAt(i)
                val t = fresh.tracksById[old.mediaId] ?: continue
                val next = LibraryTree.playerItem(t, fresh, art)
                if (old.localConfiguration?.uri != next.localConfiguration?.uri ||
                    old.mediaMetadata.title != next.mediaMetadata.title ||
                    old.mediaMetadata.albumTitle != next.mediaMetadata.albumTitle ||
                    old.mediaMetadata.artworkUri != next.mediaMetadata.artworkUri
                ) { exo.replaceMediaItem(i, next); updated++ }
            }
            // 3. Whole-library queues gain every new song (into the unplayed part of the shuffle cycle).
            val snapshot = snapshot()
            val albumOf = fresh.tracks.associate { it.id to it.albumId }
            val reconciled = Reconcile.apply(snapshot.copy(release = priorRelease), fresh.release, fresh.libraryIds, albumOf)
            if (reconciled.rebuilt) {
                val have = (0 until exo.mediaItemCount).map { exo.getMediaItemAt(it).mediaId }.toHashSet()
                val missing = fresh.libraryIds.filter { it !in have }
                if (missing.isNotEmpty()) {
                    val orderBefore = HeavyMoosePlayer.shuffledIndices(exo.currentTimeline)
                    val start = exo.mediaItemCount
                    exo.addMediaItems(missing.map { LibraryTree.playerItem(fresh.tracksById.getValue(it), fresh, art) })
                    added = missing.size
                    if (exo.shuffleModeEnabled) {
                        val pos = orderBefore.indexOf(exo.currentMediaItemIndex).coerceAtLeast(0)
                        player.setOrder(ShuffleCycle.mergeNew(orderBefore, pos, (start until exo.mediaItemCount).toList()))
                    }
                }
                queueSource = "all"
            }
        }
        prefsState = QueueState.restore(prefsState.toJson().toString(), ids)
        Diagnostics.log(
            "catalog_applied", "from" to from, "release" to fresh.release, "tracks" to fresh.tracks.size,
            "queue" to exo.mediaItemCount, "added" to added, "removed" to removed, "updated" to updated,
        )
        saveState()
        session?.let { s ->
            for (parent in listOf(LibraryTree.ROOT, LibraryTree.HOME, LibraryTree.ALBUMS, LibraryTree.SONGS)) {
                s.notifyChildrenChanged(parent, Int.MAX_VALUE, null)
            }
        }
    }

    private fun sameMetadata(a: Catalog, b: Catalog) =
        a.tracks == b.tracks && a.albums == b.albums && a.artists == b.artists

    private fun restoreQueue(saved: QueueState, c: Catalog) {
        val items = saved.queue.mapNotNull { c.tracksById[it] }.map { LibraryTree.playerItem(it, c, art) }
        if (items.isEmpty()) return
        val start = saved.current?.let { cur -> items.indexOfFirst { it.mediaId == cur } }?.takeIf { it >= 0 } ?: 0
        exo.setMediaItems(items, start, (saved.time * 1000).toLong())
        exo.repeatMode = when (saved.repeat) { "all" -> Player.REPEAT_MODE_ALL; "one" -> Player.REPEAT_MODE_ONE; else -> Player.REPEAT_MODE_OFF }
        exo.shuffleModeEnabled = saved.shuffle
        if (saved.shuffle) player.setOrder(ShuffleCycle.restore(saved.shuffleOrder, items.map { it.mediaId }, saved.current))
        exo.playWhenReady = false
        lastIndex = exo.currentMediaItemIndex
        Diagnostics.log("queue_restored", "size" to items.size, "track" to saved.current, "shuffle" to saved.shuffle, "source" to saved.queueSource)
    }

    // ---- State ----------------------------------------------------------------------------------

    private fun snapshot(): QueueState {
        val ids = (0 until exo.mediaItemCount).map { exo.getMediaItemAt(it).mediaId }
        val order = if (exo.shuffleModeEnabled) HeavyMoosePlayer.shuffledIndices(exo.currentTimeline).map { ids[it] } else emptyList()
        return prefsState.copy(
            queue = ids,
            current = exo.currentMediaItem?.mediaId,
            time = exo.currentPosition.coerceAtLeast(0) / 1000.0,
            shuffle = exo.shuffleModeEnabled,
            shuffleOrder = order,
            repeat = when (exo.repeatMode) { Player.REPEAT_MODE_ALL -> "all"; Player.REPEAT_MODE_ONE -> "one"; else -> "off" },
            queueSource = queueSource,
            release = catalog?.release ?: prefsState.release,
            continuous = continuous,
        )
    }

    private fun saveState(now: Boolean = false) {
        if (catalog == null) return
        val s = snapshot()
        prefsState = s
        if (now) store.saveNow(s) else store.save(s)
    }

    /** Re-reads likes/playlists from storage. */
    private fun reloadCollection() {
        val c = catalog ?: return
        val saved = store.load(c.tracksById.keys)
        prefsState = prefsState.copy(likes = saved.likes, playlists = saved.playlists, recent = saved.recent)
        reloadCollectionTree()
    }

    private fun reloadCollectionTree() { session?.notifyChildrenChanged(LibraryTree.HOME, Int.MAX_VALUE, null) }

    /** Test builds only (see [testSkimMs]). A gapless transition stays READY, so this runs from both the
     *  transition and the READY callback, once per song. */
    private fun applyTestSkim() {
        if (!BuildConfig.TEST_HOOKS || !skimPending || testSkimMs <= 0 || exo.playbackState != Player.STATE_READY) return
        val d = exo.duration
        if (d == C.TIME_UNSET) return
        skimPending = false
        if (d > testSkimMs + 2_000 && exo.currentPosition < d - testSkimMs) {
            Diagnostics.log("test_skim", "track" to exo.currentMediaItem?.mediaId, "toMs" to (d - testSkimMs))
            exo.seekTo(d - testSkimMs)
        }
    }

    private val periodic = object : Runnable {
        override fun run() {
            if (exo.isPlaying) saveState()
            if (System.currentTimeMillis() - repo.lastCheckedAt > CATALOG_REFRESH_MS) refreshCatalog("periodic")
            if (recovery.awaiting) retryAfterNetworkError()
            main.postDelayed(this, PERIODIC_MS)
        }
    }

    // ---- Player events --------------------------------------------------------------------------

    private val playerListener = object : Player.Listener {
        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
            val index = exo.currentMediaItemIndex
            val timeline = exo.currentTimeline
            Diagnostics.log(
                "transition", "to" to mediaItem?.mediaId, "reason" to transitionReason(reason), "index" to index,
                "size" to exo.mediaItemCount, "shuffle" to exo.shuffleModeEnabled, "playing" to exo.playWhenReady,
                "doze" to powerManager.isDeviceIdleMode, "interactive" to powerManager.isInteractive,
            )
            if (BuildConfig.TEST_HOOKS && testSkimMs > 0) { skimPending = true; main.postDelayed({ applyTestSkim() }, 500) }
            // A completed no-repeat cycle wraps around: start a fresh permutation at this song.
            if (exo.shuffleModeEnabled && !timeline.isEmpty && lastIndex != C.INDEX_UNSET &&
                (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO || reason == Player.MEDIA_ITEM_TRANSITION_REASON_SEEK) &&
                index == timeline.getFirstWindowIndex(true) && lastIndex == timeline.getLastWindowIndex(true) &&
                exo.mediaItemCount > 1
            ) {
                Diagnostics.log("shuffle_cycle_complete", "size" to exo.mediaItemCount)
                player.startCycleAt(index)
            }
            lastIndex = index
            mediaItem?.mediaId?.let { id -> prefsState = prefsState.copy(recent = (listOf(id) + prefsState.recent.filter { it != id }).take(30)) }
            maybeContinueIntoLibrary()
            saveState()
        }

        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            val kind = when (reason) {
                Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST -> "user"
                Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS -> "audio_focus_loss"
                Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY -> "audio_becoming_noisy"
                Player.PLAY_WHEN_READY_CHANGE_REASON_REMOTE -> "remote"
                Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM -> "end_of_media_item"
                Player.PLAY_WHEN_READY_CHANGE_REASON_SUPPRESSED_TOO_LONG -> "suppressed_too_long"
                else -> "reason_$reason"
            }
            Diagnostics.log(
                if (playWhenReady) "play_requested" else if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) "user_pause" else "automatic_pause",
                "reason" to kind, "track" to exo.currentMediaItem?.mediaId, "positionMs" to exo.currentPosition,
            )
            if (!playWhenReady && reason != Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) recovery.onUserPause()
            saveState()
        }

        override fun onPlaybackSuppressionReasonChanged(reason: Int) {
            val name = when (reason) {
                Player.PLAYBACK_SUPPRESSION_REASON_NONE -> "none"
                Player.PLAYBACK_SUPPRESSION_REASON_TRANSIENT_AUDIO_FOCUS_LOSS -> "transient_audio_focus_loss"
                else -> "reason_$reason"
            }
            Diagnostics.log(if (reason == Player.PLAYBACK_SUPPRESSION_REASON_NONE) "audio_focus_restored" else "playback_suppressed",
                "reason" to name, "track" to exo.currentMediaItem?.mediaId)
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            Diagnostics.log("is_playing", "value" to isPlaying, "state" to stateName(exo.playbackState), "track" to exo.currentMediaItem?.mediaId)
        }

        override fun onPlaybackStateChanged(state: Int) {
            if (state == Player.STATE_READY) applyTestSkim()
            Diagnostics.log("playback_state", "state" to stateName(state), "track" to exo.currentMediaItem?.mediaId,
                "positionMs" to exo.currentPosition, "bufferedMs" to exo.totalBufferedDuration)
            if (state == Player.STATE_READY) {
                if (recovery.awaiting) Diagnostics.log("network_recovered", "track" to exo.currentMediaItem?.mediaId, "attempts" to recovery.attempts)
                recovery.onRecovered(); consecutiveSkips = 0
            }
            if (state == Player.STATE_ENDED) saveState()
        }

        override fun onPlayerError(error: PlaybackException) {
            val http = (error.cause as? HttpDataSource.InvalidResponseCodeException)?.responseCode
            val transient = error.errorCode in NETWORK_ERRORS || (http != null && (http >= 500 || http == 408 || http == 429))
            Diagnostics.log("player_error", "code" to error.errorCodeName, "http" to http, "transient" to transient,
                "track" to exo.currentMediaItem?.mediaId, "positionMs" to exo.currentPosition, "online" to monitors.online)
            if (transient) {
                recovery.onNetworkError(exo.playWhenReady, System.currentTimeMillis())
                // Retry the same song at the same position when a network is back (or on the next tick).
                if (monitors.online) main.postDelayed({ if (recovery.awaiting) retryAfterNetworkError() }, 3_000)
            } else if (exo.hasNextMediaItem() && consecutiveSkips < 3) {
                consecutiveSkips++
                Diagnostics.log("skipped_unplayable", "track" to exo.currentMediaItem?.mediaId, "code" to error.errorCodeName, "http" to http)
                exo.seekToNextMediaItem(); exo.prepare()
            }
        }
    }

    private fun retryAfterNetworkError() {
        if (exo.playbackState != Player.STATE_IDLE || exo.playerError == null) { if (exo.playerError == null) recovery.onRecovered(); return }
        when (recovery.decide(System.currentTimeMillis())) {
            NetworkRecovery.Action.RETRY_PLAYING -> {
                Diagnostics.log("network_retry", "resume" to true, "track" to exo.currentMediaItem?.mediaId, "positionMs" to exo.currentPosition)
                exo.prepare()
            }
            NetworkRecovery.Action.RETRY_PAUSED -> {
                Diagnostics.log("network_retry", "resume" to false, "track" to exo.currentMediaItem?.mediaId, "positionMs" to exo.currentPosition)
                exo.playWhenReady = false
                exo.prepare()
            }
            NetworkRecovery.Action.NONE -> Unit
        }
    }

    /** When an album/playlist runs out, keep going through the rest of the library (web "continuous"). */
    private fun maybeContinueIntoLibrary() {
        val c = catalog ?: return
        if (!continuous || queueSource == "all" || exo.repeatMode != Player.REPEAT_MODE_OFF || exo.hasNextMediaItem()) return
        val have = (0 until exo.mediaItemCount).map { exo.getMediaItemAt(it).mediaId }
        val extended = QueueState.extendQueue(have, c.libraryIds)
        val extra = extended.drop(have.size)
        if (extra.isEmpty()) return
        val orderBefore = HeavyMoosePlayer.shuffledIndices(exo.currentTimeline)
        val start = exo.mediaItemCount
        exo.addMediaItems(extra.map { LibraryTree.playerItem(c.tracksById.getValue(it), c, art) })
        if (exo.shuffleModeEnabled) {
            player.setOrder(ShuffleCycle.mergeNew(orderBefore, orderBefore.indexOf(exo.currentMediaItemIndex).coerceAtLeast(0), (start until exo.mediaItemCount).toList()))
        }
        queueSource = "all"
        Diagnostics.log("continued_into_library", "added" to extra.size)
    }

    // ---- Session --------------------------------------------------------------------------------

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? = session

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val key = intent?.let { IntentCompat.getParcelableExtra(it, Intent.EXTRA_KEY_EVENT, KeyEvent::class.java) }
        Diagnostics.log("service_start_command", "action" to intent?.action, "key" to key?.let { KeyEvent.keyCodeToString(it.keyCode) })
        return super.onStartCommand(intent, flags, startId)
    }

    override fun onUpdateNotification(session: MediaSession, startInForegroundRequired: Boolean) {
        super.onUpdateNotification(session, startInForegroundRequired)
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        Diagnostics.log("task_removed", "playing" to exo.isPlaying)
        saveState(now = true)
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        Diagnostics.log("service_destroy", "playing" to exo.isPlaying)
        saveState(now = true)
        main.removeCallbacksAndMessages(null)
        monitors.stop()
        scope.cancel()
        session?.run { player.release(); release() }
        session = null
        Diagnostics.flush()
        super.onDestroy()
    }

    private inner class LibraryCallback : MediaLibrarySession.Callback {

        private suspend fun awaitCatalog(): Catalog? = catalog ?: withTimeoutOrNull(20_000) { firstCatalog.await() }

        override fun onConnect(session: MediaSession, controller: MediaSession.ControllerInfo): MediaSession.ConnectionResult {
            Diagnostics.log("controller_connected", "source" to controller.packageName, "trusted" to controller.isTrusted)
            val commands = MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS.buildUpon()
            if (controller.packageName == packageName) CUSTOM_COMMANDS.forEach { commands.add(SessionCommand(it, Bundle.EMPTY)) }
            return MediaSession.ConnectionResult.AcceptedResultBuilder(session).setAvailableSessionCommands(commands.build()).build()
        }

        override fun onDisconnected(session: MediaSession, controller: MediaSession.ControllerInfo) {
            Diagnostics.log("controller_disconnected", "source" to controller.packageName)
        }

        override fun onMediaButtonEvent(session: MediaSession, controllerInfo: MediaSession.ControllerInfo, intent: Intent): Boolean {
            val key = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_KEY_EVENT, KeyEvent::class.java)
            if (key?.action == KeyEvent.ACTION_DOWN) {
                Diagnostics.log("media_button", "key" to KeyEvent.keyCodeToString(key.keyCode), "source" to controllerInfo.packageName,
                    "repeat" to key.repeatCount, "deviceId" to null, "track" to exo.currentMediaItem?.mediaId, "playing" to exo.isPlaying)
            }
            return false // Media3 performs the action (play/pause/next/previous) on the session player.
        }

        override fun onCustomCommand(session: MediaSession, controller: MediaSession.ControllerInfo, customCommand: SessionCommand, args: Bundle): ListenableFuture<SessionResult> {
            val extra = Bundle()
            // PRIVATE emulator builds only (compile-time constant: not compiled into the public APK).
            if (BuildConfig.TEST_HOOKS) when (customCommand.customAction) {
                "com.heavymoose.listen.TEST_SKIM" -> {
                    testSkimMs = args.getLong("ms", 0L); skimPending = testSkimMs > 0
                    Diagnostics.log("test_skim_enabled", "ms" to testSkimMs)
                    return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS, extra))
                }
                "com.heavymoose.listen.TEST_CLEAR_STATE" -> {
                    // Forget the queue and collection, as on a fresh install.
                    exo.stop(); exo.clearMediaItems()
                    prefsState = QueueState(); queueSource = null; continuous = true
                    store.saveNow(prefsState)
                    Diagnostics.log("test_state_cleared")
                    reloadCollectionTree()
                    return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS, extra))
                }
            }
            when (customCommand.customAction) {
                CMD_REFRESH -> refreshCatalog("app")
                CMD_REFRESH_IF_STALE -> if (System.currentTimeMillis() - repo.lastCheckedAt > 60_000L) refreshCatalog("app_foreground")
                CMD_RELOAD_COLLECTION -> reloadCollection()
                CMD_STATUS -> Unit
                CMD_TOGGLE_LIKE -> {
                    val id = args.getString("trackId") ?: exo.currentMediaItem?.mediaId
                    if (id != null && catalog?.tracksById?.containsKey(id) == true) {
                        val liked = id !in prefsState.likes
                        prefsState = prefsState.copy(likes = if (liked) prefsState.likes + id else prefsState.likes - id)
                        extra.putBoolean("liked", liked)
                        saveState(); reloadCollectionTree()
                    }
                }
                CMD_EXPORT_COLLECTION -> {
                    val c = catalog ?: return Futures.immediateFuture(SessionResult(SessionError.ERROR_IO))
                    extra.putString("backup", CollectionBackup.create(snapshot(), c.tracksById.keys))
                }
                CMD_IMPORT_COLLECTION -> {
                    val c = catalog ?: return Futures.immediateFuture(SessionResult(SessionError.ERROR_IO))
                    try {
                        val (merged, summary) = CollectionBackup.merge(args.getString("backup").orEmpty(), snapshot(), c.tracksById.keys)
                        extra.putInt("addedLikes", summary.addedLikes)
                        extra.putInt("addedPlaylists", summary.addedPlaylists)
                        extra.putInt("skipped", summary.skippedUnknownTrackReferences)
                        extra.putBoolean("restoredQueue", summary.restoredQueue)
                        if (!args.getBoolean("dryRun")) {
                            prefsState = CollectionBackup.adoptImported(prefsState, merged)
                            continuous = prefsState.continuous
                            if (exo.mediaItemCount == 0 && merged.queue.isNotEmpty()) { queueSource = merged.queueSource; restoreQueue(merged, c) }
                            saveState(now = true)
                            Diagnostics.log("collection_imported", "continuous" to continuous, "likes" to summary.addedLikes, "playlists" to summary.addedPlaylists, "skipped" to summary.skippedUnknownTrackReferences)
                            reloadCollectionTree()
                        }
                    } catch (e: IllegalArgumentException) {
                        extra.putString("error", e.message)
                    }
                }
                else -> return Futures.immediateFuture(SessionResult(SessionError.ERROR_NOT_SUPPORTED))
            }
            return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS, status().apply { putAll(extra) }))
        }

        override fun onSubscribe(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, parentId: String, params: LibraryParams?): ListenableFuture<LibraryResult<Void>> {
            Diagnostics.log("browse_subscribe", "source" to browser.packageName, "parent" to parentId)
            return Futures.immediateFuture(LibraryResult.ofVoid())
        }

        override fun onGetLibraryRoot(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, params: LibraryParams?): ListenableFuture<LibraryResult<MediaItem>> {
            Diagnostics.log("browse_root", "source" to browser.packageName, "recent" to (params?.isRecent == true))
            if (params?.isRecent == true) {
                return Futures.immediateFuture(LibraryResult.ofItem(
                    MediaItem.Builder().setMediaId(LibraryTree.RECENT_ROOT).setMediaMetadata(
                        androidx.media3.common.MediaMetadata.Builder().setIsBrowsable(true).setIsPlayable(false).build()).build(),
                    LibraryParams.Builder().setRecent(true).build()))
            }
            return Futures.immediateFuture(LibraryResult.ofItem(LibraryTree.root(), LibraryParams.Builder().setExtras(LibraryTree.rootExtras()).build()))
        }

        override fun onGetChildren(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, parentId: String, page: Int, pageSize: Int, params: LibraryParams?): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> =
            scope.future {
                val c = awaitCatalog() ?: return@future LibraryResult.ofError(SessionError.ERROR_IO)
                val all = if (parentId == LibraryTree.RECENT_ROOT) {
                    listOfNotNull(exo.currentMediaItem ?: prefsState.current?.let { c.tracksById[it] }?.let { LibraryTree.playerItem(it, c, art) })
                } else LibraryTree.children(parentId, c, prefsState, art)
                    ?: return@future LibraryResult.ofError(SessionError.ERROR_BAD_VALUE)
                Diagnostics.log("browse", "source" to browser.packageName, "parent" to parentId, "count" to all.size, "page" to page)
                val from = (page.toLong() * pageSize).coerceAtMost(all.size.toLong()).toInt()
                val to = (from.toLong() + pageSize).coerceAtMost(all.size.toLong()).toInt()
                LibraryResult.ofItemList(ImmutableList.copyOf(all.subList(from, to)), params)
            }

        override fun onGetItem(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, mediaId: String): ListenableFuture<LibraryResult<MediaItem>> =
            scope.future {
                val c = awaitCatalog() ?: return@future LibraryResult.ofError(SessionError.ERROR_IO)
                LibraryTree.item(mediaId, c, prefsState, art)?.let { LibraryResult.ofItem(it, null) }
                    ?: LibraryResult.ofError(SessionError.ERROR_BAD_VALUE)
            }

        override fun onSearch(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, query: String, params: LibraryParams?): ListenableFuture<LibraryResult<Void>> =
            scope.future {
                val c = awaitCatalog()
                val count = c?.let { LibraryTree.search(query, it, art).size } ?: 0
                Diagnostics.log("search", "source" to browser.packageName, "results" to count)
                session.notifySearchResultChanged(browser, query, count, params)
                LibraryResult.ofVoid()
            }

        override fun onGetSearchResult(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, query: String, page: Int, pageSize: Int, params: LibraryParams?): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> =
            scope.future {
                val c = awaitCatalog() ?: return@future LibraryResult.ofError(SessionError.ERROR_IO)
                val all = LibraryTree.search(query, c, art)
                val from = (page * pageSize).coerceAtMost(all.size)
                LibraryResult.ofItemList(ImmutableList.copyOf(all.subList(from, (from + pageSize).coerceAtMost(all.size))), params)
            }

        override fun onAddMediaItems(mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: MutableList<MediaItem>): ListenableFuture<MutableList<MediaItem>> =
            scope.future {
                val c = awaitCatalog() ?: return@future mutableListOf()
                mediaItems.flatMap { requested ->
                    val sel = LibraryTree.select(requested.mediaId, c, prefsState)
                    if (sel == null) emptyList()
                    else if (requested.mediaId == LibraryTree.SHUFFLE_ALL) sel.trackIds.shuffled().map { LibraryTree.playerItem(c.tracksById.getValue(it), c, art) }
                    else listOf(LibraryTree.playerItem(c.tracksById.getValue(sel.trackIds[sel.startIndex]), c, art))
                }.toMutableList()
            }

        override fun onSetMediaItems(mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: MutableList<MediaItem>, startIndex: Int, startPositionMs: Long): ListenableFuture<MediaSession.MediaItemsWithStartPosition> =
            scope.future {
                val c = awaitCatalog() ?: throw IllegalStateException("catalog unavailable")
                val requested = mediaItems.getOrNull(startIndex.coerceAtLeast(0)) ?: mediaItems.first()
                val query = requested.requestMetadata.searchQuery
                val id = when {
                    requested.mediaId.isNotEmpty() -> requested.mediaId
                    query != null -> LibraryTree.search(query, c, art).firstOrNull()?.mediaId ?: LibraryTree.SHUFFLE_ALL
                    else -> LibraryTree.SHUFFLE_ALL
                }
                Diagnostics.log("play_request", "source" to controller.packageName, "id" to id, "search" to (query != null))
                val sel = if (mediaItems.size == 1 || id == LibraryTree.SHUFFLE_ALL) LibraryTree.select(id, c, prefsState) else null
                if (sel != null) {
                    // The whole selection becomes the native queue; shuffle/repeat follow the web app.
                    exo.shuffleModeEnabled = sel.shuffle
                    exo.repeatMode = if (sel.repeatAll) Player.REPEAT_MODE_ALL else Player.REPEAT_MODE_OFF
                    queueSource = sel.source
                    MediaSession.MediaItemsWithStartPosition(
                        sel.trackIds.map { LibraryTree.playerItem(c.tracksById.getValue(it), c, art) },
                        sel.startIndex,
                        if (mediaItems.size == 1 && startPositionMs != C.TIME_UNSET) startPositionMs else 0L,
                    )
                } else {
                    // A controller sent its own list: keep it, resolving each entry to a playable item.
                    val items = mediaItems.mapNotNull { m ->
                        (c.tracksById[m.mediaId] ?: LibraryTree.select(m.mediaId, c, prefsState)?.let { s -> c.tracksById[s.trackIds[s.startIndex]] })
                            ?.let { LibraryTree.playerItem(it, c, art) }
                    }
                    queueSource = "list"
                    MediaSession.MediaItemsWithStartPosition(items, startIndex.coerceIn(0, (items.size - 1).coerceAtLeast(0)), startPositionMs)
                }
            }

        override fun onPlaybackResumption(mediaSession: MediaSession, controller: MediaSession.ControllerInfo, isForPlayback: Boolean): ListenableFuture<MediaSession.MediaItemsWithStartPosition> =
            scope.future {
                Diagnostics.log("playback_resumption", "source" to controller.packageName, "forPlayback" to isForPlayback)
                val c = awaitCatalog() ?: throw IllegalStateException("catalog unavailable")
                val saved = store.load(c.tracksById.keys)
                if (saved.queue.isNotEmpty()) {
                    val items = saved.queue.map { LibraryTree.playerItem(c.tracksById.getValue(it), c, art) }
                    val start = saved.current?.let { saved.queue.indexOf(it) }?.takeIf { it >= 0 } ?: 0
                    exo.shuffleModeEnabled = saved.shuffle
                    exo.repeatMode = when (saved.repeat) { "all" -> Player.REPEAT_MODE_ALL; "one" -> Player.REPEAT_MODE_ONE; else -> Player.REPEAT_MODE_OFF }
                    queueSource = saved.queueSource
                    MediaSession.MediaItemsWithStartPosition(items, start, (saved.time * 1000).toLong())
                } else {
                    val sel = LibraryTree.select(LibraryTree.SHUFFLE_ALL, c, prefsState)!!
                    exo.shuffleModeEnabled = true; exo.repeatMode = Player.REPEAT_MODE_ALL; queueSource = "all"
                    MediaSession.MediaItemsWithStartPosition(sel.trackIds.map { LibraryTree.playerItem(c.tracksById.getValue(it), c, art) }, sel.startIndex, 0L)
                }
            }
    }

    private fun status(): Bundle = Bundle().apply {
        val c = catalog
        putInt("tracks", c?.tracks?.size ?: 0)
        putInt("albums", c?.playableAlbums?.size ?: 0)
        putString("release", c?.release)
        putLong("checkedAt", repo.lastCheckedAt)
        putString("lastError", repo.lastError)
        putInt("queue", exo.mediaItemCount)
        putString("queueSource", queueSource)
        putString("catalogUrl", repo.catalogUrl)
        putString("summary", summaryJson().toString())
        putBoolean("liked", exo.currentMediaItem?.mediaId in prefsState.likes)
    }

    private fun summaryJson() = JSONObject().apply {
        put("track", exo.currentMediaItem?.mediaId)
        put("index", exo.currentMediaItemIndex)
        put("queue", exo.mediaItemCount)
        put("queueSource", queueSource)
        put("shuffle", exo.shuffleModeEnabled)
        put("repeat", exo.repeatMode)
        put("playing", exo.isPlaying)
        put("state", stateName(exo.playbackState))
        put("release", catalog?.release)
        put("catalogTracks", catalog?.tracks?.size)
    }

    companion object {
        const val CMD_REFRESH = "com.heavymoose.listen.REFRESH_CATALOG"
        const val CMD_RELOAD_COLLECTION = "com.heavymoose.listen.RELOAD_COLLECTION"
        const val CMD_STATUS = "com.heavymoose.listen.STATUS"
        const val CMD_REFRESH_IF_STALE = "com.heavymoose.listen.REFRESH_IF_STALE"
        const val CMD_TOGGLE_LIKE = "com.heavymoose.listen.TOGGLE_LIKE"
        const val CMD_EXPORT_COLLECTION = "com.heavymoose.listen.EXPORT_COLLECTION"
        const val CMD_IMPORT_COLLECTION = "com.heavymoose.listen.IMPORT_COLLECTION"
        private val CUSTOM_COMMANDS = listOf(CMD_REFRESH, CMD_RELOAD_COLLECTION, CMD_STATUS, CMD_REFRESH_IF_STALE,
            CMD_TOGGLE_LIKE, CMD_EXPORT_COLLECTION, CMD_IMPORT_COLLECTION) + (if (BuildConfig.TEST_HOOKS) listOf("com.heavymoose.listen.TEST_CLEAR_STATE", "com.heavymoose.listen.TEST_SKIM") else emptyList())
        private const val PERIODIC_MS = 10_000L
        private const val CATALOG_REFRESH_MS = 6 * 60 * 60_000L

        private val NETWORK_ERRORS = setOf(
            PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
            PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT,
            PlaybackException.ERROR_CODE_TIMEOUT,
            PlaybackException.ERROR_CODE_IO_UNSPECIFIED,
        )

        fun stateName(state: Int) = when (state) {
            Player.STATE_IDLE -> "idle"; Player.STATE_BUFFERING -> "buffering"
            Player.STATE_READY -> "ready"; Player.STATE_ENDED -> "ended"; else -> "state_$state"
        }

        fun transitionReason(reason: Int) = when (reason) {
            Player.MEDIA_ITEM_TRANSITION_REASON_AUTO -> "auto"
            Player.MEDIA_ITEM_TRANSITION_REASON_SEEK -> "seek"
            Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT -> "repeat"
            Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED -> "playlist_changed"
            else -> "reason_$reason"
        }
    }
}
