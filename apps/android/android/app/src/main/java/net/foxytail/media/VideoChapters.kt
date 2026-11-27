package net.foxytail.media

import java.util.Locale
import org.json.JSONArray

internal data class VideoChapter(
    val index: Int,
    val title: String?,
    val start: Double,
    val end: Double,
) {
    fun label(protectedContent: Boolean): String {
        val seconds = start.toLong()
        val time =
            String.format(
                Locale.ROOT,
                "%02d:%02d:%02d",
                seconds / 3600,
                seconds / 60 % 60,
                seconds % 60,
            )
        return if (protectedContent || title == null) time else "$time $title"
    }
}

private val recapTitle = Regex("""^\s*(recap|previously\b.*)\s*$""", RegexOption.IGNORE_CASE)
private val introTitle =
    Regex(
        """^\s*(intro(duction)?|opening( credits| theme)?|op\d*|recap|previously\b.*|cold open)\s*$""",
        RegexOption.IGNORE_CASE,
    )
private val creditsTitle =
    Regex(
        """^\s*(outro|ending( credits| theme)?|ed\d*|end credits|credits|preview|next episode)\s*$""",
        RegexOption.IGNORE_CASE,
    )

internal val VideoChapter.recap: Boolean
    get() = title?.let(recapTitle::matches) == true

internal val VideoChapter.intro: Boolean
    get() = title?.let(introTitle::matches) == true

internal val VideoChapter.credits: Boolean
    get() = title?.let(creditsTitle::matches) == true

internal fun VideoChapter.skipLabel(duration: Double): String? {
    val name = title ?: return null
    return when {
        recapTitle.matches(name) -> "Skip recap"
        introTitle.matches(name) -> "Skip intro"
        creditsTitle.matches(name) && end < duration - 5 -> "Skip credits"
        else -> null
    }
}

internal fun videoChapters(values: JSONArray): List<VideoChapter> {
    require(values.length() <= 1000)
    var previous = 0.0
    return (0 until values.length()).map { index ->
        val value = values.getJSONObject(index)
        require(value.get("index") is Number && value.getDouble("index") == index.toDouble())
        require(value.get("start") is Number && value.get("end") is Number)
        val start = value.getDouble("start")
        val end = value.getDouble("end")
        require(
            start.isFinite() &&
                end.isFinite() &&
                start >= previous &&
                end > start &&
                end <= Long.MAX_VALUE / 1000.0
        )
        val title = if (value.isNull("title")) null else value.getString("title")
        require(
            title == null ||
                title.isNotBlank() &&
                    title.codePointCount(0, title.length) <= 300 &&
                    title.none { it.isISOControl() }
        )
        previous = end
        VideoChapter(index, title, start, end)
    }
}
