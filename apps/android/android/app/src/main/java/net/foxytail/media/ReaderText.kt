package net.foxytail.media

import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.LineHeightSpan
import android.text.style.RelativeSizeSpan
import android.text.style.StyleSpan
import org.json.JSONArray
import org.json.JSONObject

private const val NEWLINE = '\n'

internal data class ReaderBlock(val text: String, val heading: Boolean)

internal data class ReaderAppearance(
    val size: Float,
    val spacing: Float,
    val serif: Boolean,
    val color: Int,
    val selection: Int,
    val justify: Boolean,
    val margin: Float,
    val top: Float,
    val bottom: Float,
    val maxWidth: Float,
) {
    companion object {
        val initial = ReaderAppearance(18f, 1.5f, true, Color.BLACK, Color.LTGRAY, true, 24f, 48f, 48f, 720f)

        fun parse(value: String): ReaderAppearance {
            val json = JSONObject(value)
            return ReaderAppearance(
                json.getDouble("size").toFloat().coerceIn(10f, 48f),
                json.getDouble("spacing").toFloat().coerceIn(1f, 2.5f),
                json.getString("font") != "sans",
                Color.parseColor(json.getString("color")),
                Color.parseColor(json.getString("selection")),
                json.getBoolean("justify"),
                json.getDouble("margin").toFloat().coerceAtLeast(0f),
                json.getDouble("top").toFloat().coerceAtLeast(0f),
                json.getDouble("bottom").toFloat().coerceAtLeast(0f),
                json.getDouble("maxWidth").toFloat().coerceAtLeast(200f),
            )
        }
    }

    val typeface: Typeface get() = if (serif) Typeface.SERIF else Typeface.SANS_SERIF
}

internal fun readerBlocks(value: String): List<ReaderBlock> {
    val array = JSONArray(value)
    return List(array.length()) { index ->
        val block = array.getJSONObject(index)
        ReaderBlock(block.getString("text"), block.optBoolean("heading"))
    }
}

private class ParagraphGaps(private val textSize: Float, private val heading: (Int) -> Boolean) : LineHeightSpan {
    override fun chooseHeight(
        text: CharSequence,
        start: Int,
        end: Int,
        spanstartv: Int,
        lineHeight: Int,
        metrics: Paint.FontMetricsInt,
    ) {
        val headed = heading(start)
        if (headed && start > 0 && text[start - 1] == NEWLINE) {
            val before = (textSize * 1.2f).toInt()
            metrics.ascent -= before
            metrics.top -= before
        }
        if (end < text.length && text[end - 1] == NEWLINE) {
            val after = (textSize * if (headed) 0.8f else 0.5f).toInt()
            metrics.descent += after
            metrics.bottom += after
        }
    }
}

internal class ReaderDocument(blocks: List<ReaderBlock>, textSize: Float) {
    val text = SpannableStringBuilder()
    private val headings = ArrayList<IntRange>()

    init {
        blocks.forEachIndexed { index, block ->
            val start = text.length
            text.append(block.text)
            if (index < blocks.lastIndex) text.append(NEWLINE)
            val end = text.length
            if (block.heading) {
                text.setSpan(RelativeSizeSpan(1.3f), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                text.setSpan(StyleSpan(Typeface.BOLD), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                headings.add(start until end)
            }
        }
        text.setSpan(ParagraphGaps(textSize, ::heading), 0, text.length, Spanned.SPAN_PARAGRAPH)
    }

    val plain = text.toString()

    fun heading(offset: Int) = headings.any { offset in it }

    fun paragraph(offset: Int): String {
        val start = plain.lastIndexOf(NEWLINE, offset - 1) + 1
        val end = plain.indexOf(NEWLINE, offset).let { if (it < 0) plain.length else it }
        return plain.substring(start, end)
    }
}
