package net.foxytail.media

import android.content.Context
import android.hardware.display.DisplayManager
import android.media.MediaCodecInfo
import android.media.MediaCodecInfo.CodecProfileLevel
import android.media.MediaCodecList
import android.os.Build
import android.view.Display
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.exoplayer.audio.AudioCapabilities
import org.json.JSONArray
import org.json.JSONObject

private val surroundCodecs =
    listOf(
        Triple("ac3", "audio/ac3", C.ENCODING_AC3),
        Triple("eac3", "audio/eac3", C.ENCODING_E_AC3),
        Triple("dts", "audio/vnd.dts", C.ENCODING_DTS),
        Triple("truehd", "audio/true-hd", C.ENCODING_DOLBY_TRUEHD),
    )

private val videoCodecs =
    mapOf(
        "video/avc" to "h264",
        "video/hevc" to "hevc",
        "video/av01" to "av1",
        "video/x-vnd.on2.vp9" to "vp9",
    )

private val hdrProfiles =
    setOf(CodecProfileLevel.HEVCProfileMain10, CodecProfileLevel.HEVCProfileMain10HDR10)

private val hdrDisplayTypes =
    setOf(Display.HdrCapabilities.HDR_TYPE_HDR10, Display.HdrCapabilities.HDR_TYPE_HLG)

private const val FULL_HD_WIDTH = 1920
private const val FULL_HD_HEIGHT = 1080

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
private fun surroundAudio(context: Context, decoders: List<String>): List<String> {
    val passthrough = AudioCapabilities.getCapabilities(context, AudioAttributes.DEFAULT, null)
    return surroundCodecs
        .filter { (_, mime, encoding) ->
            passthrough.supportsEncoding(encoding) || decoders.any { it.equals(mime, true) }
        }
        .map { it.first }
}

private fun MediaCodecInfo.decodes(mime: String) = supportedTypes.any { it.equals(mime, true) }

private fun maximumSize(display: Display, hardware: List<MediaCodecInfo>, mimes: List<String>) =
    display.supportedModes
        .map { maxOf(it.physicalWidth, it.physicalHeight) to minOf(it.physicalWidth, it.physicalHeight) }
        .filter { (width, height) -> width > FULL_HD_WIDTH || height > FULL_HD_HEIGHT }
        .sortedByDescending { (width, height) -> width * height }
        .firstOrNull { (width, height) ->
            mimes.all { mime ->
                hardware.any { codec ->
                    codec.decodes(mime) &&
                        codec.getCapabilitiesForType(mime).videoCapabilities
                            ?.isSizeSupported(width, height) == true
                }
            }
        } ?: (FULL_HD_WIDTH to FULL_HD_HEIGHT)

private fun hdrOutput(display: Display, hardware: List<MediaCodecInfo>): Boolean {
    val displayTypes =
        if (Build.VERSION.SDK_INT >= 34) display.mode.supportedHdrTypes
        else @Suppress("DEPRECATION") display.hdrCapabilities?.supportedHdrTypes ?: intArrayOf()
    return displayTypes.any { it in hdrDisplayTypes } &&
        hardware.any { codec ->
            codec.decodes("video/hevc") &&
                codec.getCapabilitiesForType("video/hevc").profileLevels.any {
                    it.profile in hdrProfiles
                }
        }
}

internal fun playerCapabilities(context: Context): JSONObject {
    val display =
        context.getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY)
    val decoders = MediaCodecList(MediaCodecList.ALL_CODECS).codecInfos.filter { !it.isEncoder }
    val hardware = decoders.filter { Build.VERSION.SDK_INT >= 29 && it.isHardwareAccelerated }
    val video = videoCodecs.filterKeys { mime -> hardware.any { it.decodes(mime) } }
    val (maxWidth, maxHeight) = maximumSize(display, hardware, video.keys.toList())
    return JSONObject()
        .put("containers", JSONArray(listOf("mp4", "mkv", "webm", "mp3", "flac", "ogg", "wav")))
        .put("video_codecs", JSONArray(video.values.toList()))
        .put(
            "audio_codecs",
            JSONArray(
                listOf("aac", "mp3", "flac", "opus", "vorbis", "pcm_s16le") +
                    surroundAudio(context, decoders.flatMap { it.supportedTypes.toList() })
            ),
        )
        .put("hdr", hdrOutput(display, hardware))
        .put("max_bitrate", 0)
        .put("max_width", maxWidth)
        .put("max_height", maxHeight)
}
