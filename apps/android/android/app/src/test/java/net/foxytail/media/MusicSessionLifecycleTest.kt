package net.foxytail.media

import android.app.Application
import java.io.File
import java.io.IOException
import java.net.ServerSocket
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.ResponseBody
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import okio.ForwardingSource
import okio.buffer
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class MusicSessionLifecycleTest {
    @Test
    fun tracksCarryTheirCoverAndPlayWithoutOne() {
        ArtworkCache.install(File(RuntimeEnvironment.getApplication().cacheDir, "music-covers"))
        val jpeg = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 1, 2)
        MusicControllerFixture().use { fixture ->
            fixture.artwork =
                JSONObject()
                    .put("kind", "release")
                    .put("id", UUID.randomUUID().toString())
                    .put("fingerprint", "a".repeat(64))
            val coverless = fixture.sessions.prepare(fixture.queue, 0)
            assertNull(coverless.item.mediaMetadata.artworkUri)
            fixture.responseBody = { route, text ->
                if (route.startsWith("/api/v1/artwork/"))
                    jpeg.toResponseBody("image/jpeg".toMediaType())
                else text.toResponseBody()
            }
            val covered = fixture.sessions.prepare(fixture.queue, 1)
            val cover = requireNotNull(covered.item.mediaMetadata.artworkUri?.path)
            assertArrayEquals(jpeg, File(cover).readBytes())
        }
    }

    @Test
    fun cancellingPreparationMustDrainAnAlreadyIssuedCreationReceipt() {
        MusicControllerFixture().use { fixture ->
            val created = CountDownLatch(1)
            val release = CountDownLatch(1)
            val scope = PlaybackRequestScope()
            val work = Executors.newSingleThreadExecutor()
            fixture.responseBody = { route, text ->
                if (route == "/api/v1/playback-sessions") {
                    created.countDown()
                    check(release.await(5, TimeUnit.SECONDS))
                }
                text.toResponseBody()
            }
            try {
                val preparation = work.submit { fixture.sessions.prepare(fixture.queue, 0, scope) }
                assertTrue(created.await(5, TimeUnit.SECONDS))
                scope.cancel()
                release.countDown()
                assertThrows(ExecutionException::class.java) {
                    preparation.get(2, TimeUnit.SECONDS)
                }
                assertTrue(
                    "An issued creation receipt was lost after cancellation",
                    fixture.sessionItems.isEmpty(),
                )
                assertEquals(1, fixture.cancelled.size)
            } finally {
                release.countDown()
                work.shutdownNow()
            }
        }
    }

    @Test
    fun closeWaitsForALateCreateReceiptAndCancelsItsRegisteredSession() {
        MusicControllerFixture().use { fixture ->
            val bodyReady = CountDownLatch(1)
            val release = CountDownLatch(1)
            val scope = PlaybackRequestScope()
            val work = Executors.newFixedThreadPool(2)
            fixture.responseBody = { route, text ->
                object : ResponseBody() {
                    private val content =
                        object : ForwardingSource(Buffer().writeUtf8(text)) {
                                override fun read(sink: Buffer, byteCount: Long): Long {
                                    val count = super.read(sink, byteCount)
                                    if (count == -1L && route == "/api/v1/playback-sessions") {
                                        bodyReady.countDown()
                                        check(release.await(5, TimeUnit.SECONDS))
                                    }
                                    return count
                                }
                            }
                            .buffer()

                    override fun contentType() = null

                    override fun contentLength() = -1L

                    override fun source() = content
                }
            }
            try {
                val preparation = work.submit { fixture.sessions.prepare(fixture.queue, 0, scope) }
                assertTrue(bodyReady.await(5, TimeUnit.SECONDS))
                val closing = work.submit<Boolean> { fixture.sessions.close() }
                fixture.await("Close did not cancel preparation") {
                    runCatching { scope.check() }.isFailure
                }
                assertFalse("Close acknowledged before the receipt was registered", closing.isDone)
                release.countDown()
                assertThrows(ExecutionException::class.java) {
                    preparation.get(2, TimeUnit.SECONDS)
                }
                assertTrue(closing.get(2, TimeUnit.SECONDS))
                assertTrue(fixture.sessionItems.isEmpty())
                assertEquals(1, fixture.cancelled.size)
            } finally {
                release.countDown()
                work.shutdownNow()
            }
        }
    }

    @Test
    fun haltCancelsAnUnscopedRenewalBeforeItCanBlockDeletion() {
        MusicControllerFixture().use { fixture ->
            fixture.sessions.prepare(fixture.queue, 0)
            val barrier = MusicRequestBarrier()
            val work = Executors.newFixedThreadPool(2)
            fixture.beforeApi = { chain ->
                if (chain.request().url.encodedPath.endsWith("/renew")) barrier.block(chain)
            }
            try {
                val renewal = work.submit {
                    assertThrows(IOException::class.java) { fixture.sessions.renew() }
                }
                assertTrue(barrier.entered.await(5, TimeUnit.SECONDS))
                val closing = work.submit<Boolean> { fixture.sessions.close() }
                assertTrue(closing.get(2, TimeUnit.SECONDS))
                renewal.get(2, TimeUnit.SECONDS)
                assertEquals(0L, barrier.cancelled.count)
                assertTrue(fixture.sessionItems.isEmpty())
            } finally {
                barrier.released.countDown()
                work.shutdownNow()
            }
        }
    }

    @Test
    fun haltingMusicCannotCancelARequestUsingItsSharedTransport() {
        MusicControllerFixture().use { fixture ->
            ServerSocket(0).use { server ->
                val received = CountDownLatch(1)
                val release = CountDownLatch(1)
                val work = Executors.newFixedThreadPool(2)
                val transport = OkHttpClient()
                val call =
                    transport.newCall(
                        Request.Builder()
                            .url("http://127.0.0.1:${server.localPort}/independent")
                            .build()
                    )
                val sessions = MusicSessions(fixture.api, JSONObject(), transport)
                val peer = work.submit {
                    server.accept().use { socket ->
                        socket.getInputStream().bufferedReader().readLine()
                        received.countDown()
                        check(release.await(5, TimeUnit.SECONDS))
                        socket.getOutputStream().apply {
                            write(
                                "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nOK"
                                    .toByteArray()
                            )
                            flush()
                        }
                    }
                }
                val response =
                    work.submit<String> { call.execute().use { requireNotNull(it.body).string() } }
                try {
                    assertTrue(received.await(5, TimeUnit.SECONDS))
                    sessions.halt()
                    assertFalse("Music cancelled an unrelated active request", call.isCanceled())
                    release.countDown()
                    assertEquals("OK", response.get(2, TimeUnit.SECONDS))
                } finally {
                    release.countDown()
                    sessions.close()
                    peer.get(2, TimeUnit.SECONDS)
                    work.shutdownNow()
                }
            }
        }
    }
}
