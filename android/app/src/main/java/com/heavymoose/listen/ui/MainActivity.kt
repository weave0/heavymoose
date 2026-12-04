package com.heavymoose.listen.ui

import android.app.Activity
import android.app.AlertDialog
import android.content.ComponentName
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.text.format.DateFormat
import android.util.TypedValue
import android.view.Gravity
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.ImageView
import android.graphics.drawable.GradientDrawable
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.TextView
import android.widget.Toast
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.core.content.ContextCompat
import androidx.media3.session.MediaBrowser
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import com.heavymoose.listen.BuildConfig
import com.heavymoose.listen.diag.Diagnostics
import com.heavymoose.listen.playback.LibraryTree
import com.heavymoose.listen.playback.PlaybackService
import org.json.JSONObject
import java.time.LocalDate

/**
 * Phone screen for the native Listening Room. It is only a remote control: it connects to the
 * playback service through a MediaBrowser, exactly like Android Auto or a Bluetooth controller does.
 * Closing it never affects playback.
 */
@UnstableApi
class MainActivity : Activity() {

    private var browserFuture: ListenableFuture<MediaBrowser>? = null
    private val browser: MediaBrowser? get() = browserFuture?.takeIf { it.isDone && !it.isCancelled }?.let { runCatching { it.get() }.getOrNull() }

    private lateinit var status: TextView
    private lateinit var nowTitle: TextView
    private lateinit var nowSub: TextView
    private lateinit var playButton: Button
    private lateinit var likeButton: Button
    private lateinit var shuffleButton: Button
    private lateinit var nowArt: ImageView
    private lateinit var albumList: ListView
    private var albums: List<MediaItem> = emptyList()
    private val updater by lazy { com.heavymoose.listen.update.Updater(this) }
    private lateinit var updateBar: LinearLayout
    private lateinit var updateText: TextView
    private lateinit var updateButton: Button
    private var pendingUpdate: com.heavymoose.listen.update.UpdateManifest? = null
    @Volatile private var updateBusy = false
    private var autoStartUpdate = false
    private var liked = false

    private val listener = object : Player.Listener {
        override fun onEvents(player: Player, events: Player.Events) = render()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        title = "Heavy Moose"
        setContentView(buildUi())
    }

    /** Library changes pushed by the service (e.g. a catalog refresh adding an album). */
    private val browserListener = object : MediaBrowser.Listener {
        override fun onChildrenChanged(browser: MediaBrowser, parentId: String, itemCount: Int, params: MediaLibraryService.LibraryParams?) {
            if (parentId == LibraryTree.ALBUMS) { loadAlbums(); render() }
        }
    }

    override fun onStart() {
        super.onStart()
        started = true
        val token = SessionToken(this, ComponentName(this, PlaybackService::class.java))
        val future = MediaBrowser.Builder(this, token).setListener(browserListener).buildAsync()
        browserFuture = future
        future.addListener({
            val b = browser ?: return@addListener
            b.addListener(listener)
            b.subscribe(LibraryTree.ALBUMS, null)
            command(PlaybackService.CMD_REFRESH_IF_STALE)
            loadAlbums()
            render()
            if (BuildConfig.TEST_HOOKS && (intent?.getLongExtra(EXTRA_TEST_SKIM_MS, 0L) ?: 0L) > 0L) {
                command(PlaybackService.CMD_TEST_SKIM, Bundle().apply { putLong("ms", intent!!.getLongExtra(EXTRA_TEST_SKIM_MS, 0L)) })
                intent?.removeExtra(EXTRA_TEST_SKIM_MS)
            }
            if (intent?.getBooleanExtra(com.heavymoose.listen.update.UpdateNotifier.EXTRA_OPEN_UPDATE, false) == true) {
                intent?.removeExtra(com.heavymoose.listen.update.UpdateNotifier.EXTRA_OPEN_UPDATE)
                Diagnostics.log("update_notification_opened")
                autoStartUpdate = true
            }
            if (BuildConfig.TEST_HOOKS && intent?.getBooleanExtra(EXTRA_TEST_RUN_UPDATE_WORKER, false) == true) {
                intent?.removeExtra(EXTRA_TEST_RUN_UPDATE_WORKER)
                com.heavymoose.listen.update.UpdateNotifier.runPeriodicNowForTest(this)
            }
            intent?.getStringExtra(EXTRA_TEST_UPDATE_MANIFEST)?.let { url ->
                if (BuildConfig.TEST_HOOKS) { if (url == "clear") updater.clearOverride() else updater.manifestUrl = url }
                intent?.removeExtra(EXTRA_TEST_UPDATE_MANIFEST)
                checkForUpdate(force = true)
            } ?: checkForUpdate(force = autoStartUpdate)
            if (BuildConfig.TEST_HOOKS && intent?.getStringExtra(EXTRA_AUTOPLAY) == "shuffle") {
                intent?.removeExtra(EXTRA_AUTOPLAY)
                shuffleAll()
            }
        }, MoreExecutors.directExecutor())
    }

