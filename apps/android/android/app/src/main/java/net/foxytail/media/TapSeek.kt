package net.foxytail.media

internal class TapSeek(private val stepMs: Long, private val chainMs: Long) {
    private var chainedUntil = 0L
    private var totalMs = 0L

    fun chained(now: Long) = now < chainedUntil

    fun tap(forward: Boolean, now: Long): Long {
        val step = if (forward) stepMs else -stepMs
        val continues = chained(now) && (totalMs > 0) == forward
        totalMs = if (continues) totalMs + step else step
        chainedUntil = now + chainMs
        return totalMs
    }
}
