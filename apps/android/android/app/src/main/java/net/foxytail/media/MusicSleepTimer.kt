package net.foxytail.media

import android.os.Handler
import android.os.Looper
import android.os.SystemClock

internal class MusicSleepTimer(private val pause: () -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private var deadline: Long? = null
    var minutes: Int = 0
        private set
    var pauseGeneration = 0L
        private set
    private val wake = Runnable { check() }

    fun setMinutes(value: Int) {
        require(value in 0..180)
        clear()
        if (value == 0) return
        minutes = value
        deadline = SystemClock.elapsedRealtime() + value * 60000L
        check()
    }

    fun remainingMillis(): Long = check()

    fun check(): Long {
        main.removeCallbacks(wake)
        val until = deadline ?: return 0L
        val remaining = until - SystemClock.elapsedRealtime()
        if (remaining <= 0L) {
            deadline = null
            minutes = 0
            pauseGeneration++
            pause()
            return 0L
        }
        main.postDelayed(wake, remaining.coerceAtMost(1000L))
        return remaining
    }

    fun clear() {
        main.removeCallbacks(wake)
        deadline = null
        minutes = 0
    }
}
