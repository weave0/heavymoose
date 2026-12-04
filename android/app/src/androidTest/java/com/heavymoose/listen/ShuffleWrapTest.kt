package com.heavymoose.listen

import androidx.media3.common.Player
import androidx.media3.session.MediaBrowser
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.heavymoose.listen.Harness.log
import com.heavymoose.listen.Harness.main
import com.heavymoose.listen.catalog.CatalogRepository
import com.heavymoose.listen.playback.LibraryTree
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * No-repeat shuffle cycle wrap, with natural song endings (each song is sought to 2 s before its end
 * and allowed to finish): every song once per cycle, a fresh cycle afterwards, no back-to-back repeat.
 */
@RunWith(AndroidJUnit4::class)
class ShuffleWrapTest {
    private lateinit var browser: MediaBrowser
    private val catalog by lazy { CatalogRepository(Harness.ctx).loadCached() ?: CatalogRepository(Harness.ctx).fetch()!! }

    @Before fun setUp() { browser = Harness.connect(); Harness.reset(browser) }
    @After fun tearDown() { main { browser.setRepeatMode(Player.REPEAT_MODE_OFF) }; Harness.reset(browser); main { browser.release() } }

    @Test fun twoFullCyclesWithNaturalEndings() {
        val album = catalog.playableAlbums.filter { catalog.albumTracks(it.id).size in 3..6 }.minBy { catalog.albumTracks(it.id).size }
        val n = catalog.albumTracks(album.id).size
        Harness.mark("wrap")
        Harness.play(browser, LibraryTree.albumTrackId(album.id, catalog.albumTracks(album.id)[0].id))
        Harness.waitUntil("album playing", 60_000) { browser.isPlaying }
        main { browser.setShuffleModeEnabled(true); browser.setRepeatMode(Player.REPEAT_MODE_ALL) }
        assertEquals("album queue", n, main { browser.mediaItemCount })
        val played = mutableListOf(main { browser.currentMediaItem!!.mediaId })
        while (played.size < 2 * n + 1) {
            val before = played.last()
            Harness.waitUntil("duration known", 30_000) { browser.duration > 5_000 && browser.playbackState == Player.STATE_READY }
            main { browser.seekTo(browser.duration - 2_000) }
            Harness.waitUntil("natural ending of $before", 60_000) { browser.currentMediaItem?.mediaId != before && browser.isPlaying }
            played += main { browser.currentMediaItem!!.mediaId }
        }
        log("wrap n=$n played=$played")
        assertEquals("cycle 1 plays every song once", n, played.subList(0, n).toSet().size)
        assertEquals("cycle 2 plays every song once", n, played.subList(n, 2 * n).toSet().size)
        for (i in 1 until played.size) assertNotEquals("no back-to-back repeat at $i", played[i - 1], played[i])
        val autos = Harness.eventsSince("wrap", "transition").count { it.optString("reason") == "auto" }
        assertTrue("transitions were natural endings ($autos)", autos >= 2 * n)
        assertTrue(Harness.eventsSince("wrap", "shuffle_cycle_complete").size >= 2)
    }
}
