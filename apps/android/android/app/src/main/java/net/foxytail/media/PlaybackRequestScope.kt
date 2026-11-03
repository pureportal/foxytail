package net.foxytail.media

import okhttp3.Call

internal class PlaybackRequestScope {
    private val calls = mutableSetOf<Call>()
    @Volatile private var cancelled = false

    fun check() {
        if (cancelled || Thread.currentThread().isInterrupted)
            throw PlaybackApiError("playback_stopped")
    }

    fun register(call: Call) {
        synchronized(calls) {
            check()
            calls.add(call)
        }
    }

    fun release(call: Call) {
        synchronized(calls) { calls.remove(call) }
    }

    fun cancel() {
        val active =
            synchronized(calls) {
                cancelled = true
                calls.toList()
            }
        active.forEach(Call::cancel)
    }
}
