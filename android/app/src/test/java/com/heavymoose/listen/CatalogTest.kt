package com.heavymoose.listen

import com.heavymoose.listen.catalog.Catalog
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CatalogTest {
    private val url = "https://listen.heavymoose.com/catalog.json"
    private fun fixture() = javaClass.classLoader!!.getResource("catalog-2026-12-01.json")!!.readText()

    @Test fun productionSnapshotHas178PlayableSongsWithAbsoluteHttpsUrls() {
        val c = Catalog.parse(fixture(), url)
        assertEquals(178, c.tracks.size)
        assertEquals(178, c.libraryIds.size)
        assertEquals(178, c.libraryIds.toSet().size)
        assertTrue(c.tracks.all { it.audioUrl.startsWith("https://listen.heavymoose.com/assets/audio/") && it.audioUrl.endsWith(".mp3") })
        assertTrue(c.playableAlbums.all { a -> a.coverUrl!!.startsWith("https://listen.heavymoose.com/assets/images/") })
        assertEquals(c.tracks.size, c.playableAlbums.sumOf { c.albumTracks(it.id).size })
    }

    @Test fun liveSnapshot20261203HasAll196SongsIncludingAppExclusiveMooseium() {
        val c = Catalog.parse(javaClass.classLoader!!.getResource("catalog-2026-12-03.json")!!.readText(), url)
        assertEquals(196, c.tracks.size)
        assertEquals(196, c.libraryIds.size)
        assertEquals(39, c.albums.size)
        assertEquals("releases with published recordings", 15, c.playableAlbums.size)
        assertEquals("same release fingerprint as production (station-11)", "196-22ht06", c.release)
        val m = c.albumsById.getValue("mooseium")
        assertTrue(m.appExclusive)
        assertEquals(18, c.albumTracks("mooseium").size)
        assertEquals(1, c.albums.count { it.appExclusive })
        assertTrue(c.tracks.none { it.downloadAllowed })
        // Track IDs are stable: every song of the 2026-12-01 snapshot keeps its ID.
        val old = Catalog.parse(fixture(), url).tracks.map { it.id }.toSet()
        assertTrue((old - c.tracksById.keys).isEmpty())
    }

    @Test fun releaseFingerprintMatchesWebApp() {
        // Values computed with listen/player.mjs catalogRelease() in Node.
        assertEquals("178-80bpze", Catalog.parse(fixture(), url).release)
        assertEquals("3-14mcopc", Catalog.catalogRelease(listOf("b", "a", "Z")))
        assertEquals("1-17lyal1", Catalog.catalogRelease(listOf("é-ü")))
    }

    @Test fun preservesStableIdsAndDownloadRestrictions() {
        val c = Catalog.parse(fixture(), url)
        val t = c.tracksById.getValue("knock-knock-merica-01-knock-knock-merica")
        assertEquals("https://listen.heavymoose.com/assets/audio/america-250/01-knock-knock-merica.mp3", t.audioUrl)
        assertFalse(t.downloadAllowed)
        assertTrue(c.tracks.none { it.downloadAllowed })
    }

    @Test fun rejectsForeignOrInsecureAudio() {
        val json = """{"artists":[],"albums":[{"id":"a","tracks":["x","y","z"]}],"tracks":[
            {"id":"x","albumId":"a","src":"./assets/audio/x.mp3"},
            {"id":"y","albumId":"a","src":"http://listen.heavymoose.com/y.mp3"},
            {"id":"z","albumId":"a","src":"https://evil.example/z.mp3"}]}"""
        val c = Catalog.parse(json, url)
        assertEquals(listOf("x"), c.tracks.map { it.id })
        assertNull(c.tracksById["z"])
    }
}
