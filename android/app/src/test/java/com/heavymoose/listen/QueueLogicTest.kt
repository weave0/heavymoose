package com.heavymoose.listen

import com.heavymoose.listen.catalog.Catalog
import com.heavymoose.listen.queue.CollectionBackup
import com.heavymoose.listen.queue.QueueState
import com.heavymoose.listen.queue.Reconcile
import com.heavymoose.listen.queue.ShuffleCycle
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

class QueueLogicTest {
    private val catalog = Catalog.parse(javaClass.classLoader!!.getResource("catalog-2026-12-01.json")!!.readText(), "https://listen.heavymoose.com/catalog.json")
    private val ids = catalog.tracksById.keys

    @Test fun shuffleCycleIsAPermutationStartingAtTheChosenSong() {
        repeat(50) { seed ->
            val order = ShuffleCycle.newCycle(178, 42, Random(seed))
            assertTrue(ShuffleCycle.isPermutation(order, 178))
            assertEquals(42, order[0])
        }
    }

    @Test fun shuffleEverythingCoversWholeCatalogBeforeRepeating() {
        val order = ShuffleCycle.newCycle(catalog.libraryIds.size, 0, Random(7))
        val played = order.map { catalog.libraryIds[it] }
        assertEquals(178, played.toSet().size)
        assertEquals(catalog.tracksById.keys, played.toSet())
    }

    @Test fun newSongsJoinTheUnplayedRemainderOnly() {
        val order = ShuffleCycle.newCycle(160, 5, Random(1))
        val pos = 40
        val merged = ShuffleCycle.mergeNew(order, pos, (160 until 178).toList(), Random(2))
        assertTrue(ShuffleCycle.isPermutation(merged, 178))
        assertEquals(order.take(pos + 1), merged.take(pos + 1))
        assertTrue(merged.drop(pos + 1).containsAll((160 until 178).toList()))
    }

    @Test fun restoreRebuildsSavedCycleAgainstChangedQueue() {
        val queue = (0 until 10).map { "t$it" }
        val saved = listOf("t3", "t1", "t9", "gone", "t0")
        val order = ShuffleCycle.restore(saved, queue, "t9", Random(3))
        assertTrue(ShuffleCycle.isPermutation(order, 10))
        assertEquals(listOf(3, 1, 9), order.take(3).toList())
    }

    @Test fun restoreMatchesWebRules() {
        val raw = JSONObject().put("queue", org.json.JSONArray(listOf("knock-knock-merica-01-knock-knock-merica", "nope", "knock-knock-merica-01-knock-knock-merica")))
            .put("current", "nope").put("repeat", "sideways").put("volume", 4).put("continuous", false).toString()
        val s = QueueState.restore(raw, ids)
        assertEquals(listOf("knock-knock-merica-01-knock-knock-merica"), s.queue)
        assertEquals(null, s.current)
        assertEquals("off", s.repeat)
        assertEquals(1.0, s.volume, 0.0)
        assertFalse(s.continuous)
    }

    @Test fun catalogAdditionsRebuildWholeLibraryQueuesButNotAlbumQueues() {
        val older = catalog.libraryIds.take(160)
        val library = QueueState(queue = older, current = older[10], shuffle = true, shuffleOrder = older.shuffled(Random(4)),
            repeat = "all", queueSource = "all", release = "160-old")
        val r = Reconcile.apply(library, catalog.release, catalog.libraryIds, catalog.tracks.associate { it.id to it.albumId })
        assertTrue(r.rebuilt)
        assertEquals(178, r.state.queue.size)
        assertEquals(older[10], r.state.current)

        val album = QueueState(queue = catalog.albumTracks("word").map { it.id }, queueSource = "list", release = "160-old")
        val r2 = Reconcile.apply(album, catalog.release, catalog.libraryIds, catalog.tracks.associate { it.id to it.albumId })
        assertFalse(r2.rebuilt)
        assertEquals(15, r2.state.queue.size)
        assertEquals(catalog.release, r2.state.release)
    }

    @Test fun legacyQueueWithoutSourceSpanningThreeAlbumsCountsAsLibrary() {
        val q = catalog.playableAlbums.take(3).map { catalog.albumTracks(it.id).first().id }
        assertTrue(QueueState.looksLikeLibraryQueue(QueueState(queue = q), catalog.tracks.associate { it.id to it.albumId }))
    }

    @Test fun backupRoundTripsInWebFormat() {
        val state = QueueState(likes = catalog.libraryIds.take(3), playlists = listOf(com.heavymoose.listen.queue.Playlist("road", "Road trip", catalog.libraryIds.drop(5).take(4))),
            queue = catalog.libraryIds, current = catalog.libraryIds[2], time = 12.5, shuffle = true, repeat = "all")
        val json = CollectionBackup.create(state, ids, java.time.Instant.parse("2026-12-01T21:00:00Z"))
        val o = JSONObject(json)
        assertEquals("gfv-listening-room-collection", o.getString("format"))
        assertEquals(1, o.getInt("version"))
        assertFalse(o.getJSONObject("collection").has("shuffleOrder"))
        val (merged, summary) = CollectionBackup.merge(json, QueueState(), ids)
        assertEquals(3, summary.addedLikes)
        assertEquals(1, summary.addedPlaylists)
        assertTrue(summary.restoredQueue)
        assertEquals(state.likes, merged.likes)
        assertEquals("all", merged.repeat)
    }

    @Test fun importsBackupProducedByTheWebApp() {
        // Shape produced by listen/library-backup.mjs createLibraryBackup().
        val web = """{"format":"gfv-listening-room-collection","version":1,"exportedAt":"2026-11-30T12:00:00.000Z",
          "collection":{"likes":["knock-knock-merica-01-knock-knock-merica","retired-song"],"playlists":[{"id":"p-1","name":"Car","ids":["heavy-moose-80s-maybe-included-1"]}],
          "queue":[],"recent":[],"current":null,"time":0,"shuffle":false,"repeat":"off","continuous":true,"volume":0.8}}"""
        val existing = QueueState(likes = listOf("heavy-moose-80s-maybe-included-2"))
        val (merged, summary) = CollectionBackup.merge(web, existing, ids)
        assertEquals(listOf("heavy-moose-80s-maybe-included-2", "knock-knock-merica-01-knock-knock-merica"), merged.likes)
        assertEquals(1, summary.skippedUnknownTrackReferences)
        assertTrue(summary.wasMerged)
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsForeignFiles() { CollectionBackup.merge("""{"format":"other","version":1}""", QueueState(), ids) }
}
