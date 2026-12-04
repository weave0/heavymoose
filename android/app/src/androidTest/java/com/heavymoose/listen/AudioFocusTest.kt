package com.heavymoose.listen

import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import androidx.media3.common.Player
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
 * Verification 8 (simulated with real Android audio-focus requests):
 * navigation prompt -> keep playing (ducked); phone call -> pause, then resume by itself;
 * another media app -> stop and stay stopped (no fighting, no hijacking).
 */
@RunWith(AndroidJUnit4::class)
class AudioFocusTest {
    private lateinit var browser: MediaBrowser
    private val am get() = Harness.ctx.getSystemService(AudioManager::class.java)

    @Before fun setUp() { browser = Harness.connect(); Harness.reset(browser) }
    @After fun tearDown() { Harness.reset(browser); main { browser.release() } }

    private fun request(gain: Int, usage: Int, content: Int = AudioAttributes.CONTENT_TYPE_SPEECH): AudioFocusRequest {
        val req = AudioFocusRequest.Builder(gain)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(usage).setContentType(content).build())
            .setOnAudioFocusChangeListener { }
            .build()
        assertEquals(AudioManager.AUDIOFOCUS_REQUEST_GRANTED, am.requestAudioFocus(req))
        return req
    }

    @Test fun navigationCallsAndCompetingMediaApps() {
        Harness.mark("focus")
        Harness.startShuffleAll(browser)
        val song = main { browser.currentMediaItem!!.mediaId }

        // 1. Navigation instruction: transient, may duck -> keeps playing.
        val nav = request(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK, AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
        Thread.sleep(2_000)
        assertTrue("keeps playing under a navigation prompt", main { browser.isPlaying })
        am.abandonAudioFocusRequest(nav)
        Thread.sleep(1_000)
        assertTrue(main { browser.isPlaying })

        // 2. Phone call: transient loss -> pauses, play-when-ready kept -> resumes after the call.
        val call = request(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT, AudioAttributes.USAGE_VOICE_COMMUNICATION)
        Harness.waitUntil("suppressed during call") { !browser.isPlaying && browser.playbackSuppressionReason == Player.PLAYBACK_SUPPRESSION_REASON_TRANSIENT_AUDIO_FOCUS_LOSS }
        assertTrue("still wants to play after the call", main { browser.playWhenReady })
        am.abandonAudioFocusRequest(call)
        Harness.waitUntil("resumed after call") { browser.isPlaying }
        assertEquals("same song after call", song, main { browser.currentMediaItem!!.mediaId })

        // 3. Another media app takes over: permanent loss -> pause and stay paused.
        val other = request(AudioManager.AUDIOFOCUS_GAIN, AudioAttributes.USAGE_MEDIA, AudioAttributes.CONTENT_TYPE_MUSIC)
        Harness.waitUntil("paused for competing media app") { !browser.playWhenReady }
        am.abandonAudioFocusRequest(other)
        Thread.sleep(4_000)
        assertFalse("must not restart by itself after another app played", main { browser.playWhenReady })

        // 4. Only the listener resumes it: a user play regains focus and continues the same queue.
        main { browser.play() }
        Harness.waitUntil("resumed on user action") { browser.isPlaying }

        val auto = Harness.eventsSince("focus", "automatic_pause")
        log("focus events: suppressed=${Harness.eventsSince("focus", "playback_suppressed").size} restored=${Harness.eventsSince("focus", "audio_focus_restored").size} auto=${auto.map { it.optString("reason") }}")
        assertTrue(auto.any { it.optString("reason") == "audio_focus_loss" })
        assertTrue(Harness.eventsSince("focus", "playback_suppressed").isNotEmpty())
        assertTrue(Harness.eventsSince("focus", "audio_focus_restored").isNotEmpty())
    }
}
