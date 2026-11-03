package net.foxytail.media

import android.os.SystemClock
import java.io.InterruptedIOException
import java.util.concurrent.TimeUnit
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request

internal fun waitForPlaybackAsset(
    http: OkHttpClient,
    url: HttpUrl,
    scope: PlaybackRequestScope? = null,
    stopped: () -> Boolean,
) {
    val deadline = SystemClock.elapsedRealtime() + 60000
    while (SystemClock.elapsedRealtime() < deadline) {
        if (stopped()) throw PlaybackApiError("playback_stopped")
        scope?.check()
        val remaining = deadline - SystemClock.elapsedRealtime()
        if (remaining <= 0) break
        val call = http.newCall(Request.Builder().url(url).head().build())
        call.timeout().timeout(minOf(remaining, 2000), TimeUnit.MILLISECONDS)
        scope?.register(call)
        try {
            call.execute().use { response ->
                scope?.check()
                if (response.isSuccessful && response.code != 202) return
                if (response.code !in listOf(202, 503))
                    throw PlaybackApiError("playback_unavailable")
            }
        } catch (_: InterruptedIOException) {
            if (stopped() || Thread.currentThread().isInterrupted)
                throw PlaybackApiError("playback_stopped")
        } finally {
            scope?.release(call)
        }
        val pause = minOf(500, deadline - SystemClock.elapsedRealtime())
        if (pause > 0) Thread.sleep(pause)
    }
    throw PlaybackApiError("playback_preparation_failed")
}
