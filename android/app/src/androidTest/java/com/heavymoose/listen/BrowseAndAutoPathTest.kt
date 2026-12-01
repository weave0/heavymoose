package com.heavymoose.listen

import android.content.ComponentName
import android.os.Bundle
import android.media.browse.MediaBrowser as PlatformBrowser
import android.media.session.MediaController as PlatformController
import androidx.media3.session.MediaBrowser
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.heavymoose.listen.Harness.log
import com.heavymoose.listen.Harness.main
import com.heavymoose.listen.playback.LibraryTree
import com.heavymoose.listen.playback.PlaybackService
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Verifications 1, 2, 6 (simulated), 7 (simulated). Android Auto talks to media apps through the
 * platform android.media.browse.MediaBrowserService protocol; this test drives exactly that protocol
 * with the framework android.media.browse.MediaBrowser, plus the Media3 MediaBrowser API. It is NOT the Desktop Head Unit.
 */
@RunWith(AndroidJUnit4::class)
class BrowseAndAutoPathTest {
    private lateinit var browser: MediaBrowser

    @Before fun setUp() { browser = Harness.connect(); Harness.reset(browser) }
    @After fun tearDown() { Harness.reset(browser); main { browser.release() } }

    @Test fun media3BrowseTreeExposesEveryAlbumAndSong() {
        val root = main { browser.getLibraryRoot(null) }.get(30, TimeUnit.SECONDS).value!!
        assertEquals(LibraryTree.ROOT, root.mediaId)
        val tabs = main { browser.getChildren(LibraryTree.ROOT, 0, 100, null) }.get(30, TimeUnit.SECONDS).value!!
        assertEquals(listOf("Home", "Albums", "Songs"), tabs.map { it.mediaMetadata.title.toString() })
        val albums = main { browser.getChildren(LibraryTree.ALBUMS, 0, 1000, null) }.get(30, TimeUnit.SECONDS).value!!
        var songs = 0
        for (a in albums) {
            val tracks = main { browser.getChildren(a.mediaId, 0, 1000, null) }.get(30, TimeUnit.SECONDS).value!!
            assertTrue(tracks.all { it.mediaMetadata.isPlayable == true })
            songs += tracks.size
        }
        val all = main { browser.getChildren(LibraryTree.SONGS, 0, 1000, null) }.get(30, TimeUnit.SECONDS).value!!
        log("media3 browse: ${albums.size} albums, $songs songs via albums, ${all.size} in Songs")
        assertTrue(songs >= 178)
        assertEquals(songs, all.size)
    }

    @Test fun platformMediaBrowserServiceProtocolUsedByAndroidAutoBrowsesAndPlays() {
        val connected = CountDownLatch(1)
        lateinit var compat: PlatformBrowser
        main {
            compat = PlatformBrowser(Harness.ctx, ComponentName(Harness.ctx, PlaybackService::class.java),
                object : PlatformBrowser.ConnectionCallback() { override fun onConnected() { connected.countDown() } }, null)
            compat.connect()
        }
        assertTrue("legacy browser connected", connected.await(30, TimeUnit.SECONDS))
        val rootId = main { compat.root }
        val extras = main { compat.extras }
        log("legacy root=$rootId extras=${extras?.keySet()}")

        fun children(parent: String): List<PlatformBrowser.MediaItem> {
            val latch = CountDownLatch(1)
            var out: List<PlatformBrowser.MediaItem> = emptyList()
            main {
                compat.subscribe(parent, Bundle().apply { putInt(PlatformBrowser.EXTRA_PAGE, 0); putInt(PlatformBrowser.EXTRA_PAGE_SIZE, 1000) },
                    object : PlatformBrowser.SubscriptionCallback() {
                        override fun onChildrenLoaded(parentId: String, items: List<PlatformBrowser.MediaItem>, options: Bundle) {
                            out = items; latch.countDown()
                        }
                    })
            }
            assertTrue("children of $parent", latch.await(30, TimeUnit.SECONDS))
            main { compat.unsubscribe(parent) }
            return out
        }
        val tabs = children(rootId)
        assertEquals(3, tabs.size)
        assertTrue(tabs.all { it.isBrowsable })
        val albums = children(LibraryTree.ALBUMS)
        val total = albums.sumOf { children(it.mediaId!!).size }
        log("legacy browse: ${albums.size} albums, $total songs")
        assertTrue(total >= 178)
        val home = children(LibraryTree.HOME)
        assertEquals(LibraryTree.SHUFFLE_ALL, home.first().mediaId)
        assertTrue(home.first().isPlayable)

        // "Tap" Shuffle everything the way the car does: playFromMediaId on the legacy session token.
        main {
            val controller = PlatformController(Harness.ctx, compat.sessionToken)
            controller.transportControls.playFromMediaId(LibraryTree.SHUFFLE_ALL, null)
        }
        Harness.waitUntil("legacy playFromMediaId started shuffle-all", 60_000) {
            browser.isPlaying && browser.mediaItemCount == total && browser.shuffleModeEnabled
        }
        // Shuffle Everything: the traversal is a permutation of the entire catalog.
        val order = main { Harness.shuffledOrder(browser.currentTimeline) }
        assertEquals(total, order.size)
        assertEquals(total, order.toSet().size)
        assertEquals(main { browser.currentMediaItemIndex }, order.first())
        main { compat.disconnect() }
    }
}
