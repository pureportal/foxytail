package net.foxytail.media.ambient

internal class AmbientStats(
    val captured: Int,
    val sent: Int,
    val colorsMs: Float,
    val latencyMs: Float,
    val slowestMs: Float,
    val history: FloatArray,
    val flashMs: Float?,
    val strips: Map<String, IntArray>,
)

internal object AmbientMonitor {
    private class Timing(val at: Long, val colors: Float, val total: Float)
    private class Flash(val bright: Boolean, val at: Long)

    private const val WINDOW = 1_000_000_000L
    private const val HISTORY = 90
    private const val FLASHES = 5
    private const val BRIGHT = 150f
    private const val DARK = 70f

    private val timings = ArrayDeque<Timing>()
    private val sent = ArrayDeque<Long>()
    private val history = ArrayDeque<Float>()
    private val flashes = ArrayDeque<Float>()
    private val strips = mutableMapOf<String, IntArray>()
    private var shown: Flash? = null
    private var bright = false
    private var crossed = false
    @Volatile var watching = false
        private set

    @Synchronized
    fun watch(active: Boolean) {
        watching = active
        listOf(timings, sent, history).forEach { it.clear() }
        strips.clear()
        restartFlash()
    }

    @Synchronized
    fun restartFlash() {
        flashes.clear()
        shown = null
        crossed = false
    }

    @Synchronized
    fun shown(bright: Boolean, at: Long) {
        shown = Flash(bright, at)
    }

    @Synchronized
    fun seen(level: Float) {
        if (if (bright) level >= DARK else level <= BRIGHT) return
        bright = !bright
        crossed = true
    }

    @Synchronized
    fun sent(controller: String, mixer: AmbientMixer, at: Long) {
        sent.addLast(at)
        strips[controller] = mixer.copyColors(strips[controller])
        if (!crossed) return
        crossed = false
        val picture = shown?.takeIf { it.bright == bright } ?: return
        shown = null
        flashes.addLast(milliseconds(at - picture.at))
        if (flashes.size > FLASHES) flashes.removeFirst()
    }

    @Synchronized
    fun timed(frame: AmbientFrame, at: Long) {
        val total = milliseconds(at - minOf(frame.shownAt, at))
        if (history.size == HISTORY) history.removeFirst()
        history.addLast(total)
        timings.addLast(Timing(at, milliseconds(at - frame.readAt).coerceIn(0f, total), total))
    }

    @Synchronized
    fun stats(now: Long): AmbientStats {
        while (timings.isNotEmpty() && now - timings.first().at > WINDOW) timings.removeFirst()
        while (sent.isNotEmpty() && now - sent.first() > WINDOW) sent.removeFirst()
        return AmbientStats(
            captured = timings.size,
            sent = sent.size,
            colorsMs = median(timings.map { it.colors }) ?: 0f,
            latencyMs = median(timings.map { it.total }) ?: 0f,
            slowestMs = timings.maxOfOrNull { it.total } ?: 0f,
            history = history.toFloatArray(),
            flashMs = median(flashes),
            strips = strips.mapValues { it.value.copyOf() },
        )
    }

    private fun median(values: Collection<Float>) = values.sorted().getOrNull(values.size / 2)

    private fun milliseconds(nanoseconds: Long) = nanoseconds / 1_000_000f
}
