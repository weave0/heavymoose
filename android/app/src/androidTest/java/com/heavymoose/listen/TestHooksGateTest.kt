package com.heavymoose.listen

import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.heavymoose.listen.Harness.main
import com.heavymoose.listen.catalog.CatalogRepository
import com.heavymoose.listen.playback.PlaybackService
import com.heavymoose.listen.update.UpdateManifest
import com.heavymoose.listen.update.Updater
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.TimeUnit

/**
 * Runs against BOTH APKs. On the public (hook-free) APK every test-only entry point must be inert:
 * no catalog override, no loopback update manifest, no loopback APK, no test session commands.
 * On the private hook-enabled test APK the same calls must work (so the suites really test something).
 */
@RunWith(AndroidJUnit4::class)
class TestHooksGateTest {
    @Test fun testOnlyEntryPointsMatchTheBuild() {
        val ctx = Harness.ctx
        val repo = CatalogRepository(ctx)
        val updater = Updater(ctx)
        try {
            repo.setOverrideForTests("http://127.0.0.1:9/catalog.json")
            updater.manifestUrl = "http://127.0.0.1:9/android/latest.json"
            val browser = Harness.connect()
            val testCmds = listOf(PlaybackService.CMD_TEST_CLEAR_STATE, PlaybackService.CMD_TEST_SKIM)
            val offered = main { testCmds.map { browser.isSessionCommandAvailable(SessionCommand(it, android.os.Bundle.EMPTY)) } }
            val loopbackApk = UpdateManifest.apkUrlAllowed("http://127.0.0.1:9/android/a.apk", "http://127.0.0.1:9/android/latest.json")
            if (BuildConfig.TEST_HOOKS) {
                assertEquals("http://127.0.0.1:9/catalog.json", repo.catalogUrl)
                assertEquals("http://127.0.0.1:9/android/latest.json", updater.manifestUrl)
                assertEquals(listOf(true, true), offered)
                assert(loopbackApk)
            } else {
                assertEquals(BuildConfig.CATALOG_URL, repo.catalogUrl)
                assertEquals(UpdateManifest.PRODUCTION_MANIFEST, updater.manifestUrl)
                assertEquals(listOf(false, false), offered)
                assertFalse(loopbackApk)
                val r = main { browser.sendCustomCommand(SessionCommand(PlaybackService.CMD_TEST_CLEAR_STATE, android.os.Bundle.EMPTY), android.os.Bundle.EMPTY) }.get(30, TimeUnit.SECONDS)
                assertNotEquals(SessionResult.RESULT_SUCCESS, r.resultCode)
            }
            main { browser.release() }
        } finally {
            repo.setOverrideForTests(null); updater.clearOverride()
        }
    }
}
