package net.foxytail.media

import android.app.Application
import java.io.IOException
import java.io.InterruptedIOException
import java.time.Duration
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowSystemClock

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class PlaybackReadinessTest {
    private val url = "https://127.0.0.1/api/v1/playback/sessions/fixture/stream".toHttpUrl()

    @Test
    fun transientTimeoutAndPendingResponsesRecoverThroughTheSameScopedRequest() {
        var attempts = 0
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            attempts++
            assertEquals(url, chain.request().url)
            assertEquals("HEAD", chain.request().method)
            if (attempts == 1) throw InterruptedIOException("timeout")
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                .code(if (attempts == 2) 503 else 200).message("Fixture")
                .body(byteArrayOf().toResponseBody()).build()
        }.build()
        waitForPlaybackAsset(client, url) { false }
        assertEquals(3, attempts)
    }

    @Test
    fun cancellationDuringATimeoutCannotIssueAnotherRequest() {
        var stopped = false
        var attempts = 0
        val client = OkHttpClient.Builder().addInterceptor {
            attempts++
            stopped = true
            throw InterruptedIOException("timeout")
        }.build()
        val error = assertThrows(PlaybackApiError::class.java) {
            waitForPlaybackAsset(client, url) { stopped }
        }
        assertEquals("playback_stopped", error.message)
        assertEquals(1, attempts)
    }

    @Test
    fun timeoutsStillRespectThePreparationDeadlineAndOmitTransportDetails() {
        var attempts = 0
        val client = OkHttpClient.Builder().addInterceptor {
            attempts++
            ShadowSystemClock.advanceBy(Duration.ofSeconds(61))
            throw InterruptedIOException("private transport detail")
        }.build()
        val error = assertThrows(PlaybackApiError::class.java) {
            waitForPlaybackAsset(client, url) { false }
        }
        assertEquals("playback_preparation_failed", error.message)
        assertEquals(1, attempts)
    }

    @Test
    fun authorizationRedirectsAndOriginFailuresCannotEnterTimeoutRecovery() {
        for (status in listOf(401, 403, 302)) {
            var attempts = 0
            val client = OkHttpClient.Builder().addInterceptor { chain ->
                attempts++
                Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                    .code(status).message("Fixture").body(byteArrayOf().toResponseBody()).build()
            }.build()
            val error = assertThrows(PlaybackApiError::class.java) {
                waitForPlaybackAsset(client, url) { false }
            }
            assertEquals("playback_unavailable", error.message)
            assertEquals(1, attempts)
        }
        var attempts = 0
        val client = OkHttpClient.Builder().addInterceptor {
            attempts++
            throw IOException("Playback URL rejected")
        }.build()
        assertThrows(IOException::class.java) { waitForPlaybackAsset(client, url) { false } }
        assertEquals(1, attempts)
    }
}
