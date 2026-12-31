package net.foxytail.media.ambient

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.pow
import kotlin.math.roundToInt

internal class AmbientRunOfLeds(val start: Int, val count: Int, val color: Int)

internal class AmbientMixer(private val target: AmbientTarget) {
    private class Delayed(val colors: FloatArray) {
        var due = 0L
    }

    private val channels = if (target.rgbw) 4 else 3
    private val goal = FloatArray(target.ledCount * 3)
    private val smoothed = FloatArray(target.ledCount * 3)
    private val shown = IntArray(target.ledCount * 3)
    private val output = ByteArray(target.ledCount * channels)
    private val delayed = ArrayDeque<Delayed>()
    private val spare = ArrayDeque<Delayed>()

    val dark get() = delayed.isEmpty() && smoothed.all { it < 0.5f } && goal.all { it < 0.5f }

    val settled get() = delayed.isEmpty() && smoothed.indices.all { abs(smoothed[it] - goal[it]) < SETTLED }

    val nextDue get() = delayed.firstOrNull()?.due

    val level get() = goal.average().toFloat()

    fun copyColors(into: IntArray?): IntArray {
        val colors = into?.takeIf { it.size == target.ledCount } ?: IntArray(target.ledCount)
        for (led in colors.indices)
            colors[led] =
                0xFF shl 24 or
                    (smoothed[led * 3].roundToInt() shl 16) or
                    (smoothed[led * 3 + 1].roundToInt() shl 8) or
                    smoothed[led * 3 + 2].roundToInt()
        return colors
    }

    fun aim(frame: AmbientFrame?, bounds: ContentBounds, now: Long, due: Long) {
        if (due <= now) {
            spare.addAll(delayed)
            delayed.clear()
            mix(frame, bounds, goal)
            return
        }
        val next = spare.removeLastOrNull() ?: Delayed(FloatArray(goal.size))
        next.due = due
        mix(frame, bounds, next.colors)
        delayed.addLast(next)
    }

    fun step(now: Long, seconds: Float, config: AmbientConfig): ByteArray {
        while (delayed.isNotEmpty() && delayed.first().due <= now) {
            val next = delayed.removeFirst()
            next.colors.copyInto(goal)
            spare.addLast(next)
        }
        for (base in goal.indices step 3) {
            if (config.smoothing <= 0f) {
                goal.copyInto(smoothed, base, base, base + 3)
                continue
            }
            val change = maxOf(abs(goal[base] - smoothed[base]), abs(goal[base + 1] - smoothed[base + 1]), abs(goal[base + 2] - smoothed[base + 2]))
            if (change == 0f) continue
            val speed = change / QUICK_CHANGE
            val follow = 1f - exp(-seconds * (1f + speed * speed) / config.smoothing)
            for (channel in base until base + 3) smoothed[channel] += (goal[channel] - smoothed[channel]) * follow
        }
        return encode(config.brightness)
    }

    fun paint(runs: List<AmbientRunOfLeds>): ByteArray {
        delayed.lastOrNull()?.colors?.copyInto(goal)
        spare.addAll(delayed)
        delayed.clear()
        smoothed.fill(0f)
        for (run in runs)
            for (led in run.start.coerceAtLeast(0) until minOf(run.start + run.count, target.ledCount)) {
                smoothed[led * 3] = (run.color shr 16 and 0xFF).toFloat()
                smoothed[led * 3 + 1] = (run.color shr 8 and 0xFF).toFloat()
                smoothed[led * 3 + 2] = (run.color and 0xFF).toFloat()
            }
        return encode(1f)
    }

    private fun mix(frame: AmbientFrame?, bounds: ContentBounds, colors: FloatArray) {
        val zones = target.zones
        for (led in 0 until target.ledCount) {
            if (frame == null || zones[led * 4 + 2] <= 0f) {
                colors.fill(0f, led * 3, led * 3 + 3)
                continue
            }
            val width = frame.width - bounds.left * 2
            val height = frame.height - bounds.top * 2
            val x0 = bounds.left + (zones[led * 4] * width).toInt().coerceIn(0, width - 1)
            val y0 = bounds.top + (zones[led * 4 + 1] * height).toInt().coerceIn(0, height - 1)
            val x1 = (bounds.left + ((zones[led * 4] + zones[led * 4 + 2]) * width).toInt()).coerceIn(x0 + 1, bounds.left + width)
            val y1 = (bounds.top + ((zones[led * 4 + 1] + zones[led * 4 + 3]) * height).toInt()).coerceIn(y0 + 1, bounds.top + height)
            var red = 0f
            var green = 0f
            var blue = 0f
            for (y in y0 until y1) {
                val row = y * frame.width
                for (x in x0 until x1) {
                    val color = frame.pixels[row + x]
                    red += LINEAR[color shr 16 and 0xFF]
                    green += LINEAR[color shr 8 and 0xFF]
                    blue += LINEAR[color and 0xFF]
                }
            }
            val area = ((x1 - x0) * (y1 - y0)).toFloat()
            colors[led * 3] = encoded(red / area)
            colors[led * 3 + 1] = encoded(green / area)
            colors[led * 3 + 2] = encoded(blue / area)
        }
    }

    private fun encode(brightness: Float): ByteArray {
        for (led in 0 until target.ledCount) {
            var red = light(smoothed[led * 3]) * brightness
            var green = light(smoothed[led * 3 + 1]) * brightness
            var blue = light(smoothed[led * 3 + 2]) * brightness
            if (target.rgbw) {
                val white = minOf(red, green, blue)
                red -= white
                green -= white
                blue -= white
                output[led * 4 + 3] = white.roundToInt().coerceIn(0, 255).toByte()
            }
            output[led * channels] = quantize(led * 3, red)
            output[led * channels + 1] = quantize(led * 3 + 1, green)
            output[led * channels + 2] = quantize(led * 3 + 2, blue)
        }
        return output
    }

    private fun quantize(channel: Int, value: Float): Byte {
        if (abs(value - shown[channel]) > HOLD) shown[channel] = value.roundToInt().coerceIn(0, 255)
        return shown[channel].toByte()
    }

    private companion object {
        const val QUICK_CHANGE = 20f
        const val SETTLED = 0.4f
        const val HOLD = 0.6f
        const val GAMMA = 2.2f
        const val LIGHT_STEPS = 16
        val LINEAR = FloatArray(256) { linear(it.toFloat()) }
        val LIGHT = FloatArray(255 * LIGHT_STEPS + 1) { linear(it.toFloat() / LIGHT_STEPS) }

        fun light(level: Float) = LIGHT[(level * LIGHT_STEPS).roundToInt().coerceIn(0, LIGHT.size - 1)]

        fun linear(level: Float) = 255f * (level / 255f).pow(GAMMA)

        fun encoded(light: Float) = 255f * (light / 255f).pow(1f / GAMMA)
    }
}
