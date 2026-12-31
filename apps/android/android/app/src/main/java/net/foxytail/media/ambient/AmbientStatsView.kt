package net.foxytail.media.ambient

import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Shader
import android.graphics.Typeface
import android.view.View
import java.util.Locale
import kotlin.math.roundToInt

internal class AmbientStatsView(context: Context, private val targets: List<AmbientTarget>) : View(context) {
    private class Part(val label: String, val color: Int, val milliseconds: Float)

    private val density = resources.displayMetrics.density
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val line =
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 2 * density
            strokeJoin = Paint.Join.ROUND
            color = PICTURE
        }
    private val value = text(15f, INK, true)
    private val label = text(12f, MUTED)
    private val hero = text(52f, INK, true).apply { textAlign = Paint.Align.CENTER }
    private val history = Path()
    private var stats: AmbientStats? = null
    private var reaches: Map<String, WledReach?> = emptyMap()
    private var heldBack = 0L

    fun show(stats: AmbientStats, reaches: Map<String, WledReach?>, heldBack: Long) {
        this.stats = stats
        this.reaches = reaches
        this.heldBack = heldBack
        invalidate()
    }

    override fun onMeasure(widthSpec: Int, heightSpec: Int) =
        setMeasuredDimension(MeasureSpec.getSize(widthSpec), dp(CONTENT_HEIGHT + STRIP_HEIGHT * targets.size).roundToInt())

    override fun onDraw(canvas: Canvas) {
        val current = stats ?: return
        val (reach, parts) =
            targets
                .map { target -> reaches[target.id] to parts(current, reaches[target.id], target.ledCount) }
                .maxBy { (_, parts) -> parts.total() }
        val total = current.flashMs?.plus(parts.drop(SENDING_PARTS).total()) ?: (parts.total() + heldBack)
        val known = current.captured > 0 || current.flashMs != null
        contentDescription = if (known) "Delay ${milliseconds(total)}" else null
        label.textAlign = Paint.Align.CENTER
        canvas.drawText("Delay", width / 2f, dp(12), label)
        label.textAlign = Paint.Align.LEFT
        canvas.drawText(if (known) milliseconds(total) else "–", width / 2f, dp(62), hero)
        drawParts(canvas, parts, dp(80))
        drawHistory(canvas, current, dp(140))
        drawFacts(
            canvas,
            listOf(
                "Pictures" to "${current.captured}/s",
                "Sent" to "${current.sent}/s",
                "Wi-Fi" to (reach?.signal?.let { "$it%" } ?: "–"),
                "LED refresh" to (reach?.refreshRate?.let { "$it/s" } ?: "–"),
            ),
            dp(204),
        )
        targets.forEachIndexed { index, target -> drawStrip(canvas, target, current.strips[target.id], dp(248 + STRIP_HEIGHT * index)) }
    }

    private fun parts(stats: AmbientStats, reach: WledReach?, ledCount: Int) =
        listOf(
            Part("Picture", PICTURE, (stats.latencyMs - stats.colorsMs).coerceAtLeast(0f)),
            Part("Colors", COLORS, stats.colorsMs),
            Part("Network", NETWORK, (reach?.roundTripMs ?: 0f) / 2),
            Part("LEDs", LEDS, ledCount * LED_MS),
        )

    private fun List<Part>.total() = map { it.milliseconds }.sum()

    private fun drawParts(canvas: Canvas, parts: List<Part>, top: Float) {
        val gap = dp(2)
        val scale = (width - gap * (parts.size - 1)) / parts.total().coerceAtLeast(0.01f)
        var left = 0f
        parts.forEachIndexed { index, part ->
            fill.color = part.color
            fill.shader = null
            canvas.drawRect(left, top, left + part.milliseconds * scale, top + dp(10), fill)
            left += part.milliseconds * scale + gap
            val column = width / parts.size.toFloat() * index
            canvas.drawRect(column, top + dp(23), column + dp(8), top + dp(31), fill)
            canvas.drawText(part.label, column + dp(13), top + dp(31), label)
            canvas.drawText(milliseconds(part.milliseconds), column, top + dp(49), value)
        }
    }

    private fun drawHistory(canvas: Canvas, stats: AmbientStats, top: Float) {
        val height = dp(36)
        val ceiling = maxOf(MINIMUM_CEILING, stats.history.maxOrNull() ?: 0f) * 1.1f
        history.reset()
        stats.history.forEachIndexed { index, delay ->
            val x = width * index / (stats.history.size - 1).coerceAtLeast(1).toFloat()
            val y = top + height * (1 - delay / ceiling)
            if (index == 0) history.moveTo(x, y) else history.lineTo(x, y)
        }
        canvas.drawPath(history, line)
        label.textAlign = Paint.Align.RIGHT
        canvas.drawText("Slowest ${milliseconds(stats.slowestMs)}", width.toFloat(), top + height + dp(14), label)
        label.textAlign = Paint.Align.LEFT
    }

    private fun drawFacts(canvas: Canvas, facts: List<Pair<String, String>>, top: Float) =
        facts.forEachIndexed { index, (name, fact) ->
            val column = width / facts.size.toFloat() * index
            canvas.drawText(name, column, top + dp(12), label)
            canvas.drawText(fact, column, top + dp(30), value)
        }

    private fun drawStrip(canvas: Canvas, target: AmbientTarget, colors: IntArray?, top: Float) {
        val left = dp(100)
        val right = width - dp(100)
        canvas.drawText(target.name.take(NAME_LENGTH), 0f, top + dp(10), label)
        fill.shader =
            colors?.takeIf { it.size > 1 }?.let { LinearGradient(left, 0f, right, 0f, it, null, Shader.TileMode.CLAMP) }
        fill.color = if (fill.shader == null) TRACK else INK
        canvas.drawRoundRect(left, top, right, top + dp(10), dp(5), dp(5), fill)
        val problem =
            when {
                target.id !in reaches -> null
                reaches[target.id] == null -> "Not reachable"
                reaches[target.id]?.receiving == false -> "Not receiving"
                else -> null
            }
        problem?.let { canvas.drawText(it, right + dp(12), top + dp(10), label) }
    }

    private fun milliseconds(delay: Float) =
        if (delay < 10) String.format(Locale.ROOT, "%.1f ms", delay) else "${delay.roundToInt()} ms"

    private fun dp(size: Int) = size * density

    private fun text(size: Float, ink: Int, strong: Boolean = false) =
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = size * density
            color = ink
            typeface = if (strong) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
            fontFeatureSettings = "tnum"
        }

    private companion object {
        const val CONTENT_HEIGHT = 244
        const val STRIP_HEIGHT = 20
        const val SENDING_PARTS = 2
        const val LED_MS = 0.03f
        const val MINIMUM_CEILING = 20f
        const val NAME_LENGTH = 14
        const val INK = 0xFFF4F4F6.toInt()
        const val MUTED = 0xFFA9A9B4.toInt()
        const val TRACK = 0x1FFFFFFF
        const val PICTURE = 0xFF3987E5.toInt()
        const val COLORS = 0xFF199E70.toInt()
        const val NETWORK = 0xFFC98500.toInt()
        const val LEDS = 0xFFD55181.toInt()
    }
}
