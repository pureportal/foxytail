package net.foxytail.media.ambient

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.Shader
import android.graphics.SweepGradient
import android.os.SystemClock
import android.view.View

internal enum class AmbientPattern(val label: String) {
    WHEEL("Colors"),
    SIDES("Sides"),
    RUNNER("Runner"),
    FLASH("Flash"),
    WHITE("White"),
}

internal class AmbientPatternView(context: Context) : View(context) {
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val rotation = Matrix()
    private var wheel: SweepGradient? = null
    private var sides: List<Pair<Int, Path>> = emptyList()
    private var bright: Boolean? = null

    var pattern = AmbientPattern.WHEEL
        set(value) {
            field = value
            bright = null
            AmbientMonitor.restartFlash()
            invalidate()
        }

    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
        val (right, bottom) = width.toFloat() to height.toFloat()
        val hues = IntArray(HUES + 1) { Color.HSVToColor(floatArrayOf(360f * it / HUES, 1f, 1f)) }
        wheel = SweepGradient(right / 2, bottom / 2, hues, null)
        val corners = listOf(0f to 0f, right to 0f, right to bottom, 0f to bottom)
        sides =
            SIDE_COLORS.mapIndexed { side, color ->
                val (from, to) = corners[side] to corners[(side + 1) % corners.size]
                color to
                    Path().apply {
                        moveTo(right / 2, bottom / 2)
                        lineTo(from.first, from.second)
                        lineTo(to.first, to.second)
                        close()
                    }
            }
    }

    override fun onDraw(canvas: Canvas) {
        val time = SystemClock.uptimeMillis()
        when (pattern) {
            AmbientPattern.WHEEL -> drawWheel(canvas, time)
            AmbientPattern.SIDES -> sides.forEach { (color, path) -> canvas.drawPath(path, solid(color)) }
            AmbientPattern.RUNNER -> drawRunner(canvas, time)
            AmbientPattern.FLASH -> drawFlash(canvas, time)
            AmbientPattern.WHITE -> canvas.drawColor(Color.WHITE)
        }
    }

    private fun drawWheel(canvas: Canvas, time: Long) {
        rotation.setRotate(360f * (time % WHEEL_TURN_MS) / WHEEL_TURN_MS, width / 2f, height / 2f)
        wheel?.setLocalMatrix(rotation)
        fill.shader = wheel
        canvas.drawPaint(fill)
        postInvalidateOnAnimation()
    }

    private fun drawRunner(canvas: Canvas, time: Long) {
        canvas.drawColor(Color.BLACK)
        val lap = (time % RUNNER_LAP_MS).toFloat() / RUNNER_LAP_MS
        val (x, y) = along(lap * 2 * (width + height))
        val radius = minOf(width, height) * RUNNER_SIZE
        val color = Color.HSVToColor(floatArrayOf(360f * lap, 1f, 1f))
        fill.shader = RadialGradient(x, y, radius, intArrayOf(color, color, color and 0xFFFFFF), floatArrayOf(0f, 0.5f, 1f), Shader.TileMode.CLAMP)
        canvas.drawCircle(x, y, radius, fill)
        postInvalidateOnAnimation()
    }

    private fun drawFlash(canvas: Canvas, time: Long) {
        val next = time / FLASH_MS % 2 == 1L
        canvas.drawColor(if (next) Color.WHITE else Color.BLACK)
        if (next != bright) AmbientMonitor.shown(next, System.nanoTime())
        bright = next
        postInvalidateDelayed(FLASH_MS - time % FLASH_MS)
    }

    private fun along(distance: Float): Pair<Float, Float> {
        val (right, bottom) = width.toFloat() to height.toFloat()
        return when {
            distance < right -> distance to 0f
            distance < right + bottom -> right to distance - right
            distance < 2 * right + bottom -> 2 * right + bottom - distance to bottom
            else -> 0f to 2 * (right + bottom) - distance
        }
    }

    private fun solid(color: Int) =
        fill.apply {
            shader = null
            this.color = color
        }

    private companion object {
        const val HUES = 12
        const val WHEEL_TURN_MS = 12_000L
        const val RUNNER_LAP_MS = 6_000L
        const val RUNNER_SIZE = 0.32f
        const val FLASH_MS = 900L
        val SIDE_COLORS = listOf(0xFFFF3B30.toInt(), 0xFF34C759.toInt(), 0xFF2F7BFF.toInt(), 0xFFFFCC00.toInt())
    }
}
