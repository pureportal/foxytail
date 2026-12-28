package net.foxytail.media

import android.app.Application
import android.net.Uri
import androidx.media3.common.C
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.LoadingInfo
import androidx.media3.exoplayer.source.SequenceableLoader
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.atomic.AtomicReference
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class PendingSubtitleTest {
    private val spec = DataSpec(Uri.parse("https://127.0.0.1/subtitles.vtt"))

    private fun source(retryMillis: Long, respond: () -> Int): PendingSubtitleDataSource {
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                .code(respond()).message("Fixture").body("WEBVTT\n".toResponseBody()).build()
        }.build()
        return PendingSubtitleDataSource(OkHttpDataSource.Factory(client).createDataSource(), retryMillis)
    }

    @Test
    fun opensAtOnceAndReadsWhenTheServerHasPreparedTheText() {
        var requests = 0
        val source = source(1) { if (++requests < 3) 503 else 200 }
        assertEquals(C.LENGTH_UNSET.toLong(), source.open(spec))
        assertEquals(0, requests)
        val buffer = ByteArray(64)
        assertEquals("WEBVTT\n", String(buffer, 0, source.read(buffer, 0, buffer.size)))
        assertEquals(3, requests)
        source.close()
    }

    @Test
    fun leavingThePlayerEndsTheWait() {
        val requested = CountDownLatch(1)
        val source = source(60_000) { requested.countDown(); 503 }
        source.open(spec)
        val failure = AtomicReference<Throwable>()
        val loading = Thread {
            failure.set(runCatching { source.read(ByteArray(8), 0, 8) }.exceptionOrNull())
        }
        loading.start()
        requested.await()
        loading.interrupt()
        loading.join(10_000)
        assertFalse(loading.isAlive)
        assertTrue(failure.get() is IOException)
    }

    @Test
    fun pendingTextDoesNotHoldBackTheVideo() {
        class Loader(var position: Long, val advances: Boolean) : SequenceableLoader {
            override fun getBufferedPositionUs() = position
            override fun getNextLoadPositionUs() = position
            override fun continueLoading(loadingInfo: LoadingInfo): Boolean {
                if (advances) position += 6_000_000
                return false
            }
            override fun isLoading() = true
            override fun reevaluateBuffer(positionUs: Long) = Unit
        }
        val video = Loader(0, true)
        val text = Loader(0, false)
        val combined = IndependentSubtitleLoading.create(
            listOf(video, text),
            listOf(listOf(C.TRACK_TYPE_VIDEO, C.TRACK_TYPE_AUDIO), listOf(C.TRACK_TYPE_TEXT)),
        )
        val info = LoadingInfo.Builder().setPlaybackPositionUs(0).setPlaybackSpeed(1f).build()
        repeat(4) { combined.continueLoading(info) }
        assertEquals(24_000_000, video.position)
        assertEquals(24_000_000, combined.bufferedPositionUs)
    }
}
