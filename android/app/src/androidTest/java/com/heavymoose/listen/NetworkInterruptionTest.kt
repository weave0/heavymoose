package com.heavymoose.listen

import androidx.media3.session.MediaBrowser
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.heavymoose.listen.Harness.log
import com.heavymoose.listen.Harness.main
import com.heavymoose.listen.catalog.CatalogRepository
import com.heavymoose.listen.playback.LibraryTree
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Verification 9 (simulated by switching the emulator's Wi-Fi and cellular data off and on):
 * the same recording resumes after the connection returns, nothing is skipped, and a listener who
 * paused during the outage is not surprised by sound when the network comes back.
 */
@RunWith(AndroidJUnit4::class)
class NetworkInterruptionTest {
    private lateinit var browser: MediaBrowser
    private val catalog by lazy { CatalogRepository(Harness.ctx).loadCached() ?: CatalogRepository(Harness.ctx).fetch()!! }

    @Before fun setUp() { browser = Harness.connect(); Harness.reset(browser) }
    @After fun tearDown() { networkOn(); Harness.reset(browser); main { browser.release() } }

    private fun networkOff() { Harness.shell("svc wifi disable"); Harness.shell("svc data disable"); Thread.sleep(3_000) }
    private fun networkOn() { Harness.shell("svc wifi enable"); Harness.shell("svc data enable") }

    private fun albumTrack(n: Int): String {
        val album = catalog.playableAlbums.first { catalog.albumTracks(it.id).size > n }
        return LibraryTree.albumTrackId(album.id, catalog.albumTracks(album.id)[n].id)
    }

    @Test fun outageResumesSameSongWithoutSkipping() {
        Harness.mark("net1")
        networkOff()
        val id = albumTrack(2)
        Harness.play(browser, id)
        Thread.sleep(35_000) // long enough for loader retries to give up and surface the error
        val during = main { browser.currentMediaItem?.mediaId }
        assertFalse("no sound without network", main { browser.isPlaying })
        networkOn()
        Harness.waitUntil("playing again after network returns", 90_000) { browser.isPlaying }
        val after = main { browser.currentMediaItem?.mediaId }
        log("outage: during=$during after=$after errors=${Harness.eventsSince("net1", "player_error").map { it.optString("code") }} retries=${Harness.eventsSince("net1", "network_retry").size}")
        assertEquals("same recording, nothing skipped", during, after)
        assertTrue(Harness.eventsSince("net1", "skipped_unplayable").isEmpty())
        assertEquals(0, Harness.eventsSince("net1", "transition").count { it.optString("reason") == "auto" || it.optString("reason") == "seek" })
    }

    @Test fun pauseDuringOutageStaysPausedWhenNetworkReturns() {
        Harness.mark("net2")
        networkOff()
        Harness.play(browser, albumTrack(3))
        Thread.sleep(20_000)
        main { browser.pause() }
        networkOn()
        Thread.sleep(25_000)
        assertFalse("no unwanted playback after recovery", main { browser.playWhenReady })
        assertFalse(main { browser.isPlaying })
        log("paused outage: retries=${Harness.eventsSince("net2", "network_retry").map { it.optBoolean("resume") }}")
    }

    @Test fun shortDropWhilePlayingKeepsPlayingFromBuffer() {
        Harness.mark("net3")
        Harness.startShuffleAll(browser)
        Thread.sleep(8_000) // let the deep buffer fill
        val song = main { browser.currentMediaItem!!.mediaId }
        networkOff()
        Thread.sleep(15_000)
        assertTrue("buffer carries playback through a short drop", main { browser.isPlaying })
        networkOn()
        Thread.sleep(5_000)
        assertTrue(main { browser.isPlaying })
        assertEquals(song, main { browser.currentMediaItem!!.mediaId })
    }
}
