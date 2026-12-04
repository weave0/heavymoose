package com.heavymoose.listen

import android.app.Activity
import android.view.View
import android.view.ViewGroup
import android.widget.ListView
import com.heavymoose.listen.catalog.CatalogRepository
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okio.Buffer
import org.json.JSONArray
import org.json.JSONObject
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.Collections
import kotlin.concurrent.thread
import java.net.URI
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * A local stand-in for listen.heavymoose.com on 127.0.0.1 (test builds only). It serves a catalog
 * built from the LIVE catalog and, optionally, proxies recordings: each requested recording is fetched
 * from production at test time into memory and served with HTTP range support, optionally throttled.
 * Nothing is written to the repository or to disk.
 */
class FixtureServer(private val port: Int = 0) {
    @Volatile var catalogBody = ""
    @Volatile var throttleBytesPerSecond = 0L
    private val audio = ConcurrentHashMap<String, ByteArray>()
    private val origins = ConcurrentHashMap<String, String>()
    private var server = MockWebServer()
    var boundPort = 0; private set

    private var relay: TcpRelay? = null

    fun start(): FixtureServer {
        server = MockWebServer()
        server.dispatcher = dispatcher
        server.start(InetAddress.getByName("127.0.0.1"), port)
        relay = TcpRelay(server.port)
        boundPort = relay!!.port
        return this
    }

    /** Dead zone: drops every open connection mid-transfer and refuses new ones until [restore]. */
    fun cut() = relay?.cut()

    /** The network is back (same address, so the player's URLs stay valid). */
    fun restore() = relay?.restore()

    fun shutdown() { relay?.close(); runCatching { server.shutdown() } }

    val base get() = "http://127.0.0.1:$boundPort"
    val catalogUrl get() = "$base/catalog.json"

    /** Rewrites the live catalog so recordings stream through this server (covers stay on production). */
    fun proxied(live: JSONObject): JSONObject {
        val out = JSONObject(live.toString())
        val tracks = out.getJSONArray("tracks")
        for (i in 0 until tracks.length()) {
            val t = tracks.getJSONObject(i)
            val id = t.getString("id")
            origins[id] = t.getString("src")
            t.put("src", "$base/audio/$id.mp3")
        }
        return out
    }

    fun audioRequests(): Int = requests
    @Volatile private var requests = 0

    private val dispatcher = object : Dispatcher() {
        override fun dispatch(request: RecordedRequest): MockResponse {
            val path = request.path ?: "/"
            if (path.startsWith("/catalog.json")) return MockResponse().setHeader("Content-Type", "application/json").setBody(catalogBody)
            if (!path.startsWith("/audio/")) return MockResponse().setResponseCode(404)
            requests++
            val id = path.removePrefix("/audio/").removeSuffix(".mp3")
            val src = origins[id] ?: return MockResponse().setResponseCode(404)
            val bytes = audio.getOrPut(id) { URL(src).readBytes() }
            val range = request.getHeader("Range")?.removePrefix("bytes=")?.split("-")
            val from = range?.getOrNull(0)?.toLongOrNull() ?: 0L
            val to = range?.getOrNull(1)?.toLongOrNull()?.coerceAtMost(bytes.size - 1L) ?: (bytes.size - 1L)
            val body = Buffer().write(bytes, from.toInt(), (to - from + 1).toInt())
            val r = MockResponse().setHeader("Content-Type", "audio/mpeg").setHeader("Accept-Ranges", "bytes").setBody(body)
            if (range != null) r.setResponseCode(206).setHeader("Content-Range", "bytes $from-$to/${bytes.size}")
            val bps = throttleBytesPerSecond
            if (bps > 0) r.throttleBody(bps / 4, 250, TimeUnit.MILLISECONDS)
            return r
        }
    }

    companion object {
        const val LIVE = "https://listen.heavymoose.com/catalog.json"

        /** The live catalog with every relative URL made absolute against production. */
        fun liveCatalog(): JSONObject {
            val json = JSONObject(URL(LIVE).readText())
            val base = URI(LIVE)
            fun fix(o: JSONObject, key: String) { if (o.has(key) && !o.isNull(key)) o.put(key, base.resolve(o.getString(key)).toString()) }
            for (k in listOf("artists", "albums", "tracks")) json.optJSONArray(k)?.let { a ->
                for (i in 0 until a.length()) a.getJSONObject(i).also { fix(it, "src"); fix(it, "cover"); fix(it, "image") }
            }
            return json
        }

        fun withoutAlbum(full: JSONObject, albumId: String): JSONObject {
            val out = JSONObject(full.toString())
            val kept = JSONArray()
            val tracks = out.getJSONArray("tracks")
            for (i in 0 until tracks.length()) tracks.getJSONObject(i).let { if (it.getString("albumId") != albumId) kept.put(it) }
            return out.put("tracks", kept)
        }

        fun useCatalog(url: String?) = CatalogRepository(Harness.ctx).setOverrideForTests(url)

        fun albumListCount(a: Activity): Int {
            fun find(v: View): ListView? = when (v) {
                is ListView -> v
                is ViewGroup -> (0 until v.childCount).firstNotNullOfOrNull { find(v.getChildAt(it)) }
                else -> null
            }
            return find(a.window.decorView)?.adapter?.count ?: -1
        }
    }
}

/** A loopback TCP relay in front of the fixture server, so a dead zone can be simulated (and ended) on one port. */
class TcpRelay(private val targetPort: Int) {
    private val listener = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    val port: Int get() = listener.localPort
    @Volatile private var dead = false
    private val open = Collections.synchronizedSet(HashSet<Socket>())

    init {
        thread(isDaemon = true, name = "hm-relay") {
            while (!listener.isClosed) {
                val client = try { listener.accept() } catch (_: Exception) { break }
                if (dead) { runCatching { client.close() }; continue }
                val upstream = try { Socket("127.0.0.1", targetPort) } catch (_: Exception) { runCatching { client.close() }; continue }
                open += client; open += upstream
                pipe(client, upstream); pipe(upstream, client)
            }
        }
    }

    private fun pipe(from: Socket, to: Socket) = thread(isDaemon = true) {
        try {
            val buf = ByteArray(16 * 1024)
            val input = from.getInputStream(); val output = to.getOutputStream()
            while (true) { val n = input.read(buf); if (n < 0) break; output.write(buf, 0, n); output.flush() }
        } catch (_: Exception) {
        } finally {
            runCatching { from.close() }; runCatching { to.close() }; open -= from; open -= to
        }
    }

    fun cut() { dead = true; synchronized(open) { open.toList() }.forEach { runCatching { it.close() } } }
    fun restore() { dead = false }
    fun close() { runCatching { listener.close() }; cut() }
}
