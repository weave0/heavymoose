package com.heavymoose.listen

import com.heavymoose.listen.catalog.Catalog
import com.heavymoose.listen.diag.Diagnostics
import com.heavymoose.listen.playback.ArtworkProvider
import com.heavymoose.listen.playback.LibraryTree
import com.heavymoose.listen.queue.QueueState
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.json.JSONObject

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class LibraryTreeTest {
    private val catalog = Catalog.parse(javaClass.classLoader!!.getResource("catalog-2026-12-01.json")!!.readText(), "https://listen.heavymoose.com/catalog.json")
    private val art: (String?) -> android.net.Uri? = { ArtworkProvider.uriFor(it) }

    @Test fun rootHasCarTabs() {
        val root = LibraryTree.children(LibraryTree.ROOT, catalog, QueueState(), art)!!
        assertEquals(listOf(LibraryTree.HOME, LibraryTree.ALBUMS, LibraryTree.SONGS), root.map { it.mediaId })
        assertTrue(root.all { it.mediaMetadata.isBrowsable == true && it.mediaMetadata.isPlayable == false })
    }

    @Test fun everyPlayableSongIsReachableThroughAlbumsAndSongs() {
        val albums = LibraryTree.children(LibraryTree.ALBUMS, catalog, QueueState(), art)!!
        assertEquals(catalog.playableAlbums.size, albums.size)
        val viaAlbums = albums.flatMap { LibraryTree.children(it.mediaId, catalog, QueueState(), art)!! }
        assertEquals(178, viaAlbums.size)
        assertTrue(viaAlbums.all { it.mediaMetadata.isPlayable == true })
        assertEquals(178, LibraryTree.children(LibraryTree.SONGS, catalog, QueueState(), art)!!.size)
        assertTrue(albums.all { it.mediaMetadata.artworkUri?.scheme == "content" })
    }

    @Test fun shuffleEverythingSelectsWholeCatalog() {
        val home = LibraryTree.children(LibraryTree.HOME, catalog, QueueState(), art)!!
        assertEquals(LibraryTree.SHUFFLE_ALL, home.first().mediaId)
        val sel = LibraryTree.select(LibraryTree.SHUFFLE_ALL, catalog, QueueState())!!
        assertEquals(178, sel.trackIds.size)
        assertTrue(sel.shuffle && sel.repeatAll)
        assertEquals("all", sel.source)
    }

    @Test fun albumSongQueuesTheAlbumFromThatSong() {
        val albumTracks = catalog.albumTracks("word")
        val sel = LibraryTree.select(LibraryTree.albumTrackId("word", albumTracks[3].id), catalog, QueueState())!!
        assertEquals(albumTracks.map { it.id }, sel.trackIds)
        assertEquals(3, sel.startIndex)
        assertEquals("list", sel.source)
    }

    @Test fun playerItemsUseStableIdsAndHttpsAudio() {
        val t = catalog.tracks[0]
        val item = LibraryTree.playerItem(t, catalog, art)
        assertEquals(t.id, item.mediaId)
        assertEquals(t.audioUrl, item.localConfiguration!!.uri.toString())
        assertEquals(false, item.mediaMetadata.extras!!.getBoolean(LibraryTree.EXTRA_DOWNLOAD_ALLOWED))
    }

    @Test fun searchFindsSongsAndAlbums() {
        assertTrue(LibraryTree.search("knock knock", catalog, art).isNotEmpty())
        assertNotNull(LibraryTree.item(LibraryTree.albumId("word"), catalog, QueueState(), art))
    }

    @Test fun diagnosticsAreBoundedAndContainNoFreeText() {
        Diagnostics.init(ApplicationProvider.getApplicationContext())
        Diagnostics.clear()
        repeat(Diagnostics.CAPACITY + 500) { Diagnostics.log("transition", "to" to "id-$it") }
        val snap = Diagnostics.snapshot()
        assertEquals(Diagnostics.CAPACITY, snap.size)
        assertEquals("id-${Diagnostics.CAPACITY + 499}", JSONObject(snap.last()).getString("to"))
        val report = Diagnostics.exportReport(JSONObject().put("track", "x"))
        assertTrue(report.startsWith("{"))
    }
}
