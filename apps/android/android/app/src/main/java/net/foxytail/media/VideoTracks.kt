package net.foxytail.media

import java.util.Locale
import java.util.UUID
import org.json.JSONObject

private val audioFormats =
    mapOf(
        "ac3" to "Dolby Digital", "eac3" to "Dolby Digital Plus", "truehd" to "Dolby TrueHD",
        "dts" to "DTS", "aac" to "AAC", "flac" to "FLAC", "opus" to "Opus", "mp3" to "MP3",
        "vorbis" to "Vorbis",
    )

private val videoCodecs = mapOf("h264" to "H.264", "hevc" to "HEVC", "av1" to "AV1", "vp9" to "VP9")

private fun resolutionName(track: JSONObject): String? {
    val width = (track.opt("width") as? Number)?.toInt() ?: 0
    val height = (track.opt("height") as? Number)?.toInt() ?: 0
    return when {
        height <= 0 -> null
        width >= 3800 || height >= 2100 -> "4K"
        width >= 2500 || height >= 1400 -> "1440p"
        width >= 1900 || height >= 1000 -> "1080p"
        width >= 1200 || height >= 700 -> "720p"
        else -> "${height}p"
    }
}

private fun videoCodecName(track: JSONObject): String? =
    (track.opt("codec") as? String)?.let { videoCodecs[it] ?: it.uppercase() }

private fun hdrName(track: JSONObject): String? =
    when {
        track.optBoolean("dolbyVision") -> "Dolby Vision"
        track.opt("colorTransfer") == "smpte2084" -> "HDR10"
        track.opt("colorTransfer") == "arib-std-b67" -> "HLG"
        else -> null
    }

private fun videoLabel(track: JSONObject, position: Int): String {
    val title = (track.opt("title") as? String)?.takeIf { it.isNotEmpty() }
    val resolution = resolutionName(track)
    val codec = videoCodecName(track)
    return listOfNotNull(
            title ?: resolution ?: "Video ${position + 1}",
            resolution.takeIf { title != null },
            codec,
            hdrName(track),
        )
        .joinToString(" · ")
}

internal data class VideoQuality(val width: Int, val height: Int, val bitrate: Long) {
    val label = "${height}p"
}

internal val qualitySteps =
    listOf(
        VideoQuality(3840, 2160, 20_000_000),
        VideoQuality(2560, 1440, 12_000_000),
        VideoQuality(1920, 1080, 8_000_000),
        VideoQuality(1280, 720, 4_000_000),
        VideoQuality(854, 480, 2_000_000),
        VideoQuality(640, 360, 1_000_000),
    )

private fun channelLayout(channels: Int): String =
    when (channels) {
        1 -> "Mono"
        2 -> "Stereo"
        6 -> "5.1"
        8 -> "7.1"
        else -> "$channels channels"
    }

