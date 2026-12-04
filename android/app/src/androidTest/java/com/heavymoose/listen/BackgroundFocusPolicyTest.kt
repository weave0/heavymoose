package com.heavymoose.listen

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.filters.SdkSuppress
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith

/**
 * API 35+: with the app in the background and NO test app-op grant, a play request that does not come from
 * a user interaction is refused audio focus by the platform (documented here so a regression in how we
 * handle it is visible), while the system media-button route (what Bluetooth/car controls use) still
 * starts playback from the background.
 */
@RunWith(AndroidJUnit4::class)
@SdkSuppress(minSdkVersion = 35)
class BackgroundFocusPolicyTest {
    @After fun tearDown() { Harness.allowInProcessFocus() }

    @Test fun systemMediaButtonStartsPlaybackFromBackground() {
        val b = Harness.connect()
        try {
            Harness.reset(b)
            Harness.shell("input keyevent KEYCODE_HOME")
            Harness.resetFocusAppOp()
            Thread.sleep(2_000)
            Harness.mark("bg-policy")
            Harness.main { b.setMediaItem(androidx.media3.common.MediaItem.Builder().setMediaId(com.heavymoose.listen.playback.LibraryTree.SHUFFLE_ALL).build()); b.prepare(); b.play() }
            Thread.sleep(8_000)
            val startedSilently = Harness.main { b.isPlaying }
            Harness.log("in-process background play without interaction -> isPlaying=$startedSilently")
            Harness.main { b.pause() }
            Thread.sleep(1_000)
            assertFalse("still playing after pause", Harness.main { b.isPlaying })
            Harness.shell("cmd media_session dispatch play")
            Harness.waitUntil("system media-button play started playback from the background", 30_000) { b.isPlaying }
        } finally {
            Harness.main { b.pause(); b.release() }
        }
    }
}
