package com.heavymoose.listen

import android.app.Activity
import android.content.Intent
import android.net.Uri
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import com.heavymoose.listen.queue.CollectionBackup
import com.heavymoose.listen.ui.MainActivity
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/**
 * Defect (b): Android delivers a file picker's result right after onStart, before the screen's
 * MediaBrowser has reconnected to the playback service. This replays that exact order
 * (onStop -> onRestart -> onStart -> onActivityResult in one main-thread turn) and expects the
 * export / import / diagnostics operation to complete, or a failure to be reported to the listener.
 */
@RunWith(AndroidJUnit4::class)
class PickerRaceTest {
    private val inst get() = Harness.instrumentation
    private val device get() = UiDevice.getInstance(inst)

    @Before fun setUp() = Harness.screenOn()

    private fun returnFromPicker(sc: ActivityScenario<MainActivity>, request: Int, uri: Uri) {
        Harness.poll("screen connected (albums loaded)") { var n = 0; sc.onActivity { n = FixtureServer.albumListCount(it) }; n > 0 }
        sc.onActivity { a ->
            inst.callActivityOnStop(a)
            inst.callActivityOnRestart(a)
            inst.callActivityOnStart(a)
            @Suppress("DEPRECATION") a.onActivityResult(request, Activity.RESULT_OK, Intent().setData(uri))
            inst.callActivityOnResume(a) // Android resumes the screen right after delivering the result.
        }
    }

    private fun message(sc: ActivityScenario<MainActivity>): String? { var m: String? = null; sc.onActivity { m = it.lastMessage }; return m }

    @Test fun collectionExportSurvivesReconnect() {
        val out = File(Harness.ctx.cacheDir, "race-export.json").apply { delete(); createNewFile() }
        ActivityScenario.launch(MainActivity::class.java).use { sc ->
            returnFromPicker(sc, MainActivity.REQ_EXPORT_COLLECTION, Uri.fromFile(out))
            Harness.poll("backup written after reconnect", 15_000) { out.length() > 0 }
            assertTrue(out.readText().contains(CollectionBackup.FORMAT))
            Harness.log("race export: ${out.length()} bytes; message=${message(sc)}")
        }
    }

    @Test fun diagnosticsExportSurvivesReconnect() {
        val out = File(Harness.ctx.cacheDir, "race-diagnostics.txt").apply { delete(); createNewFile() }
        ActivityScenario.launch(MainActivity::class.java).use { sc ->
            returnFromPicker(sc, MainActivity.REQ_EXPORT_DIAGNOSTICS, Uri.fromFile(out))
            Harness.poll("diagnostics written after reconnect", 15_000) { out.length() > 0 }
            Harness.log("race diagnostics: ${out.length()} bytes")
        }
    }

    @Test fun collectionImportSurvivesReconnect() {
        val src = File(Harness.ctx.cacheDir, "race-import.json")
        src.writeText("""{"format":"${CollectionBackup.FORMAT}","version":1,"collection":{"likes":[],"playlists":[],"queue":[],"recent":[]}}""")
        ActivityScenario.launch(MainActivity::class.java).use { sc ->
            returnFromPicker(sc, MainActivity.REQ_IMPORT_COLLECTION, Uri.fromFile(src))
            assertNotNull("import confirmation shown after reconnect", device.wait(Until.findObject(By.text("Import this collection?")), 15_000))
            device.findObject(By.text(java.util.regex.Pattern.compile("(?i)import"))).click()
            Harness.poll("import finished", 15_000) { message(sc)?.startsWith("Collection restored") == true }
        }
    }

    @Test fun unwritableDestinationIsReportedNotDropped() {
        ActivityScenario.launch(MainActivity::class.java).use { sc ->
            returnFromPicker(sc, MainActivity.REQ_EXPORT_COLLECTION, Uri.fromFile(File("/proc/hm-not-writable/x.json")))
            Harness.poll("failure reported to the listener", 15_000) { message(sc)?.contains("failed", ignoreCase = true) == true }
            Harness.log("unwritable: ${message(sc)}")
        }
    }
}
