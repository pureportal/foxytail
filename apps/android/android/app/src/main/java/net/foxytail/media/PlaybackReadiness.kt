package net.foxytail.media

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
    while (true) {
        if (stopped()) throw PlaybackApiError("playback_stopped")
        scope?.check()
        val call = http.newCall(Request.Builder().url(url).head().build())
        call.timeout().timeout(2000, TimeUnit.MILLISECONDS)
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
        Thread.sleep(500)
    }
}
