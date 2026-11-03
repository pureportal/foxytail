package net.foxytail.media

import android.os.Handler
import android.os.Looper
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executors

internal class MusicPreparation(private val sessions: MusicSessions) {
    private val main = Handler(Looper.getMainLooper())
    private val work = Executors.newSingleThreadExecutor()
    private var scope: PlaybackRequestScope? = null
    private var closed = false
    val pending: Boolean
        get() = scope != null

    fun prepare(queue: MusicQueueState, position: Int, ready: (Result<MusicTrack>) -> Unit) {
        check(!closed)
        cancel()
        val operation = PlaybackRequestScope()
        scope = operation
        work.execute {
            val result = runCatching { sessions.prepare(queue, position, operation) }
            main.post {
                if (closed || scope !== operation) {
                    result.getOrNull()?.let { retire(it.sessionId) }
                    return@post
                }
                scope = null
                ready(result)
            }
        }
    }

    fun cancel() {
        scope?.cancel()
        scope = null
    }

    @Synchronized
    fun retire(sessionId: String) {
        if (!closed) work.execute { sessions.cancel(sessionId) }
    }

    @Synchronized
    fun close(): CompletableFuture<Void> {
        if (closed) return completion
        closed = true
        cancel()
        work.execute { completion.complete(null) }
        work.shutdown()
        return completion
    }

    private val completion = CompletableFuture<Void>()
}
