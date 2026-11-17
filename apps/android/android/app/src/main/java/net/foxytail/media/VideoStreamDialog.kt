package net.foxytail.media

import android.app.Activity
import android.app.AlertDialog
import androidx.media3.common.Format
import androidx.media3.exoplayer.ExoPlayer
import java.util.Locale

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class VideoStreamDialog(private val activity: Activity) {
    private var dialog: AlertDialog? = null

    fun open(player: ExoPlayer, source: VideoSource?) {
        close()
        dialog =
            AlertDialog.Builder(activity)
                .setTitle(R.string.playback_stream)
                .setMessage(facts(player, source).joinToString("\n") { "${it.first}:  ${it.second}" })
                .setPositiveButton("Close", null)
                .create()
                .also { it.show() }
    }

    fun close() {
        dialog?.dismiss()
        dialog = null
    }

    private fun facts(player: ExoPlayer, source: VideoSource?): List<Pair<String, String>> {
        val video = player.videoFormat
        val audio = player.audioFormat
        val dropped = player.videoDecoderCounters?.droppedBufferCount ?: 0
        return listOfNotNull(
            "Delivery" to (source?.mode?.let { modes[it] ?: it } ?: "Offline"),
            source?.let { "Source" to it.tracks.label },
            video?.let {
                "Playing" to listOfNotNull("${it.width} × ${it.height}", codec(it)).joinToString(" · ")
            },
            video?.frameRate?.takeIf { it > 0 }?.let {
                "Frame rate" to String.format(Locale.ROOT, "%.3f fps", it)
            },
            audio?.let {
                "Audio" to
                    listOfNotNull(
                            codec(it),
                            it.channelCount.takeIf { count -> count > 0 }?.let { count -> "$count ch" },
                        )
                        .joinToString(" · ")
            },
            "Buffered" to String.format(Locale.ROOT, "%.1f s", player.totalBufferedDuration / 1000.0),
            "Dropped frames" to dropped.toString(),
        )
    }

    private fun codec(format: Format) =
        format.codecs?.substringBefore('.')?.takeIf { it.isNotEmpty() }
            ?: format.sampleMimeType?.substringAfter('/')

    private companion object {
        val modes =
            mapOf(
                "direct" to "Direct",
                "remux" to "Repackaged",
                "audio-transcode" to "Audio converted",
                "video-transcode" to "Video converted",
            )
    }
}
