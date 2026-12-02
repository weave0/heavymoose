package com.heavymoose.listen

import com.heavymoose.listen.queue.CollectionBackup
import com.heavymoose.listen.queue.Playlist
import com.heavymoose.listen.queue.QueueState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Defect (d): importing a backup on a fresh install must keep the backup's continuous-play choice. */
class CollectionImportTest {
    private val ids = setOf("a", "b", "c", "d")
    private val saved = QueueState(
        queue = listOf("a", "b"), current = "a", likes = listOf("a", "c"),
        playlists = listOf(Playlist("p1", "Road", listOf("b", "d"))),
        continuous = false, shuffle = true, repeat = "all", volume = 0.5,
    )

    @Test fun freshImportAdoptsContinuousAndPlaybackPreferences() {
        val backup = CollectionBackup.create(saved, ids)
        val (merged, summary) = CollectionBackup.merge(backup, QueueState(), ids)
        assertFalse("fresh install, not a merge", summary.wasMerged)
        val adopted = CollectionBackup.adoptImported(QueueState(), merged)
        assertFalse("continuous play preference from the backup", adopted.continuous)
        assertEquals(0.5, adopted.volume, 0.0001)
        assertEquals(listOf("a", "c"), adopted.likes)
        assertEquals(1, adopted.playlists.size)
        // Round trip: exporting again keeps the preference.
        assertTrue(CollectionBackup.create(adopted, ids).contains("\"continuous\": false"))
    }

    @Test fun mergeIntoExistingCollectionKeepsLocalPreferences() {
        val local = QueueState(likes = listOf("b"), continuous = true, volume = 0.9)
        val (merged, summary) = CollectionBackup.merge(CollectionBackup.create(saved, ids), local, ids)
        assertTrue(summary.wasMerged)
        val adopted = CollectionBackup.adoptImported(local, merged)
        assertTrue("an existing collection keeps its own preference", adopted.continuous)
        assertEquals(0.9, adopted.volume, 0.0001)
        assertEquals(setOf("a", "b", "c"), adopted.likes.toSet())
    }
}
