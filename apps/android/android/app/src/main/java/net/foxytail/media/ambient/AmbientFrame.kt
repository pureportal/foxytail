package net.foxytail.media.ambient

import android.os.Handler

internal class AmbientFrame(
    val width: Int,
    val height: Int,
    val pixels: IntArray,
    val shownAt: Long,
    val requestedAt: Long,
    val readAt: Long,
)

internal class FrameConsumer(val handler: Handler, val deliver: (AmbientFrame?) -> Unit)

internal interface FrameSource {
    fun start(consumer: FrameConsumer)

    fun stop()
}
