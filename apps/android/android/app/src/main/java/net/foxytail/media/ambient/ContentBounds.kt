package net.foxytail.media.ambient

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
