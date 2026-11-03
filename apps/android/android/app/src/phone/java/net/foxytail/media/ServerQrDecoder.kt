package net.foxytail.media

import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.ReaderException
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import java.nio.ByteBuffer

internal class ServerQrDecoder {
    private val reader = QRCodeReader()
    private val hints = mapOf(DecodeHintType.TRY_HARDER to true)

    fun decode(buffer: ByteBuffer, width: Int, height: Int, rowStride: Int, pixelStride: Int): String? {
        require(width in 1..4096 && height in 1..4096 && width.toLong() * height <= 4_194_304)
        require(pixelStride in 1..4 && rowStride.toLong() >= (width - 1L) * pixelStride + 1)
        val required = (height - 1L) * rowStride + (width - 1L) * pixelStride + 1
        require(required <= buffer.remaining())
        val pixels = ByteArray(width * height)
        val source = buffer.duplicate()
        val start = source.position()
        for (row in 0 until height) {
            val offset = start + row * rowStride
            if (pixelStride == 1) {
                source.position(offset)
                source.get(pixels, row * width, width)
            } else {
                for (column in 0 until width) pixels[row * width + column] = source.get(offset + column * pixelStride)
            }
        }
        val luminance = PlanarYUVLuminanceSource(pixels, width, height, 0, 0, width, height, false)
        return try {
            reader.decode(BinaryBitmap(HybridBinarizer(luminance)), hints).text.takeIf { it.length in 1..2048 }
        } catch (_: ReaderException) {
            null
        } finally {
            reader.reset()
        }
    }
}
