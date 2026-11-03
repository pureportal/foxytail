package net.foxytail.media

import java.util.UUID
import org.json.JSONObject

internal fun playbackId(value: String): String {
    require(UUID.fromString(value).toString() == value)
    return value
}

private fun integer(
    value: JSONObject,
    field: String,
    minimum: Int = 0,
    maximum: Int = Int.MAX_VALUE,
): Int {
    val number = value.get(field)
    require(number is Number)
    val parsed = number.toDouble()
    require(parsed.isFinite() && parsed % 1.0 == 0.0 && parsed >= minimum && parsed <= maximum)
    return parsed.toInt()
}

private fun flag(value: JSONObject, field: String): Boolean {
    val result = value.get(field)
    require(result is Boolean)
    return result
}

internal data class VideoSelection(
    val fileId: String,
    val audio: Int? = null,
    val subtitle: Int? = null,
    val sidecar: String? = null,
    val offsetMillis: Int = 0,
) {
    init {
        playbackId(fileId)
        require(audio == null || audio >= 0)
        require(subtitle == null || subtitle >= 0)
        require(sidecar == null || playbackId(sidecar) == sidecar)
        require(subtitle == null || sidecar == null)
        require(offsetMillis in -600_000..600_000)
        require(offsetMillis == 0 || subtitle != null || sidecar != null)
    }

    fun json(): JSONObject =
        JSONObject()
            .put("file_id", fileId)
            .put("audio_track", audio ?: JSONObject.NULL)
            .put("subtitle_track", subtitle ?: JSONObject.NULL)
            .put("subtitle_file_id", sidecar ?: JSONObject.NULL)
            .put("subtitle_offset_ms", offsetMillis)

    companion object {
        fun fromPlan(fileId: String, plan: JSONObject) =
            VideoSelection(
                fileId,
                if (plan.isNull("audio_track")) null else integer(plan, "audio_track"),
                if (plan.isNull("subtitle_track")) null else integer(plan, "subtitle_track"),
                if (plan.isNull("subtitle_file_id")) null else plan.getString("subtitle_file_id"),
                integer(plan, "subtitle_offset_ms", -600_000, 600_000),
            )
    }
}

internal data class VideoTrack(
    val index: Int?,
    val sidecar: String?,
    val label: String,
    val language: String?,
    val selectable: Boolean,
)

internal class VideoTracks(value: JSONObject) {
    val fileId = playbackId(value.getString("file_id"))
    val fingerprint =
        value.getString("fingerprint").also { require(it.matches(Regex("[a-f0-9]{64}"))) }
    val chapters = videoChapters(value.getJSONArray("chapters"))
    val audio: List<VideoTrack>
    val subtitles: List<VideoTrack>

    init {
        val streams = value.getJSONArray("tracks")
        val captions = value.getJSONArray("sidecars")
        require(streams.length() <= 256 && captions.length() <= 32)
        val audios = mutableListOf<VideoTrack>()
        val subtitles = mutableListOf<VideoTrack>()
        val indices = mutableSetOf<Int>()
        for (position in 0 until streams.length()) {
            val track = streams.getJSONObject(position)
            val kind = track.getString("kind")
            val index = integer(track, "index")
            require(index >= 0 && indices.add(index))
            if (kind !in listOf("audio", "subtitle")) continue
            val language = track.opt("language") as? String
            val title = (track.opt("title") as? String)?.takeIf { it.isNotEmpty() }
            val labels =
                mutableListOf(
                    title
                        ?: language
                        ?: "${if (kind == "audio") "Audio" else "Subtitle"} ${index + 1}"
                )
            if (title != null && language != null) labels.add(language)
            for ((field, label) in
                listOf(
                    "commentary" to "Commentary",
                    "hearing_impaired" to "SDH",
                    "visual_impaired" to "Audio description",
                    "forced" to "Forced",
                )) {
                if (flag(track, field)) labels.add(label)
            }
            val parsed =
                VideoTrack(
                    index,
                    null,
                    labels.joinToString(" · "),
                    language,
                    flag(track, "selectable"),
                )
            if (kind == "audio") audios.add(parsed) else subtitles.add(parsed)
        }
        val identifiers = mutableSetOf<String>()
        for (position in 0 until captions.length()) {
            val track = captions.getJSONObject(position)
            val id = playbackId(track.getString("id"))
            require(identifiers.add(id))
            subtitles.add(
                VideoTrack(
                    null,
                    id,
                    track.getString("title"),
                    track.opt("language") as? String,
                    flag(track, "selectable"),
                )
            )
        }
        audio = audios.toList()
        this.subtitles = subtitles.toList()
    }

    fun validate(selection: VideoSelection) {
        require(selection.fileId == fileId)
        require(
            selection.audio == null || audio.any { it.index == selection.audio && it.selectable }
        )
        require(
            selection.subtitle == null ||
                subtitles.any { it.index == selection.subtitle && it.selectable }
        )
        require(
            selection.sidecar == null ||
                subtitles.any { it.sidecar == selection.sidecar && it.selectable }
        )
    }

    fun selected(selection: VideoSelection): VideoTrack? = subtitles.find {
        if (selection.sidecar != null) it.sidecar == selection.sidecar
        else selection.subtitle != null && it.index == selection.subtitle
    }
}
