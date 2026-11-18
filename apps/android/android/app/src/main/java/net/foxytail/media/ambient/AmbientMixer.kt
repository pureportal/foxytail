package net.foxytail.media.ambient

internal class AmbientFrame(val width: Int, val height: Int, val pixels: IntArray)

internal class ContentBounds {
    var top = 0
        private set
    var left = 0
        private set
    private var candidateTop = 0
    private var candidateLeft = 0
    private var stableFrames = 0

    fun reset() {
        top = 0
        left = 0
        stableFrames = 0
    }

    fun update(frame: AmbientFrame) {
        val rows = darkLines(frame.height / 3) { line, step -> frame.pixels[line * frame.width + step * frame.width / SAMPLES] }
        val columns = darkLines(frame.width / 3) { line, step -> frame.pixels[step * frame.height / SAMPLES * frame.width + line] }
        if (rows == frame.height / 3 && columns == frame.width / 3) return
        if (rows != candidateTop || columns != candidateLeft) {
            candidateTop = rows
            candidateLeft = columns
            stableFrames = 0
            return
        }
        if (++stableFrames >= STABLE_FRAMES) {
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
        const val STABLE_FRAMES = 15
    }
}

internal class AmbientMixer(private val target: AmbientTarget) {
    private val smoothed = FloatArray(target.ledCount * 3)
    private val output = ByteArray(target.ledCount * if (target.rgbw) 4 else 3)

    val dark get() = smoothed.all { it < 0.5f }

    fun mix(frame: AmbientFrame?, bounds: ContentBounds, config: AmbientConfig): ByteArray {
        val keep = config.smoothing
        val zones = target.zones
        for (led in 0 until target.ledCount) {
            var red = 0f
            var green = 0f
            var blue = 0f
            if (frame != null && zones[led * 4 + 2] > 0f) {
                val width = frame.width - bounds.left * 2
                val height = frame.height - bounds.top * 2
                val x0 = bounds.left + (zones[led * 4] * width).toInt().coerceIn(0, width - 1)
                val y0 = bounds.top + (zones[led * 4 + 1] * height).toInt().coerceIn(0, height - 1)
                val x1 = (bounds.left + ((zones[led * 4] + zones[led * 4 + 2]) * width).toInt()).coerceIn(x0 + 1, bounds.left + width)
                val y1 = (bounds.top + ((zones[led * 4 + 1] + zones[led * 4 + 3]) * height).toInt()).coerceIn(y0 + 1, bounds.top + height)
                var sumRed = 0
                var sumGreen = 0
                var sumBlue = 0
                for (y in y0 until y1) {
                    val row = y * frame.width
                    for (x in x0 until x1) {
                        val color = frame.pixels[row + x]
                        sumRed += color shr 16 and 0xFF
                        sumGreen += color shr 8 and 0xFF
                        sumBlue += color and 0xFF
                    }
                }
                val area = ((x1 - x0) * (y1 - y0)).toFloat()
                red = sumRed / area
                green = sumGreen / area
                blue = sumBlue / area
            }
            smoothed[led * 3] = smoothed[led * 3] * keep + red * (1 - keep)
            smoothed[led * 3 + 1] = smoothed[led * 3 + 1] * keep + green * (1 - keep)
            smoothed[led * 3 + 2] = smoothed[led * 3 + 2] * keep + blue * (1 - keep)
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
            var red = smoothed[led * 3] * brightness
            var green = smoothed[led * 3 + 1] * brightness
            var blue = smoothed[led * 3 + 2] * brightness
            if (target.rgbw) {
                val white = minOf(red, green, blue)
                red -= white
                green -= white
                blue -= white
                output[led * 4 + 3] = white.toInt().coerceIn(0, 255).toByte()
            }
            output[led * channels] = red.toInt().coerceIn(0, 255).toByte()
            output[led * channels + 1] = green.toInt().coerceIn(0, 255).toByte()
            output[led * channels + 2] = blue.toInt().coerceIn(0, 255).toByte()
        }
        return output
    }
}
