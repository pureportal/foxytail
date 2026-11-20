package net.foxytail.media.ambient

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.pow
import kotlin.math.roundToInt

internal class AmbientFrame(val width: Int, val height: Int, val pixels: IntArray)

internal class ContentBounds {
    var top = 0
        private set
    var left = 0
        private set
    private var candidateTop = 0
    private var candidateLeft = 0
    private var candidateSince = 0L

    fun reset() {
        top = 0
        left = 0
        candidateTop = 0
        candidateLeft = 0
    }

    fun update(frame: AmbientFrame, now: Long) {
        val rows = darkLines(frame.height / 3) { line, step -> frame.pixels[line * frame.width + step * frame.width / SAMPLES] }
        val columns = darkLines(frame.width / 3) { line, step -> frame.pixels[step * frame.height / SAMPLES * frame.width + line] }
        if (rows == frame.height / 3 && columns == frame.width / 3) return
        top = minOf(top, rows)
        left = minOf(left, columns)
        if (rows != candidateTop || columns != candidateLeft) {
            candidateTop = rows
            candidateLeft = columns
            candidateSince = now
        } else if (now - candidateSince >= STABLE_MS) {
            top = rows
            left = columns
        }
    }

    private inline fun darkLines(limit: Int, pixel: (line: Int, step: Int) -> Int): Int {
        for (line in 0 until limit)
            for (step in 0 until SAMPLES) if (luma(pixel(line, step)) > DARK) return line
        return limit
    }

    private fun luma(color: Int) =
        ((color shr 16 and 0xFF) * 3 + (color shr 8 and 0xFF) * 6 + (color and 0xFF)) / 10

    private companion object {
        const val SAMPLES = 16
        const val DARK = 24
        const val STABLE_MS = 1000L
    }
}

internal class AmbientMixer(private val target: AmbientTarget) {
    private val goal = FloatArray(target.ledCount * 3)
    private val smoothed = FloatArray(target.ledCount * 3)
    private val shown = IntArray(target.ledCount * 3)
    private val output = ByteArray(target.ledCount * if (target.rgbw) 4 else 3)

    val dark get() = smoothed.all { it < 0.5f } && goal.all { it < 0.5f }

    fun aim(frame: AmbientFrame?, bounds: ContentBounds) {
        val zones = target.zones
        for (led in 0 until target.ledCount) {
            if (frame == null || zones[led * 4 + 2] <= 0f) {
                goal.fill(0f, led * 3, led * 3 + 3)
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
            goal[led * 3] = encoded(red / area)
            goal[led * 3 + 1] = encoded(green / area)
            goal[led * 3 + 2] = encoded(blue / area)
        }
    }

    fun step(seconds: Float, config: AmbientConfig): ByteArray {
        for (led in 0 until target.ledCount) {
            val base = led * 3
            if (config.smoothing <= 0f) {
                goal.copyInto(smoothed, base, base, base + 3)
                continue
            }
            val change = maxOf(abs(goal[base] - smoothed[base]), abs(goal[base + 1] - smoothed[base + 1]), abs(goal[base + 2] - smoothed[base + 2]))
            val speed = change / SCENE_CHANGE
            val follow = 1f - exp(-seconds * (1f + speed * speed) / config.smoothing)
            for (channel in base until base + 3) smoothed[channel] += (goal[channel] - smoothed[channel]) * follow
        }
        return encode(config.brightness)
    }

    fun highlight(start: Int, count: Int): ByteArray {
        smoothed.fill(0f)
        output.fill(0)
        val channels = if (target.rgbw) 4 else 3
        for (led in start until minOf(start + count, target.ledCount)) {
            val color =
                when (led) {
                    start -> intArrayOf(255, 0, 0)
                    start + count - 1 -> intArrayOf(0, 0, 255)
                    else -> intArrayOf(90, 90, 90)
                }
            for (channel in 0 until 3) output[led * channels + channel] = color[channel].toByte()
        }
        return output
    }

    private fun encode(brightness: Float): ByteArray {
        val channels = if (target.rgbw) 4 else 3
        for (led in 0 until target.ledCount) {
            var red = linear(smoothed[led * 3]) * brightness
            var green = linear(smoothed[led * 3 + 1]) * brightness
            var blue = linear(smoothed[led * 3 + 2]) * brightness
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
        const val SCENE_CHANGE = 48f
        const val HOLD = 0.6f
        const val GAMMA = 2.2f
        val LINEAR = FloatArray(256) { linear(it.toFloat()) }

        fun linear(level: Float) = 255f * (level / 255f).pow(GAMMA)

        fun encoded(light: Float) = 255f * (light / 255f).pow(1f / GAMMA)
    }
}
