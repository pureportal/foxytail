package net.foxytail.media.ambient

import android.graphics.Bitmap
import android.os.Build
import android.view.PixelCopy
import androidx.annotation.RequiresApi

@RequiresApi(Build.VERSION_CODES.O)
internal class PixelGrabber(
    private val consumer: FrameConsumer,
    private val copy: (Bitmap, PixelCopy.OnPixelCopyFinishedListener) -> Unit,
) {
    private val bitmap = Bitmap.createBitmap(WIDTH, HEIGHT, Bitmap.Config.ARGB_8888)
    private val pixels = IntArray(WIDTH * HEIGHT)
    private var copying = false
    private var next: Long? = null
    private var closed = false

    fun grab(shownAt: Long, delayMs: Long = 0) {
        consumer.handler.postDelayed({ request(shownAt) }, delayMs)
    }

    fun close() {
        consumer.handler.post { closed = true }
    }

    private fun request(shownAt: Long) {
        if (closed) return
        if (copying) {
            next = shownAt
            return
        }
        copying = true
        val requestedAt = System.nanoTime()
        try {
            copy(bitmap) { result ->
                copying = false
                if (closed) return@copy
                if (result == PixelCopy.SUCCESS) {
                    bitmap.getPixels(pixels, 0, WIDTH, 0, 0, WIDTH, HEIGHT)
                    consumer.deliver(AmbientFrame(WIDTH, HEIGHT, pixels, shownAt, requestedAt, System.nanoTime()))
                }
                next?.let {
                    next = null
                    request(it)
                }
            }
        } catch (_: IllegalArgumentException) {
            copying = false
        }
    }

    private companion object {
        const val WIDTH = 160
        const val HEIGHT = 90
    }
}
