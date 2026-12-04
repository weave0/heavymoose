package com.heavymoose.listen

import androidx.media3.session.MediaBrowser
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.heavymoose.listen.Harness.log
import com.heavymoose.listen.Harness.main
import com.heavymoose.listen.catalog.CatalogRepository
import com.heavymoose.listen.playback.PlaybackService
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.net.URI
import java.net.URL

/**
 * Verification 10: a catalog that gains an album reaches a running whole-library shuffle without a
 * new APK, without interrupting the current song, and the new songs land in the unplayed part of
 * the no-repeat cycle. Uses the live catalog, served from a local fixture server with one album
 * held back (debug builds only; audio URLs still point at listen.heavymoose.com).
 */
@RunWith(AndroidJUnit4::class)
class CatalogMigrationTest {
    private lateinit var browser: MediaBrowser
    private lateinit var server: MockWebServer
    @Volatile private var body = ""

    @Before fun setUp() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest) = MockResponse().setHeader("Content-Type", "application/json").setBody(body)
        }
        server.start()
        browser = Harness.connect(); Harness.reset(browser)
    }

    @After fun tearDown() {
        CatalogRepository(Harness.ctx).setOverrideForTests(null)
        Harness.command(browser, PlaybackService.CMD_REFRESH)
        Harness.reset(browser); main { browser.release() }
        server.shutdown()
    }

    private fun absolute(json: JSONObject): JSONObject {
        val base = URI("https://listen.heavymoose.com/catalog.json")
        fun fix(o: JSONObject, key: String) { if (o.has(key)) o.put(key, base.resolve(o.getString(key)).toString()) }
        for (k in listOf("artists", "albums", "tracks")) json.getJSONArray(k).let { a -> for (i in 0 until a.length()) a.getJSONObject(i).also { fix(it, "src"); fix(it, "cover"); fix(it, "image") } }
        return json
    }

    @Test fun newAlbumJoinsRunningShuffleWithoutNewApk() {
        Harness.requireTestHooks()
        val live = URL("https://listen.heavymoose.com/catalog.json").readText()
        val full = absolute(JSONObject(live))
        val held = "word"
        val older = JSONObject(full.toString())
        val tracks = older.getJSONArray("tracks")
        val kept = JSONArray(); var heldCount = 0
        for (i in 0 until tracks.length()) tracks.getJSONObject(i).let { if (it.getString("albumId") == held) heldCount++ else kept.put(it) }
        older.put("tracks", kept)
        val fullCount = full.getJSONArray("tracks").length()

        body = older.toString()
        CatalogRepository(Harness.ctx).setOverrideForTests(server.url("/catalog.json").toString())
        Harness.command(browser, PlaybackService.CMD_REFRESH)
        val end = System.currentTimeMillis() + 30_000
        while (Harness.command(browser, PlaybackService.CMD_STATUS).extras.getInt("tracks") != fullCount - heldCount) {
            check(System.currentTimeMillis() < end) { "older catalog was not applied" }
            Thread.sleep(250)
        }
        Harness.mark("migrate")
        Harness.startShuffleAll(browser)
        assertEquals(fullCount - heldCount, main { browser.mediaItemCount })
        val playing = main { browser.currentMediaItem!!.mediaId }

        body = full.toString()
        Harness.command(browser, PlaybackService.CMD_REFRESH)
        Harness.waitUntil("new album joined the running queue", 30_000) { browser.mediaItemCount == fullCount }
        assertEquals("current song not interrupted", playing, main { browser.currentMediaItem!!.mediaId })
        assertTrue(main { browser.isPlaying })

        val order = main { Harness.shuffledOrder(browser.currentTimeline) }
        val pos = order.indexOf(main { browser.currentMediaItemIndex })
        val upcoming = order.drop(pos + 1).map { i -> main { browser.getMediaItemAt(i).mediaId } }.toSet()
        val newIds = full.getJSONArray("tracks").let { a -> (0 until a.length()).map { a.getJSONObject(it) }.filter { it.getString("albumId") == held }.map { it.getString("id") } }
        assertEquals(fullCount, order.toSet().size)
        assertTrue("every new song is still to come in this cycle", upcoming.containsAll(newIds))
        log("migration: ${fullCount - heldCount} -> $fullCount; ${newIds.size} new songs all in the unplayed remainder; current $playing kept")
        assertTrue(Harness.eventsSince("migrate", "catalog_applied").any { it.optInt("added") == heldCount })
    }
}
