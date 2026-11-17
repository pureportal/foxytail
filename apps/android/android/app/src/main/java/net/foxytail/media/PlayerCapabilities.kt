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
import androidx.media3.common.MimeTypes
import androidx.media3.exoplayer.audio.AudioCapabilities
import org.json.JSONArray
import org.json.JSONObject

internal val movieAudio: AudioAttributes =
    AudioAttributes.Builder()
        .setUsage(C.USAGE_MEDIA)
        .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
        .build()

internal val musicAudio: AudioAttributes =
    AudioAttributes.Builder()
        .setUsage(C.USAGE_MEDIA)
        .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
        .build()

private class SurroundCodec(val name: String, val mimes: List<String>, val encodings: List<Int>)

private val surroundCodecs =
    listOf(
        SurroundCodec("ac3", listOf(MimeTypes.AUDIO_AC3), listOf(C.ENCODING_AC3)),
        SurroundCodec(
            "eac3",
            listOf(MimeTypes.AUDIO_E_AC3, MimeTypes.AUDIO_E_AC3_JOC),
            listOf(C.ENCODING_E_AC3, C.ENCODING_E_AC3_JOC),
        ),
        SurroundCodec(
            "dts",
            listOf(MimeTypes.AUDIO_DTS, MimeTypes.AUDIO_DTS_HD),
            listOf(C.ENCODING_DTS, C.ENCODING_DTS_HD),
        ),
        SurroundCodec("truehd", listOf(MimeTypes.AUDIO_TRUEHD), listOf(C.ENCODING_DOLBY_TRUEHD)),
    )

private val decodedAudio =
    listOf("aac", "mp3", "flac", "opus", "vorbis", "pcm_s16le", "pcm_s24le", "pcm_s32le", "pcm_f32le")

private val videoCodecs =
    mapOf(
        MimeTypes.VIDEO_H264 to "h264",
        MimeTypes.VIDEO_H265 to "hevc",
        MimeTypes.VIDEO_AV1 to "av1",
        "video/x-vnd.on2.vp9" to "vp9",
        MimeTypes.VIDEO_MPEG2 to "mpeg2video",
    )

private val dolbyVisionBaseLayers =
    mapOf(
        4 to MimeTypes.VIDEO_H265,
        8 to MimeTypes.VIDEO_H265,
        9 to MimeTypes.VIDEO_H264,
        10 to MimeTypes.VIDEO_AV1,
    )

private val hdrProfiles =
    setOf(CodecProfileLevel.HEVCProfileMain10, CodecProfileLevel.HEVCProfileMain10HDR10)

private val hdrDisplayTypes =
    setOf(
        Display.HdrCapabilities.HDR_TYPE_HDR10,
        Display.HdrCapabilities.HDR_TYPE_HLG,
        Display.HdrCapabilities.HDR_TYPE_HDR10_PLUS,
    )

private val decodedSizes = listOf(7680 to 4320, 4096 to 2160, 3840 to 2160, 2560 to 1440, 1920 to 1080)

private val softwareDecoderPrefixes = listOf("omx.google.", "omx.ffmpeg.", "c2.android.", "c2.google.")

private val embeddedSubtitleCodecs = listOf("hdmv_pgs_subtitle", "dvd_subtitle", "dvb_subtitle")

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
private fun surroundAudio(context: Context, decoders: List<String>): List<String> {
    val passthrough = AudioCapabilities.getCapabilities(context, movieAudio, null)
    return surroundCodecs
        .filter { codec ->
            codec.encodings.any { passthrough.supportsEncoding(it) } ||
                codec.mimes.any { mime -> decoders.any { it.equals(mime, true) } }
        }
        .map { it.name }
}

private fun MediaCodecInfo.decodes(mime: String) = supportedTypes.any { it.equals(mime, true) }

private fun MediaCodecInfo.hardwareAccelerated(): Boolean {
    if (Build.VERSION.SDK_INT >= 29) return isHardwareAccelerated
    val codec = name.lowercase()
    return (codec.startsWith("omx.") || codec.startsWith("c2.")) &&
        softwareDecoderPrefixes.none(codec::startsWith) &&
        !codec.contains(".sw.") &&
        !codec.endsWith("swvdec")
}

private fun maximumSize(hardware: List<MediaCodecInfo>, mimes: List<String>) =
    decodedSizes.firstOrNull { (width, height) ->
        hardware.any { codec ->
            mimes.any { mime ->
                codec.decodes(mime) &&
                    codec.getCapabilitiesForType(mime).videoCapabilities
                        ?.isSizeSupported(width, height) == true
            }
        }
    } ?: decodedSizes.last()

@Suppress("DEPRECATION")
private fun displayHdrTypes(display: Display): IntArray =
    if (Build.VERSION.SDK_INT >= 34)
        display.supportedModes.flatMap { it.supportedHdrTypes.toList() }.toIntArray()
    else display.hdrCapabilities?.supportedHdrTypes ?: intArrayOf()

private fun hdrOutput(displayTypes: IntArray, hardware: List<MediaCodecInfo>) =
    displayTypes.any { it in hdrDisplayTypes } &&
        hardware.any { codec ->
            codec.decodes(MimeTypes.VIDEO_H265) &&
                codec.getCapabilitiesForType(MimeTypes.VIDEO_H265).profileLevels.any {
                    it.profile in hdrProfiles
                }
        }

private fun dolbyVisionProfiles(displayTypes: IntArray, hardware: List<MediaCodecInfo>): List<Int> {
    val native =
        if (Display.HdrCapabilities.HDR_TYPE_DOLBY_VISION in displayTypes)
            hardware
                .filter { it.decodes(MimeTypes.VIDEO_DOLBY_VISION) }
                .flatMap { codec ->
                    codec.getCapabilitiesForType(MimeTypes.VIDEO_DOLBY_VISION).profileLevels.map {
                        Integer.numberOfTrailingZeros(it.profile)
                    }
                }
        else emptyList()
    val baseLayer =
        dolbyVisionBaseLayers.filterValues { mime -> hardware.any { it.decodes(mime) } }.keys
    return (native + baseLayer).distinct().sorted()
}

internal fun playerCapabilities(context: Context): JSONObject {
    val display =
        context.getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY)
    val decoders = MediaCodecList(MediaCodecList.ALL_CODECS).codecInfos.filter { !it.isEncoder }
    val hardware = decoders.filter { it.hardwareAccelerated() }
    val video = videoCodecs.filterKeys { mime -> hardware.any { it.decodes(mime) } }
    val (maxWidth, maxHeight) = maximumSize(hardware, video.keys.toList())
    val hdrTypes = displayHdrTypes(display)
    return JSONObject()
        .put("containers", JSONArray(listOf("mp4", "mkv", "webm", "mp3", "flac", "ogg", "wav")))
        .put("video_codecs", JSONArray(video.values.toList()))
        .put(
            "audio_codecs",
            JSONArray(
                decodedAudio + surroundAudio(context, decoders.flatMap { it.supportedTypes.toList() })
            ),
        )
        .put("hdr", hdrOutput(hdrTypes, hardware))
        .put("dolby_vision", JSONArray(dolbyVisionProfiles(hdrTypes, hardware)))
        .put("max_bitrate", 0)
        .put("max_width", maxWidth)
        .put("max_height", maxHeight)
}

internal fun videoCapabilities(context: Context): JSONObject =
    playerCapabilities(context)
        .put("track_selection", true)
        .put("subtitle_codecs", JSONArray(embeddedSubtitleCodecs))
