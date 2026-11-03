package net.foxytail.media

import android.app.Application
import java.io.IOException
import java.net.ServerSocket
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class PlaybackRequestScopeTest {
    @Test
    fun cancellationInterruptsARealBlockedReadWithoutCancellingOtherScopes() {
        ServerSocket(0).use { server ->
            val workers = Executors.newFixedThreadPool(2)
            val received = CountDownLatch(1)
            val release = CountDownLatch(1)
            val scope = PlaybackRequestScope()
            val client = OkHttpClient()
            val address = "http://127.0.0.1:${server.localPort}/blocked".toHttpUrl()
            val peer = workers.submit {
                server.accept().use { socket ->
                    socket.getInputStream().bufferedReader().readLine()
                    received.countDown()
                    release.await(5, TimeUnit.SECONDS)
                }
            }
            val request = workers.submit {
                assertThrows(IOException::class.java) {
                    waitForPlaybackAsset(client, address, scope) { false }
                }
            }
            try {
                assertTrue(received.await(5, TimeUnit.SECONDS))
                scope.cancel()
                request.get(2, TimeUnit.SECONDS)
                val separate = PlaybackRequestScope()
                val call = client.newCall(Request.Builder().url(address).build())
                separate.register(call)
                assertFalse(call.isCanceled())
                separate.release(call)
                separate.cancel()
                assertFalse(call.isCanceled())
                assertThrows(PlaybackApiError::class.java) { scope.register(call) }
            } finally {
                scope.cancel()
                release.countDown()
                peer.get(2, TimeUnit.SECONDS)
                workers.shutdownNow()
            }
        }
    }

    @Test
    fun aCancelledApiOperationCannotIssueAnotherRequest() {
        var calls = 0
        val client =
            OkHttpClient.Builder()
                .addInterceptor {
                    calls++
                    throw IOException("Unexpected request")
                }
                .build()
        val id = "00000000-0000-4000-8000-000000000001"
        val api = PlaybackApi("https://media.test", "Bearer fixture", id, id, id, client)
        val scope = PlaybackRequestScope()
        scope.cancel()
        val error = assertThrows(PlaybackApiError::class.java) { api.verify(scope) }
        assertEquals("playback_stopped", error.code)
        assertEquals(0, calls)
    }
}
