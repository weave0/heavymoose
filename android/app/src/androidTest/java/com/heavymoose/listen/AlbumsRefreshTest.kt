package com.heavymoose.listen

import androidx.media3.session.MediaBrowser
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.heavymoose.listen.Harness.main
import com.heavymoose.listen.playback.PlaybackService
import com.heavymoose.listen.ui.MainActivity
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** Defect (c): the phone's Albums list must follow catalog changes while the screen is open. */
@RunWith(AndroidJUnit4::class)
class AlbumsRefreshTest {
    private lateinit var browser: MediaBrowser
    private val server = FixtureServer()

    @Before fun setUp() { Harness.screenOn(); server.start(); browser = Harness.connect() }
    @After fun tearDown() {
        FixtureServer.useCatalog(null)
        Harness.command(browser, PlaybackService.CMD_REFRESH)
        Thread.sleep(3_000)
        main { browser.release() }
        server.shutdown()
    }

    private fun albumsShown(sc: ActivityScenario<MainActivity>): Int { var n = -1; sc.onActivity { n = FixtureServer.albumListCount(it) }; return n }

    @Test fun albumListUpdatesWhenANewAlbumIsPublished() {
        Harness.requireTestHooks()
        val full = FixtureServer.liveCatalog()
        val older = FixtureServer.withoutAlbum(full, "word")
        server.catalogBody = older.toString()
        FixtureServer.useCatalog(server.catalogUrl)
        Harness.command(browser, PlaybackService.CMD_REFRESH)
        Harness.poll("older catalog applied") { Harness.command(browser, PlaybackService.CMD_STATUS).extras.getInt("tracks") == older.getJSONArray("tracks").length() }
        val olderAlbums = Harness.command(browser, PlaybackService.CMD_STATUS).extras.getInt("albums")

        ActivityScenario.launch(MainActivity::class.java).use { sc ->
            Harness.poll("albums shown") { albumsShown(sc) == olderAlbums }
            server.catalogBody = full.toString()
            Harness.command(browser, PlaybackService.CMD_REFRESH)
            Harness.poll("service adopted the new album") { Harness.command(browser, PlaybackService.CMD_STATUS).extras.getInt("albums") == olderAlbums + 1 }
            Harness.poll("phone Albums list shows the new album without reopening", 10_000) { albumsShown(sc) == olderAlbums + 1 }
            assertEquals(olderAlbums + 1, albumsShown(sc))
        }
    }
}
