package net.foxytail.media

import android.media.MediaCodecList
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject

internal fun playerCapabilities(): JSONObject {
    val mimeCodecs =
        mapOf(
            "video/avc" to "h264",
            "video/hevc" to "hevc",
            "video/av01" to "av1",
            "video/x-vnd.on2.vp9" to "vp9",
        )
    val hardware =
        MediaCodecList(MediaCodecList.ALL_CODECS).codecInfos.filter {
            !it.isEncoder && Build.VERSION.SDK_INT >= 29 && it.isHardwareAccelerated
        }
    val video =
        mimeCodecs
            .filter { (mime, _) ->
                hardware.any { codec -> codec.supportedTypes.any { it.equals(mime, true) } }
            }
            .values
    val value =
        JSONObject()
            .put("containers", JSONArray(listOf("mp4", "mkv", "webm", "mp3", "flac", "ogg", "wav")))
            .put("video_codecs", JSONArray(video.toList()))
            .put(
                "audio_codecs",
                JSONArray(listOf("aac", "mp3", "flac", "opus", "vorbis", "pcm_s16le")),
            )
            .put("hdr", false)
            .put("max_bitrate", 0)
            .put("max_width", 1920)
            .put("max_height", 1080)
    return value
}
