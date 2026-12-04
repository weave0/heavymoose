package com.heavymoose.listen

import androidx.media3.common.Player
import androidx.media3.session.MediaBrowser
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.heavymoose.listen.Harness.log
import com.heavymoose.listen.Harness.main
import com.heavymoose.listen.playback.LibraryTree
import com.heavymoose.listen.playback.PlaybackService
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Genuine mid-song recovery after buffer exhaustion. The recording streams through a local server
 * throttled to half its bitrate, so the buffer really runs dry mid-song; then the server drops every
 * connection and refuses new ones for 45 s (a dead zone), then comes back at full speed.
 * Expected: same recording, playback continues from where it stalled (not from 0, not skipped).
 */
@RunWith(AndroidJUnit4::class)
class BufferExhaustionTest {
    private lateinit var browser: MediaBrowser
    private val server = FixtureServer()

    @Before fun setUp() { server.start(); browser = Harness.connect(); Harness.reset(browser) }
    @After fun tearDown() {
        server.shutdown()
        FixtureServer.useCatalog(null)
        Harness.command(browser, PlaybackService.CMD_REFRESH)
        Harness.reset(browser); main { browser.release() }
    }

    @Test fun stallThenDeadZoneThenRecoveryKeepsSongAndPosition() {
        Harness.requireTestHooks()
        val live = FixtureServer.liveCatalog()
        server.catalogBody = server.proxied(live).toString()
        FixtureServer.useCatalog(server.catalogUrl)
        Harness.mark("proxy")
        Harness.command(browser, PlaybackService.CMD_REFRESH)
        Harness.waitUntil("proxied catalog applied", 30_000) { Harness.eventsSince("proxy", "catalog_applied").isNotEmpty() }
        Thread.sleep(2_000)

        // A ~192 kb/s recording (24 KB/s) delivered at 12 KB/s: the buffer must run out mid-song.
        server.throttleBytesPerSecond = 12_000
        val track = live.getJSONArray("tracks").getJSONObject(0)
        Harness.mark("exhaust")
        Harness.play(browser, LibraryTree.albumTrackId(track.getString("albumId"), track.getString("id")))
        Harness.waitUntil("started over the slow link", 60_000) { browser.isPlaying }
        Harness.waitUntil("buffer exhausted mid-song", 90_000) {
            browser.playWhenReady && browser.playbackState == Player.STATE_BUFFERING && browser.currentPosition > 4_000
        }
        val song = main { browser.currentMediaItem!!.mediaId }
        val stalledAt = main { browser.currentPosition }
        log("stalled mid-song at ${stalledAt}ms on $song")

        server.cut()
        Thread.sleep(45_000)
        val during = main { browser.currentMediaItem?.mediaId }
        assertEquals("nothing skipped during the dead zone", song, during)

        server.throttleBytesPerSecond = 0
        server.restore()
        Harness.waitUntil("playing again after the dead zone", 90_000) { browser.isPlaying }
        Harness.waitUntil("continues past the stall point", 30_000) { browser.currentPosition > stalledAt + 3_000 }
        val events = Evidence()
        log("recovered: song=${main { browser.currentMediaItem?.mediaId }} pos=${main { browser.currentPosition }} errors=${events.errors} retries=${events.retries} bufferingMidSong=${events.midSongBuffering}")
        assertEquals("same recording after recovery", song, main { browser.currentMediaItem!!.mediaId })
        assertTrue("resumed near the stall, not from the start", main { browser.currentPosition } >= stalledAt - 1_000)
        assertTrue(Harness.eventsSince("exhaust", "skipped_unplayable").isEmpty())
        assertEquals(0, Harness.eventsSince("exhaust", "transition").count { it.optString("reason") == "auto" })
        assertTrue("buffering mid-song was recorded", events.midSongBuffering > 0)
    }

    private class Evidence {
        val errors = Harness.eventsSince("exhaust", "player_error").map { it.optString("code") }
        val retries = Harness.eventsSince("exhaust", "network_retry").size
        val midSongBuffering = Harness.eventsSince("exhaust", "playback_state").count { e: JSONObject -> e.optString("state") == "buffering" && e.optLong("positionMs") > 4_000 }
    }
}
