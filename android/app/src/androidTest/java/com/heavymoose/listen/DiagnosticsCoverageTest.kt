package com.heavymoose.listen

import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.heavymoose.listen.diag.Diagnostics
import com.heavymoose.listen.ui.MainActivity
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** The local diagnostics explain a stopped locked-phone transition: power/Doze state, other media streams,
 *  transitions with Doze/interactive flags, and the report can be handed to Android's share sheet. */
@RunWith(AndroidJUnit4::class)
class DiagnosticsCoverageTest {
    @Test fun recordsPowerStateStreamsAndTransitionsAndShares() {
        val b = Harness.connect()
        try {
            Harness.reset(b)
            Harness.mark("diag")
            Harness.startShuffleAll(b)
            Harness.main { b.seekToNext() }
            Harness.waitUntil("second song playing", 60_000) { b.isPlaying }
            Harness.screenOff()
            Harness.screenOn()
            Thread.sleep(1_500)
            val all = Diagnostics.snapshot()
            assertTrue("power_state recorded", all.any { it.contains("\"e\":\"power_state\"") && it.contains("standbyBucket") })
            assertTrue("other-media stream count recorded", all.any { it.contains("\"e\":\"media_streams\"") })
            val transitions = Harness.eventsSince("diag", "transition")
            assertTrue("transition carries doze/interactive", transitions.isNotEmpty() && transitions.all { it.has("doze") && it.has("interactive") })
            assertTrue("screen-off snapshot", Harness.eventsSince("diag", "power_state").any { it.optString("reason") == "screen_off" })
        } finally { Harness.main { b.pause(); b.release() } }

        ActivityScenario.launch(MainActivity::class.java).use { sc ->
            sc.onActivity { it.shareDiagnosticsForTest() }
            Harness.poll("report written for sharing", 20_000) {
                File(Harness.ctx.cacheDir, "shared").listFiles()?.any { it.name.startsWith("heavy-moose-diagnostics-") && it.length() > 200 } == true
            }
            Harness.shell("input keyevent KEYCODE_BACK")
        }
    }
}
