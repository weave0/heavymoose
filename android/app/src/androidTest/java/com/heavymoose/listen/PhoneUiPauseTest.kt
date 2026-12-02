package com.heavymoose.listen

import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import androidx.media3.common.Player
import androidx.media3.session.MediaBrowser
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import com.heavymoose.listen.Harness.log
import com.heavymoose.listen.Harness.main
import com.heavymoose.listen.catalog.CatalogRepository
import com.heavymoose.listen.playback.LibraryTree
import com.heavymoose.listen.ui.MainActivity
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Defect (a): the phone screen's Pause button, pressed through the real UI while playback is held
 * back by an interruption (a call's transient focus loss, or a network outage). The button shows
 * "Pause" whenever the player intends to play, so pressing it must pause, and the interruption
 * ending must not start the music again.
 */
@RunWith(AndroidJUnit4::class)
class PhoneUiPauseTest {
    private lateinit var browser: MediaBrowser
    private val device get() = UiDevice.getInstance(Harness.instrumentation)
    private val am get() = Harness.ctx.getSystemService(AudioManager::class.java)
    private val catalog by lazy { CatalogRepository(Harness.ctx).loadCached() ?: CatalogRepository(Harness.ctx).fetch()!! }

    @Before fun setUp() { Harness.screenOn(); browser = Harness.connect(); Harness.reset(browser) }
    @After fun tearDown() { networkOn(); Harness.reset(browser); main { browser.release() } }

    private fun networkOff() { Harness.shell("svc wifi disable"); Harness.shell("svc data disable") }
    private fun networkOn() { Harness.shell("svc wifi enable"); Harness.shell("svc data enable") }

    private fun pressUiPause() {
        val pause = device.wait(Until.findObject(By.desc("Pause")), 10_000)
        assertNotNull("the phone screen shows Pause while playback is intended", pause)
        pause.click()
    }

    @Test fun pauseDuringCallSuppressionStaysPaused() {
        Harness.mark("ui_call")
        Harness.startShuffleAll(browser)
        ActivityScenario.launch(MainActivity::class.java).use {
            val call = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                .setOnAudioFocusChangeListener { }.build()
            assertEquals(AudioManager.AUDIOFOCUS_REQUEST_GRANTED, am.requestAudioFocus(call))
            Harness.waitUntil("suppressed by the call") { !browser.isPlaying && browser.playWhenReady && browser.playbackSuppressionReason == Player.PLAYBACK_SUPPRESSION_REASON_TRANSIENT_AUDIO_FOCUS_LOSS }
            pressUiPause()
            Harness.waitUntil("UI pause took effect during the call", 5_000) { !browser.playWhenReady }
            am.abandonAudioFocusRequest(call)
            Thread.sleep(6_000)
            assertFalse("call ended: must stay paused after an explicit pause", main { browser.playWhenReady })
            assertFalse(main { browser.isPlaying })
            assertNotNull("button now offers Play", device.wait(Until.findObject(By.desc("Play")), 5_000))
            assertTrue(Harness.eventsSince("ui_call", "user_pause").isNotEmpty())
        }
    }

    @Test fun pauseDuringNetworkOutageStaysPausedWhenNetworkReturns() {
        Harness.mark("ui_net")
        val album = catalog.playableAlbums.first { catalog.albumTracks(it.id).size > 4 }
        networkOff()
        Thread.sleep(3_000)
        Harness.play(browser, LibraryTree.albumTrackId(album.id, catalog.albumTracks(album.id)[4].id))
        ActivityScenario.launch(MainActivity::class.java).use {
            Harness.waitUntil("held back by the outage", 30_000) { browser.playWhenReady && !browser.isPlaying }
            Thread.sleep(3_000)
            pressUiPause()
            Harness.waitUntil("UI pause took effect during the outage", 5_000) { !browser.playWhenReady }
            networkOn()
            Thread.sleep(30_000)
            log("ui outage: state=${main { browser.playbackState }} pwr=${main { browser.playWhenReady }} retries=${Harness.eventsSince("ui_net", "network_retry").map { it.optBoolean("resume") }}")
            assertFalse("network back: no unwanted playback after an explicit pause", main { browser.playWhenReady })
            assertFalse(main { browser.isPlaying })
        }
    }
}
