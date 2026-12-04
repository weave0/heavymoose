package com.heavymoose.listen

import android.content.ComponentName
import android.content.Context
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Timeline
import androidx.media3.session.MediaBrowser
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionToken
import androidx.test.platform.app.InstrumentationRegistry
import com.heavymoose.listen.diag.Diagnostics
import com.heavymoose.listen.playback.LibraryTree
import com.heavymoose.listen.playback.PlaybackService
import org.json.JSONObject
import org.junit.Assert.fail
import java.io.FileInputStream
import java.util.concurrent.TimeUnit

/** Shared helpers for instrumented tests. Everything talks to the real PlaybackService via Media3. */
object Harness {
    const val TAG = "HMTest"
    /** Private-build session commands (the public APK does not contain them). */
    const val CMD_TEST_CLEAR_STATE = "com.heavymoose.listen.TEST_CLEAR_STATE"
    const val CMD_TEST_SKIM = "com.heavymoose.listen.TEST_SKIM"
    val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    val ctx: Context get() = instrumentation.targetContext

    fun <T> main(block: () -> T): T {
        var out: Result<T>? = null
        instrumentation.runOnMainSync { out = runCatching(block) }
        return out!!.getOrThrow()
    }

    /**
     * Android 15+ (targetSdk 35) denies audio focus to a background app unless the request follows a user
     * interaction (activity, notification, media button routed by the system). These tests drive the session
     * from an in-process controller with no such interaction, so on API 35+ they grant the TAKE_AUDIO_FOCUS
     * app-op that the platform would otherwise derive from that interaction. The real, un-granted path is
     * covered by [BackgroundFocusPolicyTest] and by the host e2e (which resets the app-op).
     */
    fun allowInProcessFocus() {
        if (android.os.Build.VERSION.SDK_INT >= 35) shell("appops set ${ctx.packageName} TAKE_AUDIO_FOCUS allow")
    }

    fun resetFocusAppOp() {
        if (android.os.Build.VERSION.SDK_INT >= 35) shell("appops reset ${ctx.packageName}")
    }

    fun connect(): MediaBrowser {
        allowInProcessFocus()
        val token = SessionToken(ctx, ComponentName(ctx, PlaybackService::class.java))
        val future = main { MediaBrowser.Builder(ctx, token).setApplicationLooper(Looper.getMainLooper()).buildAsync() }
        return future.get(30, TimeUnit.SECONDS)
    }

    fun waitUntil(what: String, timeoutMs: Long = 30_000, cond: () -> Boolean) {
        val end = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < end) {
            if (main(cond)) return
            Thread.sleep(250)
        }
        fail("Timed out after ${timeoutMs}ms waiting for: $what")
    }

    /** Like [waitUntil] but evaluates [cond] on the test thread (for blocking calls such as [command]). */
    fun poll(what: String, timeoutMs: Long = 30_000, cond: () -> Boolean) {
        val end = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < end) {
            if (cond()) return
            Thread.sleep(250)
        }
        fail("Timed out after ${timeoutMs}ms waiting for: $what")
    }

    fun shell(cmd: String): String {
        val pfd: ParcelFileDescriptor = instrumentation.uiAutomation.executeShellCommand(cmd)
        val out = ParcelFileDescriptor.AutoCloseInputStream(pfd).use { it.readBytes().toString(Charsets.UTF_8) }
        log("shell `$cmd` -> ${out.trim().take(300)}")
        return out
    }

    fun log(msg: String) { Log.i(TAG, msg); println("$TAG: $msg") }

    fun mark(name: String) = Diagnostics.log("test_mark", "name" to name)

    /** Diagnostics events of [event] logged after the last test_mark called [since]. */
    fun eventsSince(since: String, event: String): List<JSONObject> {
        val all = Diagnostics.snapshot().map { JSONObject(it) }
        val start = all.indexOfLast { it.optString("e") == "test_mark" && it.optString("name") == since }
        return all.drop(start + 1).filter { it.optString("e") == event }
    }

    fun command(b: MediaBrowser, action: String) =
        main { b.sendCustomCommand(SessionCommand(action, android.os.Bundle.EMPTY), android.os.Bundle.EMPTY) }.get(30, TimeUnit.SECONDS)

    /** Skips (not fails) a test that needs a private test hook when it runs against the public, hook-free APK. */
    fun requireTestHooks() = org.junit.Assume.assumeTrue("needs the private test hooks (public APK has none)", BuildConfig.TEST_HOOKS)

    fun reset(b: MediaBrowser) = main { b.pause(); b.clearMediaItems(); b.setShuffleModeEnabled(false) }

    fun startShuffleAll(b: MediaBrowser) {
        main { b.setMediaItem(MediaItem.Builder().setMediaId(LibraryTree.SHUFFLE_ALL).build()); b.prepare(); b.play() }
        waitUntil("shuffle-all playing", 60_000) { b.isPlaying }
    }

    fun play(b: MediaBrowser, mediaId: String) {
        main { b.setMediaItem(MediaItem.Builder().setMediaId(mediaId).build()); b.prepare(); b.play() }
    }

    fun shuffledOrder(t: Timeline): List<Int> {
        val out = ArrayList<Int>()
        var i = t.getFirstWindowIndex(true)
        while (i != C.INDEX_UNSET && out.size < t.windowCount) { out.add(i); i = t.getNextWindowIndex(i, androidx.media3.common.Player.REPEAT_MODE_OFF, true) }
        return out
    }

    fun screenOff() { shell("input keyevent KEYCODE_SLEEP"); Thread.sleep(1500) }
    fun screenOn() { shell("input keyevent KEYCODE_WAKEUP"); shell("wm dismiss-keyguard") }
}
