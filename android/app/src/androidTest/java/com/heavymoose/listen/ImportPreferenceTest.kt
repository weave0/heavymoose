package com.heavymoose.listen

import android.os.Bundle
import androidx.media3.session.MediaBrowser
import androidx.media3.session.SessionCommand
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.heavymoose.listen.Harness.main
import com.heavymoose.listen.playback.PlaybackService
import com.heavymoose.listen.queue.CollectionBackup
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.TimeUnit

/** Defect (d), end to end through the playback service: a fresh import keeps "continuous" off. */
@RunWith(AndroidJUnit4::class)
class ImportPreferenceTest {
    private lateinit var browser: MediaBrowser

    @Before fun setUp() { browser = Harness.connect(); Harness.reset(browser) }
    @After fun tearDown() { Harness.reset(browser); main { browser.release() } }

    private fun send(action: String, args: Bundle = Bundle.EMPTY) =
        main { browser.sendCustomCommand(SessionCommand(action, Bundle.EMPTY), args) }.get(30, TimeUnit.SECONDS)

    @Test fun freshImportKeepsContinuousOff() {
        Harness.requireTestHooks()
        val status = Harness.command(browser, PlaybackService.CMD_STATUS)
        assertEquals(0, status.resultCode)
        send(PlaybackService.CMD_TEST_CLEAR_STATE)
        val exported = JSONObject(send(PlaybackService.CMD_EXPORT_COLLECTION).extras.getString("backup")!!)
        val likeId = exported.getJSONObject("collection").let { c -> c.optJSONArray("likes")?.optString(0) }
        val backup = JSONObject().put("format", CollectionBackup.FORMAT).put("version", 1).put("collection",
            JSONObject().put("likes", org.json.JSONArray()).put("playlists", org.json.JSONArray())
                .put("queue", org.json.JSONArray()).put("recent", org.json.JSONArray())
                .put("continuous", false).put("volume", 0.6))
        val r = send(PlaybackService.CMD_IMPORT_COLLECTION, Bundle().apply { putString("backup", backup.toString()); putBoolean("dryRun", false) })
        assertEquals(null, r.extras.getString("error"))
        val after = JSONObject(send(PlaybackService.CMD_EXPORT_COLLECTION).extras.getString("backup")!!).getJSONObject("collection")
        Harness.log("after fresh import: continuous=${after.opt("continuous")} volume=${after.opt("volume")} (likes before clear: $likeId)")
        assertFalse("continuous-play preference from the backup survives", after.getBoolean("continuous"))
    }
}
