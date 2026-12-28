package net.foxytail.media

import android.os.SystemClock

internal class WatchingCheck(private val now: () -> Long = SystemClock::elapsedRealtime) {
    private var episodes = 0
    private var lastInput = now()

    fun attended() {
        episodes = 0
        lastInput = now()
    }

    fun episodeEnded(): Boolean = ++episodes >= EPISODES && now() - lastInput >= UNATTENDED_MS

    private companion object {
        const val EPISODES = 3
        const val UNATTENDED_MS = 90 * 60_000L
    }
}
