package com.heavymoose.listen

import android.os.PowerManager
import androidx.media3.session.MediaBrowser
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.heavymoose.listen.Harness.log
import com.heavymoose.listen.Harness.main
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Verifications 3 and 4 (emulator): with the screen off and no Activity ever started, the service
 * keeps playing and advances song to song on its own (ExoPlayer 'auto' transitions).
 */
@RunWith(AndroidJUnit4::class)
class LockedScreenPlaybackTest {
    private lateinit var browser: MediaBrowser

    @Before fun setUp() { browser = Harness.connect(); Harness.reset(browser) }
    @After fun tearDown() { Harness.screenOn(); Harness.reset(browser); main { browser.release() } }

    @Test fun screenOffConsecutiveTransitionsWithoutInteraction() {
        Harness.mark("locked")
        Harness.startShuffleAll(browser)
        Harness.screenOff()
        val pm = Harness.ctx.getSystemService(PowerManager::class.java)
        assertFalse("screen should be off", pm.isInteractive)
        val fg = Harness.shell("dumpsys activity services com.heavymoose.listen/.playback.PlaybackService")
        assertTrue("media service must be foreground while playing: $fg", fg.contains("isForeground=true"))

        val played = mutableListOf(main { browser.currentMediaItem!!.mediaId })
        repeat(3) { n ->
            Harness.waitUntil("duration known", 30_000) { browser.duration > 0 }
            val before = main { browser.currentMediaItem!!.mediaId }
            // Jump to 6 s before the end, then let the song end by itself.
            main { browser.seekTo(browser.duration - 6_000) }
            Harness.waitUntil("auto transition ${n + 1}", 60_000) { browser.currentMediaItem?.mediaId != before }
            Harness.waitUntil("playing after transition ${n + 1}", 30_000) { browser.isPlaying }
            played += main { browser.currentMediaItem!!.mediaId }
            assertFalse("screen stayed off", pm.isInteractive)
        }
        val transitions = Harness.eventsSince("locked", "transition")
        val auto = transitions.filter { it.optString("reason") == "auto" }
        log("locked-screen sequence: $played; auto transitions: ${auto.size}")
        assertEquals(3, auto.size)
        assertEquals("no song repeated", played.size, played.toSet().size)
        assertTrue("no Activity was used", Harness.eventsSince("locked", "app_foreground").isEmpty())
        assertTrue("no next/skip commands were sent", Harness.eventsSince("locked", "command").none { it.optString("cmd") in setOf("next", "next_item") })
    }
}