    private var started = false

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent); setIntent(intent)
        // Notification tapped while this screen is already in front (onStart will not run again).
        if (started && intent.getBooleanExtra(com.heavymoose.listen.update.UpdateNotifier.EXTRA_OPEN_UPDATE, false)) {
            intent.removeExtra(com.heavymoose.listen.update.UpdateNotifier.EXTRA_OPEN_UPDATE)
            Diagnostics.log("update_notification_opened")
            autoStartUpdate = true; checkForUpdate(force = true)
        }
    }

    override fun onStop() {
        started = false
        browserFuture?.let { MediaBrowser.releaseFuture(it) }
        browserFuture = null
        super.onStop()
    }

    // ---- UI ---------------------------------------------------------------------------------------

    private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

    // After Dark palette (res/values/colors.xml; same values as the Listening Room web app).
    private val night = 0xFF09060F.toInt()
    private val surface = 0xFF181025.toInt()
    private val edge = 0xFF30154B.toInt()
    private val pink = 0xFFFF55CD.toInt()
    private val cyan = 0xFF52F5EC.toInt()
    private val violet = 0xFFA66CFF.toInt()
    private val ink = 0xFFF8F2FF.toInt()
    private val muted = 0xFFB7A6C8.toInt()

    private fun text(size: Float, color: Int = ink, bold: Boolean = false) = TextView(this).apply {
        setTextColor(color); textSize = size; if (bold) typeface = Typeface.DEFAULT_BOLD
    }

    private fun pill(fill: Int, stroke: Int, radiusDp: Int = 22) = GradientDrawable().apply {
        setColor(fill); cornerRadius = dp(radiusDp).toFloat(); setStroke(dp(1), stroke)
    }

    private fun button(label: String, primary: Boolean = false, onClick: (View) -> Unit) = Button(this).apply {
        text = label; isAllCaps = false; setOnClickListener { onClick(it) }
        setTextColor(if (primary) night else ink); textSize = if (label.length <= 2) 20f else 15f
        background = if (primary) pill(pink, pink) else pill(surface, edge)
        stateListAnimator = null
    }

    private fun buildUi(): View {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(night)
            setPadding(dp(16), dp(12), dp(16), dp(8))
        }
        val header = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        header.addView(ImageView(this).apply { setImageResource(com.heavymoose.listen.R.drawable.hm_emblem); contentDescription = "Heavy Moose" },
            LinearLayout.LayoutParams(dp(48), dp(48)))
        val titles = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(10), 0, 0, 0) }
        titles.addView(text(22f, bold = true).apply { text = "HEAVY MOOSE"; letterSpacing = 0.12f })
        titles.addView(text(11f, cyan, bold = true).apply { text = "AFTER DARK · THE LISTENING ROOM"; letterSpacing = 0.18f })
        header.addView(titles, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        // Overflow menu (no action bar: the After Dark header replaces it).
        header.addView(button("⋮") { v -> showMenu(v) }.apply { contentDescription = "More options"; background = null; setTextColor(muted) },
            LinearLayout.LayoutParams(dp(44), dp(44)))
        root.addView(header)
        // targetSdk 35 draws edge to edge on Android 15: keep the header and the bottom button clear of
        // the status and navigation bars on every Android version.
        root.setOnApplyWindowInsetsListener { v, insets ->
            @Suppress("DEPRECATION")
            v.setPadding(dp(16), dp(12) + insets.systemWindowInsetTop, dp(16), dp(8) + insets.systemWindowInsetBottom)
            insets
        }
        status = text(12f, muted).apply { setPadding(0, dp(8), 0, dp(10)) }
        root.addView(status)

        // In-app update banner (hidden until a newer same-signer build is published).
        updateBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; visibility = View.GONE
            background = pill(surface, cyan, 18); setPadding(dp(14), dp(8), dp(8), dp(8))
        }
        updateText = text(13f, ink)
        updateBar.addView(updateText, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        updateButton = button("Update", primary = true) { startUpdate() }.apply { contentDescription = "Update Heavy Moose app" }
        updateBar.addView(updateButton, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(44)))
        root.addView(updateBar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(10) })

        val card = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            background = pill(surface, edge, 18); setPadding(dp(12), dp(12), dp(12), dp(12))
        }
        nowArt = ImageView(this).apply { scaleType = ImageView.ScaleType.CENTER_CROP; setImageResource(com.heavymoose.listen.R.drawable.hm_emblem); contentDescription = "Artwork" }
        card.addView(nowArt, LinearLayout.LayoutParams(dp(84), dp(84)))
        val nowText = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(12), 0, 0, 0) }
        nowText.addView(text(10f, pink, bold = true).apply { text = "NOW PLAYING"; letterSpacing = 0.2f })
        nowTitle = text(19f, bold = true).apply { text = "Nothing playing" }
        nowSub = text(13f, muted)
        nowText.addView(nowTitle); nowText.addView(nowSub)
        card.addView(nowText, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        root.addView(card)

        val controls = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER; setPadding(0, dp(12), 0, dp(8)) }
        fun w() = LinearLayout.LayoutParams(0, dp(52), 1f).apply { setMargins(dp(4), 0, dp(4), 0) }
        controls.addView(button("⏮") { browser?.seekToPrevious() }.apply { contentDescription = "Previous" }, w())
        playButton = button("▶", primary = true) { browser?.let { onPlayPausePressed(it) } }
        controls.addView(playButton, w())
        controls.addView(button("⏭") { browser?.seekToNext() }.apply { contentDescription = "Next" }, w())
        likeButton = button("♡") { toggleLike() }.apply { contentDescription = "Like" }
        controls.addView(likeButton, w())
        root.addView(controls)

        shuffleButton = button("Shuffle everything", primary = true) { shuffleAll() }
        root.addView(shuffleButton, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(50)))
        root.addView(text(11f, violet, bold = true).apply { text = "RELEASES"; letterSpacing = 0.2f; setPadding(dp(2), dp(16), 0, dp(6)) })
        albumList = ListView(this).apply {
            divider = android.graphics.drawable.ColorDrawable(edge); dividerHeight = dp(1)
            setOnItemClickListener { _, _, position, _ -> albums.getOrNull(position)?.let { openAlbum(it) } }
        }
        root.addView(albumList, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        root.addView(button("Share playback diagnostics") { shareDiagnostics() }.apply { textSize = 13f; setTextColor(muted) },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(44)).apply { topMargin = dp(8) })
        return root
    }

    /** Loads the current song's artwork (served by ArtworkProvider; brand art when there is none) off the UI thread. */
    private var shownArt: Uri? = null
    private fun showArtwork(uri: Uri?) {
        if (uri == shownArt) return
        shownArt = uri
        if (uri == null) { nowArt.setImageResource(com.heavymoose.listen.R.drawable.hm_emblem); return }
        Thread {
            val bmp = runCatching { contentResolver.openInputStream(uri)?.use { android.graphics.BitmapFactory.decodeStream(it) } }.getOrNull()
            runOnUiThread { if (shownArt == uri && bmp != null) nowArt.setImageBitmap(bmp) }
        }.start()
    }

    private fun render() {
        val b = browser ?: return
        val m = b.mediaMetadata
        nowTitle.text = m.title ?: if (b.mediaItemCount == 0) "Nothing playing" else "…"
        nowSub.text = listOfNotNull(m.artist, m.albumTitle).joinToString(" · ")
        showArtwork(m.artworkUri)
        val pause = showsPause(b)
        playButton.text = if (pause) "Ⅱ" else "▶"
        playButton.contentDescription = if (pause) "Pause" else "Play"
        command(PlaybackService.CMD_STATUS) { r ->
            val e = r.extras
            val checked = e.getLong("checkedAt")
            liked = e.getBoolean("liked")
            likeButton.text = if (liked) "♥" else "♡"
            shuffleButton.text = "Shuffle everything (${e.getInt("tracks")} songs)"
            status.text = buildString {
                append("${e.getInt("tracks")} songs · ${e.getInt("albums")} albums")
                if (checked > 0) append(" · catalog checked ").append(DateFormat.getTimeFormat(this@MainActivity).format(checked))
                e.getString("lastError")?.let { append(" · offline: using saved catalog") }
                if (b.shuffleModeEnabled) append(" · shuffle")
                if (b.repeatMode == Player.REPEAT_MODE_ALL) append(" · repeat all")
            }
        }
    }

    /**
     * The button shows Pause whenever the player intends to play (playWhenReady), including while it
     * is buffering, held back by a call or waiting for the network, and the press does exactly what
     * the label says. Deciding the action from isPlaying instead turned a visible Pause into Play
     * during those interruptions, so playback resumed by itself afterwards.
     */
    private fun showsPause(p: Player) = p.playWhenReady && p.playbackState != Player.STATE_ENDED

    private fun onPlayPausePressed(p: Player) {
        when {
            showsPause(p) -> p.pause()
            p.mediaItemCount == 0 -> shuffleAll()
            else -> {
                if (p.playbackState == Player.STATE_ENDED) p.seekToDefaultPosition()
                if (p.playbackState == Player.STATE_IDLE || p.playbackState == Player.STATE_ENDED) p.prepare()
                p.play()
            }
        }
    }

    private fun loadAlbums() {
        val b = browser ?: return
        val f = b.getChildren(LibraryTree.ALBUMS, 0, 1000, null)
        f.addListener({
            val result = runCatching { f.get() }.getOrNull() ?: return@addListener
            albums = result.value ?: emptyList()
            albumList.adapter = object : ArrayAdapter<MediaItem>(this, android.R.layout.simple_list_item_2, android.R.id.text1, albums) {
                override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
                    val v = super.getView(position, convertView, parent)
                    val item = getItem(position)!!
                    val exclusive = item.mediaMetadata.extras?.getBoolean(LibraryTree.EXTRA_APP_EXCLUSIVE) == true
                    v.findViewById<TextView>(android.R.id.text1).apply { text = item.mediaMetadata.title; setTextColor(ink); typeface = Typeface.DEFAULT_BOLD }
                    v.findViewById<TextView>(android.R.id.text2).apply {
                        text = if (exclusive) "APP EXCLUSIVE · ${item.mediaMetadata.subtitle}" else item.mediaMetadata.subtitle
                        setTextColor(if (exclusive) pink else muted)
                    }
                    return v
                }
            }
        }, MoreExecutors.directExecutor())
    }

    private fun openAlbum(album: MediaItem) {
        val b = browser ?: return
        val f = b.getChildren(album.mediaId, 0, 500, null)
        f.addListener({
            val tracks = runCatching { f.get().value }.getOrNull() ?: return@addListener
            AlertDialog.Builder(this)
                .setTitle(album.mediaMetadata.title)
                .setItems(tracks.map { "${it.mediaMetadata.trackNumber ?: ""}. ${it.mediaMetadata.title}" }.toTypedArray()) { _, i -> play(tracks[i].mediaId) }
                .setPositiveButton("Play album") { _, _ -> tracks.firstOrNull()?.let { play(it.mediaId) } }
                .setNegativeButton("Close", null)
                .show()
        }, MoreExecutors.directExecutor())
    }

    private fun play(mediaId: String) {
        askNotificationsOnce()
        val b = browser ?: return
        b.setMediaItem(MediaItem.Builder().setMediaId(mediaId).build())
        b.prepare(); b.play()
    }

    /** Android 13+: ask for notifications once, right after the listener first starts music (lock-screen
     *  controls and update notices use them). Never blocks or interrupts playback. */
    private fun askNotificationsOnce() {
        if (android.os.Build.VERSION.SDK_INT < 33) return
        if (checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED) return
        val prefs = getSharedPreferences("ui", MODE_PRIVATE)
        if (prefs.getBoolean("askedNotifications", false)) return
        prefs.edit().putBoolean("askedNotifications", true).apply()
        Diagnostics.log("notification_permission_requested")
        requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), REQ_NOTIFICATIONS)
    }

    private fun shuffleAll() { play(LibraryTree.SHUFFLE_ALL); toast("Nonstop shuffle: every song once before any repeats.") }

    private fun toggleLike() = command(PlaybackService.CMD_TOGGLE_LIKE, what = "Like") { r ->
        if (r.extras.containsKey("liked")) toast(if (r.extras.getBoolean("liked")) "Added to Liked songs" else "Removed from Liked songs")
        render()
    }

    /**
     * Runs [op] once this screen's MediaBrowser is connected. A file picker's result arrives right
     * after onStart, before the reconnection completes, so the operation waits for the connection
     * instead of being dropped; if the service cannot be reached, [what] is reported as failed.
     */
    private fun withBrowser(what: String?, op: (MediaBrowser) -> Unit) {
        browser?.takeIf { it.isConnected }?.let { return op(it) }
        val future = browserFuture
        if (future == null) { what?.let { failed(it, "the playback service is not connected") }; return }
        Diagnostics.log("ui_operation_queued", "op" to what)
        future.addListener({
            val b = runCatching { future.get() }.getOrNull()
            if (b != null && b.isConnected) op(b) else what?.let { failed(it, "the playback service could not be reached") }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun failed(what: String, why: String) {
        Diagnostics.log("ui_operation_failed", "op" to what, "why" to why)
        toast("$what failed: $why.")
    }

    /** Sends a custom command; with [what] set, a missing connection or an error result is reported. */
    private fun command(action: String, args: Bundle = Bundle.EMPTY, what: String? = null, done: ((SessionResult) -> Unit)? = null) =
        withBrowser(what) { b ->
            val f = b.sendCustomCommand(SessionCommand(action, Bundle.EMPTY), args)
            f.addListener({
                val r = runCatching { f.get() }.getOrNull()
                if (r != null && r.resultCode == SessionResult.RESULT_SUCCESS) done?.invoke(r)
                else what?.let { failed(it, "the playback service returned an error (${r?.resultCode ?: "no result"})") }
            }, ContextCompat.getMainExecutor(this))
        }

    /** The last message shown to the listener (read by instrumented tests). */
    @Volatile var lastMessage: String? = null; private set

    private fun toast(s: String) { lastMessage = s; Toast.makeText(this, s, Toast.LENGTH_LONG).show() }

    // ---- Menu: catalog, collection backup, diagnostics -----------------------------------------------

    // ---- In-app updates -------------------------------------------------------------------------

    private fun checkForUpdate(force: Boolean) {
        if (updateBusy) return
        Thread {
            val r = updater.check(force)
            runOnUiThread {
                when (r) {
                    is com.heavymoose.listen.update.UpdateCheck.Available -> {
                        pendingUpdate = r.manifest
                        updateText.text = "Update available: ${r.manifest.versionName}" + (if (r.manifest.notes.isNotEmpty()) "\n" + r.manifest.notes else "")
                        updateButton.isEnabled = true; updateButton.text = "Update"
                        updateBar.visibility = View.VISIBLE
                        if (autoStartUpdate) { autoStartUpdate = false; startUpdate() }
                    }
                    is com.heavymoose.listen.update.UpdateCheck.UpToDate -> { updateBar.visibility = View.GONE; if (force) toast("You have the latest version (${BuildConfig.VERSION_NAME}).") }
                    is com.heavymoose.listen.update.UpdateCheck.Rejected -> if (force) toast("Update ignored: ${r.reason}")
                    is com.heavymoose.listen.update.UpdateCheck.Failed -> if (force) toast("Couldn't check for updates: ${r.reason}")
                    com.heavymoose.listen.update.UpdateCheck.NotDue -> Unit
                }
            }
        }.start()
    }

    private fun startUpdate() {
        val m = pendingUpdate ?: return
        if (updateBusy) return
        if (!updater.canInstall()) {
            AlertDialog.Builder(this).setTitle("Allow updates from this app")
                .setMessage("Android asks you to allow \"Heavy Moose\" to install updates. Turn on \"Allow from this source\", come back, and tap Update again. Every update is checked against this app's signing certificate first, and Android still asks you to confirm it.")
                .setPositiveButton("Open settings") { _, _ -> runCatching { startActivity(updater.unknownSourcesSettings()) } }
                .setNegativeButton("Not now", null).show()
            return
        }
        updateBusy = true; updateButton.isEnabled = false
        updateText.text = "Downloading ${m.versionName}…"
        Thread {
            try {
                var last = -1L
                val apk = updater.downloadAndVerify(m) { done, total ->
                    val pct = done * 100 / total
                    if (pct != last) { last = pct; runOnUiThread { updateText.text = "Downloading ${m.versionName}… $pct%" } }
                }
                runOnUiThread { updateText.text = "Verified ${m.versionName} (SHA-256 and signing certificate). Confirm the update when Android asks (music pauses for a moment while Android installs it)." }
                updater.install(apk)
            } catch (e: Exception) {
                runOnUiThread { updateText.text = "Update not installed: ${e.message ?: e.javaClass.simpleName}"; updateButton.isEnabled = true; updateButton.text = "Retry" }
            } finally { updateBusy = false }
        }.start()
    }

    private fun showMenu(anchor: View) {
        val popup = android.widget.PopupMenu(this, anchor)
        onCreateOptionsMenu(popup.menu); onPrepareOptionsMenu(popup.menu)
        popup.setOnMenuItemClickListener { onOptionsItemSelected(it) }
        popup.show()
    }

    override fun onCreateOptionsMenu(menu: Menu): Boolean {
        menu.add(0, 1, 0, "Refresh catalog now")
        menu.add(0, 2, 0, "Export collection backup")
        menu.add(0, 3, 0, "Import collection backup")
        menu.add(0, 4, 0, "Playback diagnostics").isCheckable = true
        menu.add(0, 8, 0, "Share diagnostics…")
        menu.add(0, 5, 0, "Save diagnostics to a file")
        menu.add(0, 6, 0, "Clear diagnostics")
        menu.add(0, 7, 0, "Android Auto setup")
        menu.add(0, 9, 0, "Check for updates")
        menu.add(0, 10, 0, "Update notifications").isCheckable = true
        return true
    }

    override fun onPrepareOptionsMenu(menu: Menu): Boolean {
        menu.findItem(4)?.isChecked = Diagnostics.enabled
        menu.findItem(10)?.isChecked = com.heavymoose.listen.update.UpdateNotifier.enabled(this)
        return true
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        when (item.itemId) {
            1 -> { command(PlaybackService.CMD_REFRESH, what = "Catalog refresh"); toast("Checking listen.heavymoose.com for new music…") }
            2 -> startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/json").putExtra(Intent.EXTRA_TITLE, "heavy-moose-collection-${LocalDate.now()}.json"), REQ_EXPORT_COLLECTION)
            3 -> startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*"), REQ_IMPORT_COLLECTION)
            4 -> { Diagnostics.setEnabled(this, !Diagnostics.enabled); toast(if (Diagnostics.enabled) "Diagnostics on (stored only on this phone)" else "Diagnostics off") }
            5 -> startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("text/plain").putExtra(Intent.EXTRA_TITLE, "heavy-moose-diagnostics-${LocalDate.now()}.txt"), REQ_EXPORT_DIAGNOSTICS)
            6 -> { Diagnostics.clear(); toast("Diagnostics cleared") }
            8 -> shareDiagnostics()
            9 -> { toast("Checking for updates…"); checkForUpdate(force = true) }
            10 -> { val on = !com.heavymoose.listen.update.UpdateNotifier.enabled(this); com.heavymoose.listen.update.UpdateNotifier.setEnabled(this, on)
                    toast(if (on) "Update notifications on (checked about once a day, nothing about you is sent)" else "Update notifications off. ⋮ → Check for updates still works.") }
            7 -> AlertDialog.Builder(this).setTitle("Android Auto (test build)").setMessage(AUTO_HELP).setPositiveButton("OK", null).show()
        }
        return true
    }

    @Deprecated("Platform Activity result API; this screen has no AndroidX activity dependency.")
    public override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        val uri = data?.data
        if (resultCode != RESULT_OK || uri == null) return
        when (requestCode) {
            REQ_EXPORT_COLLECTION -> command(PlaybackService.CMD_EXPORT_COLLECTION, what = "Collection export") { r ->
                val backup = r.extras.getString("backup") ?: return@command failed("Collection export", "no collection was returned")
                if (write("Collection export", uri, backup)) toast("Collection exported (song IDs and preferences only, no music).")
            }
            REQ_IMPORT_COLLECTION -> importCollection(uri)
            REQ_EXPORT_DIAGNOSTICS -> exportDiagnostics(uri)
        }
    }

    /**
     * Diagnostics live in this process, so they are exported even if the playback service cannot
     * be reached; its summary is added when it answers (waiting for the reconnection if needed).
     */
    private fun exportDiagnostics(uri: Uri) {
        var finished = false
        fun finish(summary: String?) {
            if (finished) return
            finished = true
            Diagnostics.flush()
            val head = JSONObject(summary ?: "{}").apply { if (summary == null) put("serviceSummary", "unavailable") }
            if (write("Diagnostics export", uri, Diagnostics.exportReport(head))) {
                toast(if (summary == null) "Diagnostics exported (playback service summary unavailable)" else "Diagnostics exported")
            }
        }
        withBrowser(null) { b ->
            val f = b.sendCustomCommand(SessionCommand(PlaybackService.CMD_STATUS, Bundle.EMPTY), Bundle.EMPTY)
            f.addListener({
                finish(runCatching { f.get() }.getOrNull()?.takeIf { it.resultCode == SessionResult.RESULT_SUCCESS }?.extras?.getString("summary"))
            }, ContextCompat.getMainExecutor(this))
        }
        android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ finish(null) }, 15_000)
    }

    /**
     * Writes the local diagnostics report to app-private cache and opens Android's share sheet, so the
     * listener decides where it goes (email, Drive, Messages…). Nothing is sent by the app itself.
     */
    fun shareDiagnosticsForTest() = shareDiagnostics()

    private fun shareDiagnostics() {
        var finished = false
        fun finish(summary: String?) {
            if (finished) return
            finished = true
            Diagnostics.flush()
            val head = JSONObject(summary ?: "{}").apply { if (summary == null) put("serviceSummary", "unavailable") }
            try {
                val dir = java.io.File(cacheDir, "shared").apply { mkdirs() }
                dir.listFiles()?.forEach { it.delete() }
                val f = java.io.File(dir, "heavy-moose-diagnostics-${LocalDate.now()}.txt")
                f.writeText(Diagnostics.exportReport(head))
                val uri = androidx.core.content.FileProvider.getUriForFile(this, "$packageName.diagnostics", f)
                Diagnostics.log("diagnostics_shared", "bytes" to f.length())
                val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_STREAM, uri)
                    .putExtra(Intent.EXTRA_SUBJECT, "Heavy Moose playback diagnostics ${LocalDate.now()}")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                lastMessage = "Diagnostics ready to share"
                startActivity(Intent.createChooser(send, "Share playback diagnostics"))
            } catch (e: Exception) { failed("Diagnostics share", "the report could not be prepared (${e.javaClass.simpleName})") }
        }
        withBrowser(null) { b ->
            val f = b.sendCustomCommand(SessionCommand(PlaybackService.CMD_STATUS, Bundle.EMPTY), Bundle.EMPTY)
            f.addListener({
                finish(runCatching { f.get() }.getOrNull()?.takeIf { it.resultCode == SessionResult.RESULT_SUCCESS }?.extras?.getString("summary"))
            }, ContextCompat.getMainExecutor(this))
        }
        android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ finish(null) }, 10_000)
    }

    private fun write(what: String, uri: Uri, body: String): Boolean = try {
        val out = contentResolver.openOutputStream(uri, "wt") ?: throw java.io.IOException("no output stream")
        out.use { it.write(body.toByteArray()) }
        true
    } catch (e: Exception) {
        failed(what, "the file could not be written (${e.javaClass.simpleName})")
        false
    }

    private fun importCollection(uri: Uri) {
        val raw = try {
            contentResolver.openInputStream(uri)?.use { s -> s.readBytes().takeIf { it.size <= 512 * 1024 } }?.toString(Charsets.UTF_8)
        } catch (_: Exception) { null } ?: return toast("Backup is too large or unreadable (512 KB maximum here).")
        val args = Bundle().apply { putString("backup", raw); putBoolean("dryRun", true) }
        command(PlaybackService.CMD_IMPORT_COLLECTION, args, what = "Collection import") { r ->
            r.extras.getString("error")?.let { return@command toast(it) }
            AlertDialog.Builder(this).setTitle("Import this collection?")
                .setMessage("${r.extras.getInt("addedLikes")} new likes, ${r.extras.getInt("addedPlaylists")} new playlists. Existing saved songs and playlists will be kept.")
                .setPositiveButton("Import") { _, _ ->
                    command(PlaybackService.CMD_IMPORT_COLLECTION, Bundle(args).apply { putBoolean("dryRun", false) }, what = "Collection import") { done ->
                        val skipped = done.extras.getInt("skipped")
                        toast("Collection restored." + if (skipped > 0) " Unavailable songs skipped: $skipped." else "")
                    }
                }
                .setNegativeButton("Cancel", null).show()
        }
    }

    companion object {
        const val EXTRA_AUTOPLAY = "com.heavymoose.listen.AUTOPLAY"
        const val EXTRA_TEST_SKIM_MS = "com.heavymoose.listen.TEST_SKIM_MS"
        /** Test builds: loopback update-manifest URL (or "clear"); forces an update check. */
        const val EXTRA_TEST_UPDATE_MANIFEST = "com.heavymoose.listen.TEST_UPDATE_MANIFEST"
        const val REQ_NOTIFICATIONS = 9101
        /** Test builds: run the periodic update WorkManager job now (next-schedule-time override). */
        const val EXTRA_TEST_RUN_UPDATE_WORKER = "com.heavymoose.listen.TEST_RUN_UPDATE_WORKER"
        const val REQ_EXPORT_COLLECTION = 11
        const val REQ_IMPORT_COLLECTION = 12
        const val REQ_EXPORT_DIAGNOSTICS = 13
        private val AUTO_HELP = """
            This private test build is not from Google Play, so Android Auto hides it until you allow it once:

            1. On the phone open Android Auto settings (Settings → Connected devices → Android Auto, or the Android Auto app).
            2. Scroll down and tap "Version" about 10 times until developer settings are enabled.
            3. ⋮ menu → Developer settings → turn on "Unknown sources".
            4. Back in Android Auto settings → Customise launcher: make sure Heavy Moose is ticked.
            5. Connect to the car (or the Desktop Head Unit). Heavy Moose appears among the media apps; browse Home, Albums and Songs on the car screen.

            Only do this in a parked car.
        """.trimIndent()
    }
}