private fun audioDescription(track: JSONObject): String? {
    val format = (track.opt("codec") as? String)?.let { audioFormats[it] ?: it.uppercase() }
    val channels =
        (track.opt("channels") as? Number)?.toInt()?.takeIf { it > 0 }?.let(::channelLayout)
    return listOfNotNull(format, channels).joinToString(" ").takeIf { it.isNotEmpty() }
}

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
    val video: Int? = null,
    val subtitle: Int? = null,
    val sidecar: String? = null,
    val offsetMillis: Int = 0,
) {
    init {
        playbackId(fileId)
        require(audio == null || audio >= 0)
        require(video == null || video >= 0)
        require(subtitle == null || subtitle >= 0)
        require(sidecar == null || playbackId(sidecar) == sidecar)
        require(subtitle == null || sidecar == null)
        require(offsetMillis in -600_000..600_000)
        require(offsetMillis == 0 || subtitle != null || sidecar != null)
    }

    fun json(): JSONObject =
        JSONObject()
            .put("fileId", fileId)
            .put("audioTrack", audio ?: JSONObject.NULL)
            .put("videoTrack", video ?: JSONObject.NULL)
            .put("subtitleTrack", subtitle ?: JSONObject.NULL)
            .put("subtitleFileId", sidecar ?: JSONObject.NULL)
            .put("subtitleOffsetMs", offsetMillis)

    companion object {
        fun fromPlan(fileId: String, plan: JSONObject) =
            VideoSelection(
                fileId,
                audio = if (plan.isNull("audioTrack")) null else integer(plan, "audioTrack"),
                video = if (plan.isNull("videoTrack")) null else integer(plan, "videoTrack"),
                subtitle =
                    if (plan.isNull("subtitleTrack")) null else integer(plan, "subtitleTrack"),
                sidecar =
                    if (plan.isNull("subtitleFileId")) null
                    else plan.getString("subtitleFileId"),
                offsetMillis = integer(plan, "subtitleOffsetMs", -600_000, 600_000),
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
    val fileId = playbackId(value.getString("fileId"))
    val fingerprint =
        value.getString("fingerprint").also { require(it.matches(Regex("[a-f0-9]{64}"))) }
    val chapters = videoChapters(value.getJSONArray("chapters"))
    val segments = videoSegments(value.getJSONArray("segments"))
    val label: String
    val qualities: List<VideoQuality>
    val audio: List<VideoTrack>
    val videos: List<VideoTrack>
    val subtitles: List<VideoTrack>

    init {
        val streams = value.getJSONArray("tracks")
        val captions = value.getJSONArray("sidecars")
        require(streams.length() <= 256 && captions.length() <= 32)
        val audios = mutableListOf<VideoTrack>()
        val videos = mutableListOf<VideoTrack>()
        var primaryVideo: JSONObject? = null
        val subtitles = mutableListOf<VideoTrack>()
        val indices = mutableSetOf<Int>()
        for (position in 0 until streams.length()) {
            val track = streams.getJSONObject(position)
            val kind = track.getString("kind")
            val index = integer(track, "index")
            require(index >= 0 && indices.add(index))
            if (kind == "video") {
                if (primaryVideo == null) primaryVideo = track
                videos.add(
                    VideoTrack(
                        index,
                        null,
                        videoLabel(track, videos.size),
                        null,
                        flag(track, "selectable"),
                    )
                )
                continue
            }
            if (kind !in listOf("audio", "subtitle")) continue
            val language = track.opt("language") as? String
            val languageLabel = language?.let(::languageName)
            val title = (track.opt("title") as? String)?.takeIf { it.isNotEmpty() }
            val labels =
                mutableListOf(
                    title
                        ?: languageLabel
                        ?: "${if (kind == "audio") "Audio" else "Subtitle"} ${index + 1}"
                )
            val named = { text: String -> labels.first().contains(text, ignoreCase = true) }
            if (languageLabel != null && !named(languageLabel)) labels.add(languageLabel)
            if (kind == "audio") audioDescription(track)?.let(labels::add)
            for ((field, label) in
                listOf(
                    "commentary" to "Commentary",
                    "hearingImpaired" to "SDH",
                    "visualImpaired" to "Audio description",
                    "forced" to "Forced",
                )) {
                if (flag(track, field) && !named(label)) labels.add(label)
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
        this.videos = videos.toList()
        val height = (primaryVideo?.opt("height") as? Number)?.toInt() ?: 0
        qualities = qualitySteps.filter { it.height < height }
        val megabits = value.optLong("bitrate") / 1_000_000.0
        label =
            listOfNotNull(
                    primaryVideo?.let(::resolutionName),
                    primaryVideo?.let(::videoCodecName),
                    primaryVideo?.let(::hdrName),
                    if (megabits > 0) String.format(Locale.ROOT, "%.1f Mbps", megabits) else null,
                )
                .joinToString(" · ")
                .ifEmpty { "Version" }
        this.subtitles = subtitles.toList()
    }

    fun validate(selection: VideoSelection) {
        require(selection.fileId == fileId)
        require(
            selection.audio == null || audio.any { it.index == selection.audio && it.selectable }
        )
        require(
            selection.video == null || videos.any { it.index == selection.video && it.selectable }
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
