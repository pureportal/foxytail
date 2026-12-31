package net.foxytail.media.ambient

import android.os.Build
import android.view.PixelCopy
import android.view.SurfaceView
import androidx.annotation.OptIn
import androidx.annotation.RequiresApi
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.video.VideoFrameMetadataListener

@OptIn(UnstableApi::class)
@RequiresApi(Build.VERSION_CODES.O)
internal class VideoFrames(
    private val player: ExoPlayer,
    surface: SurfaceView,
    consumer: FrameConsumer,
) : AutoCloseable {
    private val grabber =
        PixelGrabber(consumer) { bitmap, copied -> PixelCopy.request(surface, bitmap, copied, consumer.handler) }
    private val listener = VideoFrameMetadataListener { _, releaseTimeNs, _, _ -> grabber.grab(releaseTimeNs, QUEUEING_MS) }

    init {
        player.setVideoFrameMetadataListener(listener)
        grabber.grab(System.nanoTime())
    }

    override fun close() {
        player.clearVideoFrameMetadataListener(listener)
        grabber.close()
    }

    private companion object {
        const val QUEUEING_MS = 4L
    }
}
