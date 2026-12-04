package com.heavymoose.listen

import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.heavymoose.listen.Harness.log
import com.heavymoose.listen.Harness.main
import com.heavymoose.listen.catalog.CatalogRepository
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Verification 1: every song in the live catalog is discoverable and natively playable (decode + seek). */
@RunWith(AndroidJUnit4::class)
class CatalogPlayabilityTest {

    @Test fun everyLiveCatalogSongPreparesAndSeeksNearItsEnd() {
        val repo = CatalogRepository(Harness.ctx)
        repo.setOverrideForTests(null)
        val catalog = repo.fetch() ?: error("live catalog unavailable: ${repo.lastError}")
        log("live catalog: ${catalog.tracks.size} tracks, ${catalog.playableAlbums.size} playable albums, release ${catalog.release}")
        // 2026-12-03 production: 196 songs / 39 releases, including the app-exclusive Mooseium (18 songs).
        assertTrue("expected the full live catalog (>= 196 songs)", catalog.tracks.size >= 196)
        assertEquals(catalog.tracks.size, catalog.libraryIds.size)
        val mooseium = catalog.albumsById["mooseium"] ?: error("Mooseium missing from the native library")
        assertTrue("Mooseium is marked app-exclusive", mooseium.appExclusive)
        assertEquals("all Mooseium songs playable in the app", 18, catalog.albumTracks("mooseium").size)
        assertTrue("downloads stay off for every song", catalog.tracks.none { it.downloadAllowed })

        val player = main { ExoPlayer.Builder(Harness.ctx).build().apply { volume = 0f } }
        val failures = mutableListOf<String>()
        var totalMs = 0L
        catalog.libraryIds.forEachIndexed { i, id ->
            val t = catalog.tracksById.getValue(id)
            try {
                main { player.setMediaItem(MediaItem.fromUri(t.audioUrl)); player.prepare() }
                Harness.waitUntil("ready $id", 45_000) { player.playbackState == Player.STATE_READY || player.playerError != null }
                main { player.playerError }?.let { throw it }
                val duration = main { player.duration }
                check(duration > 10_000) { "duration $duration" }
                main { player.seekTo(duration - 1_500) }
                // Ready again with media buffered at the end of the file proves an HTTP byte-range seek worked.
                Harness.waitUntil("seek $id", 45_000) {
                    (player.playbackState == Player.STATE_READY && player.bufferedPosition >= duration - 1_000) || player.playerError != null
                }
                main { player.playerError }?.let { throw it }
                totalMs += duration
                log("ok ${i + 1}/${catalog.libraryIds.size} $id ${duration / 1000}s")
            } catch (e: Throwable) {
                failures += "$id: ${e.message}"
                log("FAIL $id: ${e.message}")
            } finally {
                main { player.stop(); player.clearMediaItems() }
            }
        }
        main { player.release() }
        log("total playable duration ${totalMs / 60000} min; failures ${failures.size}")
        assertTrue("Unplayable songs: $failures", failures.isEmpty())
    }
}
