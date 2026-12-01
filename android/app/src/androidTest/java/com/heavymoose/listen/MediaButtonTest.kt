package com.heavymoose.listen

import androidx.media3.session.MediaBrowser
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.heavymoose.listen.Harness.log
import com.heavymoose.listen.Harness.main
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Verification 5 (simulated). Two routes into Android's media-key routing:
 *  - screen on: `input keyevent` = a hardware/wired media key passing through the input system;
 *  - screen off: `cmd media_session dispatch` = MediaSessionManager.dispatchMediaKeyEvent, the
 *    system entry point Bluetooth AVRCP (headsets, car head units, steering wheels) uses.
 * (The emulator drops *injected* input-system keys while asleep, so the locked-screen part uses
 * the dispatcher route. A real Bluetooth device must still be checked on a physical phone.)
 */
@RunWith(AndroidJUnit4::class)
class MediaButtonTest {
    private lateinit var browser: MediaBrowser

    @Before fun setUp() { browser = Harness.connect(); Harness.reset(browser); Harness.screenOn() }
    @After fun tearDown() { Harness.screenOn(); Harness.reset(browser); main { browser.release() } }

    private fun current() = main { browser.currentMediaItem?.mediaId }

    private fun exercise(send: (String) -> Unit, route: String) {
        val first = current()
        send("NEXT")
        Harness.waitUntil("$route NEXT changed song") { browser.currentMediaItem?.mediaId != first }
        Harness.waitUntil("$route playing after NEXT") { browser.isPlaying }
        send("PREVIOUS")
        Harness.waitUntil("$route PREVIOUS returned to the previous song") { browser.currentMediaItem?.mediaId == first }
        send("PAUSE")
        Harness.waitUntil("$route PAUSE") { !browser.playWhenReady }
        send("PLAY")
        Harness.waitUntil("$route PLAY") { browser.isPlaying }
        send("PLAY_PAUSE")
        Harness.waitUntil("$route PLAY_PAUSE pauses") { !browser.playWhenReady }
        send("PLAY_PAUSE")
        Harness.waitUntil("$route PLAY_PAUSE resumes") { browser.isPlaying }
    }

    private fun inputKey(k: String) { Harness.shell("input keyevent KEYCODE_MEDIA_$k") }
    private fun dispatch(k: String) {
        Harness.shell("cmd media_session dispatch " + when (k) { "PLAY_PAUSE" -> "play-pause"; else -> k.lowercase() })
    }

    @Test fun hardwareKeysScreenOnAndSystemDispatchScreenOff() {
        Harness.mark("keys")
        Harness.startShuffleAll(browser)
        exercise(::inputKey, "input/screen-on")

        Harness.screenOff()
        exercise(::dispatch, "dispatch/screen-off")

        // Repeated steering-wheel Next presses: every press stays with Heavy Moose.
        val seen = mutableListOf(current())
        repeat(12) {
            val before = current()
            dispatch("NEXT")
            Harness.waitUntil("repeated NEXT #${it + 1}") { browser.currentMediaItem?.mediaId != before }
            seen += current()
            Thread.sleep(700)
        }
        Harness.waitUntil("still playing after repeated NEXT") { browser.isPlaying }
        val sessions = Harness.shell("dumpsys media_session")
        assertTrue("Heavy Moose stays the media button session", sessions.contains("Media button session is com.heavymoose.listen"))
        assertEquals("12 presses -> 12 different songs, no repeats", seen.size, seen.toSet().size)

        val buttons = Harness.eventsSince("keys", "media_button")
        log("media_button events: ${buttons.size}; sources=${buttons.map { it.optString("source") }.toSet()}; repeated-next songs=$seen")
        assertTrue(buttons.count { it.optString("key") == "KEYCODE_MEDIA_NEXT" } >= 14)
        assertTrue(buttons.any { it.optString("key") == "KEYCODE_MEDIA_PREVIOUS" })
        assertTrue("explicit pauses recorded as user pauses", Harness.eventsSince("keys", "user_pause").size >= 4)
        assertEquals("no automatic pauses", 0, Harness.eventsSince("keys", "automatic_pause").size)
    }
}
