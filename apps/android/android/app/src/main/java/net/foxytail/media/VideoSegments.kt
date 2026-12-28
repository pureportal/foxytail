package net.foxytail.media

import org.json.JSONArray

internal enum class SegmentKind(val value: String) {
    RECAP("recap"),
    INTRO("intro"),
    CREDITS("credits"),
}

internal data class VideoSegment(val kind: SegmentKind, val start: Double, val end: Double) {
    fun skipLabel(duration: Double) =
        if (kind == SegmentKind.CREDITS && end >= duration - 5) null else "Skip ${kind.value}"
}

internal fun videoSegments(values: JSONArray): List<VideoSegment> {
    require(values.length() <= 1000)
    return (0 until values.length()).map { index ->
        val value = values.getJSONObject(index)
        val kind = value.getString("kind")
        val start = value.getDouble("start")
        val end = value.getDouble("end")
        require(start >= 0 && end > start && end <= Long.MAX_VALUE / 1000.0)
        VideoSegment(SegmentKind.entries.first { it.value == kind }, start, end)
    }
}
