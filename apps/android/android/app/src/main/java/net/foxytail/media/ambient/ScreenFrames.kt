package net.foxytail.media.ambient

import android.media.Image
import android.media.ImageReader

internal object ScreenFrames : FrameSource {
    private var reader: ImageReader? = null
    private var consumer: FrameConsumer? = null
    private var pixels = IntArray(0)

    val capturing @Synchronized get() = reader != null

    @Synchronized
    override fun start(consumer: FrameConsumer) {
        this.consumer = consumer
        listen()
    }

    @Synchronized
    override fun stop() {
        consumer = null
        listen()
    }

    @Synchronized
    fun attach(next: ImageReader?) {
        reader?.close()
        reader = next
        if (next == null) consumer?.let { it.handler.post { it.deliver(null) } } else listen()
    }

    private fun listen() {
        val watching = consumer
        if (watching == null) reader?.setOnImageAvailableListener(null, null)
        else
            reader?.setOnImageAvailableListener(
                { source -> latest(source)?.let(watching.deliver) },
                watching.handler,
            )
    }

    @Synchronized
    private fun latest(source: ImageReader): AmbientFrame? {
        if (source !== reader) return null
        val requestedAt = System.nanoTime()
        return source.acquireLatestImage()?.use { read(it, requestedAt) }
    }

    private fun read(image: Image, requestedAt: Long): AmbientFrame {
        val plane = image.planes[0]
        val colors = plane.buffer.asIntBuffer()
        val stride = plane.rowStride / Int.SIZE_BYTES
        val (width, height) = image.width to image.height
        if (pixels.size != width * height) pixels = IntArray(width * height)
        for (y in 0 until height) {
            colors.position(y * stride)
            colors.get(pixels, y * width, width)
        }
        for (index in pixels.indices) {
            val color = pixels[index]
            pixels[index] = (color and 0xFF shl 16) or (color and 0xFF00) or (color ushr 16 and 0xFF)
        }
        return AmbientFrame(width, height, pixels, image.timestamp, requestedAt, System.nanoTime())
    }
}
