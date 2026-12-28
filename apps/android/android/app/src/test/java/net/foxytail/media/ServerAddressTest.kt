package net.foxytail.media

import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerAddressTest {
    private val origin = "https://media.example"
    private val session = "af10c167-284e-49c3-9fda-b02f1c8fb36a"
    private val root = "$origin/api/v1/playback/sessions/$session/"

    @Test
    fun serverIdentityUsesCanonicalAuthorityAndRejectsCredentials() {
        assertEquals(
            "https://media.example/",
            serverAddress("https://MEDIA.example:443").toString(),
        )
        assertEquals(
            "https://[2001:db8::1]:8443/",
            serverAddress("https://[2001:db8::1]:8443").toString(),
        )
        for (value in
            listOf(
                "http://media.example",
                "https://user:password@media.example",
                "$origin/path",
                "$origin?ticket=secret",
                "$origin#fragment",
                "$origin\\outside",
            )) {
            assertThrows(IllegalArgumentException::class.java) { serverAddress(value) }
        }
    }

    @Test
    fun apiScopeRejectsEncodedTraversalAndOtherServers() {
        assertEquals(
            "/api/v1/items",
            apiAddress("$origin/api/v1/items?query=music", origin).encodedPath,
        )
        assertEquals(
            "/.well-known/media-platform",
            apiAddress("$origin/.well-known/media-platform", null).encodedPath,
        )
        for (value in
            listOf(
                "$origin/api/v1/../../outside",
                "$origin/api/v1/%2e%2e/outside",
                "$origin/api/v1/.%2E/outside",
                "https://other.example/api/v1/items",
                "$origin/api/v1/items#fragment",
            )) {
            assertThrows(IllegalArgumentException::class.java) { apiAddress(value, origin) }
        }
        assertThrows(IllegalArgumentException::class.java) {
            apiAddress("$origin/api/v1/items", null)
        }
        assertThrows(IllegalArgumentException::class.java) {
            apiAddress("$origin/.well-known/media-platform?ticket=secret", null)
        }
    }

    @Test
    fun originalDeliveryCannotReadOtherSessionsOrChangeTickets() {
        val address = PlaybackAddress(origin, "${root}original?ticket=secret")
        assertEquals(session, address.sessionId)
        assertTrue(address.accepts("${root}original?ticket=secret".toHttpUrl()))
        for (value in
            listOf(
                "${root}original?ticket=other",
                "${root}original?ticket=secret&ticket=secret",
                "${root}hls/index.m3u8?ticket=secret",
                "$origin/api/v1/items?ticket=secret",
                "https://other.example${address.source.encodedPath}?ticket=secret",
            )) {
            assertFalse(address.accepts(value.toHttpUrl()))
        }
        for (value in
            listOf(
                "${root}original",
                "${root}original?ticket=",
                "${root}original?ticket=secret&key=extra",
                "$origin/api/v1/items?ticket=secret",
                "https://user:password@media.example${address.source.encodedPath}?ticket=secret",
            )) {
            assertThrows(IllegalArgumentException::class.java) { PlaybackAddress(origin, value) }
        }
    }

    @Test
    fun adaptiveDeliveryContainsEveryManifestAssetWithinItsSession() {
        val address = PlaybackAddress(origin, "${root}hls/index.m3u8?ticket=secret")
        for (asset in
            listOf("index.m3u8", "init.mp4", "segment_000000.m4s", "segment_999999.m4s")) {
            assertTrue(address.accepts("${root}hls/$asset?ticket=secret".toHttpUrl()))
        }
        for (asset in
            listOf(
                "../../original",
                "%2e%2e/original",
                "segment_000000.m4s/extra",
                "unrelated.m4s",
                "%2finit.mp4",
                "segment_00000.m4s",
                "segment_000000.m4s?key=extra",
            )) {
            assertFalse(address.accepts("${root}hls/$asset?ticket=secret".toHttpUrl()))
        }
        assertFalse(address.accepts("${root}hls/init.mp4?ticket=other".toHttpUrl()))
    }

    @Test
    fun seekPreviewsStayWithinTheSessionAndTicket() {
        val address = PlaybackAddress(origin, "${root}hls/index.m3u8?ticket=secret")
        assertEquals("${root}preview.jpg?ticket=secret&at=90", address.preview(90).toString())
        assertTrue(address.accepts(address.preview(90)))
        for (value in
            listOf(
                "${root}preview.jpg?ticket=secret",
                "${root}preview.jpg?ticket=other&at=90",
                "${root}preview.jpg?ticket=secret&at=90&extra=1",
                "${root}original?ticket=secret&at=90",
            )) {
            assertFalse(address.accepts(value.toHttpUrl()))
        }
    }

    @Test
    fun selectedCaptionsShareTheExactVideoOriginSessionAndTicket() {
        for (source in listOf("original", "hls/index.m3u8")) {
            val address =
                PlaybackAddress(
                    origin,
                    "$root$source?ticket=secret",
                    "${root}subtitles.vtt?ticket=secret",
                )
            assertTrue(address.accepts("${root}subtitles.vtt?ticket=secret".toHttpUrl()))
            assertFalse(address.accepts("${root}subtitles.vtt?ticket=other".toHttpUrl()))
            assertFalse(address.accepts("${root}subtitles.vtt?ticket=secret&extra=1".toHttpUrl()))
            assertFalse(
                PlaybackAddress(origin, "$root$source?ticket=secret")
                    .accepts("${root}subtitles.vtt?ticket=secret".toHttpUrl())
            )
        }
        for (value in
            listOf(
                "${root}subtitles.vtt?ticket=other",
                "${root}subtitles.vtt?ticket=secret&ticket=secret",
                "${root}hls/subtitles.vtt?ticket=secret",
                "${root}subtitles.vtt?ticket=secret#fragment",
                "https://other.example/api/v1/playback/sessions/$session/subtitles.vtt?ticket=secret",
                "${origin}/api/v1/playback/sessions/bf10c167-284e-49c3-9fda-b02f1c8fb36a/subtitles.vtt?ticket=secret",
            )) {
            assertThrows(IllegalArgumentException::class.java) {
                PlaybackAddress(origin, "${root}original?ticket=secret", value)
            }
        }
    }
}
