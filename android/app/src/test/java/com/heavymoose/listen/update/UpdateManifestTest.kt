package com.heavymoose.listen.update

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class UpdateManifestTest {
    private val sha = "65b9b7543adb2d8476318f9ebbfbe49cd12ac6c6c734f61941361e7c5e6eab47"
    private val signer = "80551ec833c9215dd746e846c1f64899a1047d8e3eada67709d96a45e474b92c"
    private val prod = UpdateManifest.PRODUCTION_MANIFEST

    private fun json(url: String = "heavymoose-listening-room-0.2.3-test.apk", vc: Long = 6, extra: String = "") =
        """{"schema":1,"packageName":"com.heavymoose.listen","versionCode":$vc,"versionName":"0.2.3-test","url":"$url",
           "sha256":"$sha","size":5051149,"signerSha256":"$signer","minSdk":26$extra}"""

    @Test fun relativeUrlResolvesNextToTheManifest() {
        val m = UpdateManifest.parse(json(), prod)
        assertEquals("https://listen.heavymoose.com/android/heavymoose-listening-room-0.2.3-test.apk", m.url)
        assertEquals(6L, m.versionCode)
    }

    @Test fun signerWithColonsAndUppercaseIsNormalised() {
        val colon = signer.uppercase().chunked(2).joinToString(":")
        val m = UpdateManifest.parse(json().replace(signer, colon), prod)
        assertEquals(signer, m.signerSha256)
    }

    @Test fun apkHostsAreAllowListed() {
        assertTrue(UpdateManifest.apkUrlAllowed("https://listen.heavymoose.com/android/a.apk", prod))
        assertTrue(UpdateManifest.apkUrlAllowed("https://github.com/weave0/heavymoose/releases/download/android-v0.2.3/a.apk", prod))
        assertFalse(UpdateManifest.apkUrlAllowed("http://listen.heavymoose.com/android/a.apk", prod))
        assertFalse(UpdateManifest.apkUrlAllowed("https://heavymoose.com/android/a.apk", prod))
        assertFalse(UpdateManifest.apkUrlAllowed("https://listen.heavymoose.com.evil.example/android/a.apk", prod))
        assertFalse(UpdateManifest.apkUrlAllowed("https://listen.heavymoose.com/other/a.apk", prod))
        assertFalse(UpdateManifest.apkUrlAllowed("https://listen.heavymoose.com/android/a.zip", prod))
        assertFalse(UpdateManifest.apkUrlAllowed("https://github.com/someone/heavymoose/releases/download/x/a.apk", prod))
        assertFalse(UpdateManifest.apkUrlAllowed("https://user@listen.heavymoose.com/android/a.apk", prod))
        // Loopback only when the manifest itself is a loopback test server.
        assertFalse(UpdateManifest.apkUrlAllowed("http://127.0.0.1:8765/android/a.apk", prod, allowLoopback = true))
        assertTrue(UpdateManifest.apkUrlAllowed("http://127.0.0.1:8765/android/a.apk", "http://127.0.0.1:8765/android/latest.json", allowLoopback = true))
        // A public (hook-free) build never accepts loopback, even from a loopback manifest.
        assertFalse(UpdateManifest.apkUrlAllowed("http://127.0.0.1:8765/android/a.apk", "http://127.0.0.1:8765/android/latest.json", allowLoopback = false))
        assertTrue(UpdateManifest.apkUrlAllowed("https://listen.heavymoose.com/android/a.apk", prod, allowLoopback = false))
    }

    @Test fun badManifestsAreRejected() {
        for ((name, body) in listOf(
            "not json" to "<html>",
            "schema" to json().replace("\"schema\":1", "\"schema\":2"),
            "sha" to json().replace(sha, "abc"),
            "signer" to json().replace(signer, "zz"),
            "host" to json(url = "https://evil.example/a.apk"),
            "size" to json().replace("5051149", "0"),
            "version" to json(vc = 0),
        )) {
            try { UpdateManifest.parse(body, prod); fail("accepted $name") } catch (_: IllegalArgumentException) {}
        }
    }

    @Test fun policyNeedsSamePackageSignerAndHigherVersion() {
        val m = UpdateManifest.parse(json(), prod)
        assertTrue(UpdatePolicy.evaluate(m, "com.heavymoose.listen", 5, setOf(signer), 35) is UpdateCheck.Available)
        assertTrue(UpdatePolicy.evaluate(m, "com.heavymoose.listen", 6, setOf(signer), 35) is UpdateCheck.UpToDate)
        assertTrue(UpdatePolicy.evaluate(m, "com.heavymoose.listen", 5, setOf("00".repeat(32)), 35) is UpdateCheck.Rejected)
        assertTrue(UpdatePolicy.evaluate(m, "com.other", 5, setOf(signer), 35) is UpdateCheck.Rejected)
    }

    @Test fun checksAtMostDaily() {
        val day = UpdatePolicy.CHECK_INTERVAL_MS
        assertTrue(UpdatePolicy.due(0, 1000))
        assertFalse(UpdatePolicy.due(1000, 1000 + day - 1))
        assertTrue(UpdatePolicy.due(1000, 1000 + day))
        assertTrue(UpdatePolicy.due(5000, 1000)) // clock moved backwards
    }
}
