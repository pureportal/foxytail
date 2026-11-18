package net.foxytail.media.ambient

import android.media.ImageReader

internal object ScreenFrames {
    private val lock = Any()
    private var reader: ImageReader? = null
    private var frame: AmbientFrame? = null

    val capturing get() = synchronized(lock) { reader != null }

    fun attach(next: ImageReader) =
        synchronized(lock) {
            reader?.close()
            reader = next
            frame = null
        }

    fun detach() =
        synchronized(lock) {
            reader?.close()
            reader = null
            frame = null
        }

    fun latest(): AmbientFrame? =
        synchronized(lock) {
            val image = reader?.acquireLatestImage() ?: return frame
            image.use {
                val plane = it.planes[0]
                val buffer = plane.buffer
                val pixels = frame?.pixels?.takeIf { stored -> stored.size == it.width * it.height } ?: IntArray(it.width * it.height)
                for (y in 0 until it.height) {
                    var offset = y * plane.rowStride
                    for (x in 0 until it.width) {
                        pixels[y * it.width + x] =
                            (buffer.get(offset).toInt() and 0xFF shl 16) or
                                (buffer.get(offset + 1).toInt() and 0xFF shl 8) or
                                (buffer.get(offset + 2).toInt() and 0xFF)
                        offset += plane.pixelStride
                    }
                }
                AmbientFrame(it.width, it.height, pixels).also { latest -> frame = latest }
            }
        }
}
