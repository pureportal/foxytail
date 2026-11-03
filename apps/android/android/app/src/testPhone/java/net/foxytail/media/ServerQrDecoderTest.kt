package net.foxytail.media

import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import java.nio.ByteBuffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class ServerQrDecoderTest {
    private fun encoded(value: String, pixelStride: Int = 1, rotated: Boolean = false): Triple<ByteBuffer, Int, Int> {
        val matrix = QRCodeWriter().encode(value, BarcodeFormat.QR_CODE, 384, 384,
            mapOf(EncodeHintType.CHARACTER_SET to "UTF-8"))
        val stride = matrix.width * pixelStride + 16
        val offset = 7
        val buffer = ByteBuffer.allocate(offset + matrix.height * stride)
        for (y in 0 until matrix.height) for (x in 0 until matrix.width) {
            val black = if (rotated) matrix[y, matrix.width - 1 - x] else matrix[x, y]
            buffer.put(offset + y * stride + x * pixelStride, if (black) 0 else 255.toByte())
        }
        buffer.position(offset)
        return Triple(buffer, matrix.width, stride)
    }

    @Test
    fun paddedCameraRowsPreserveTheBufferPosition() {
        val payload = "https://media.example:8443"
        val (buffer, size, stride) = encoded(payload)
        assertEquals(payload, ServerQrDecoder().decode(buffer, size, size, stride, 1))
        assertEquals(7, buffer.position())
    }

    @Test
    fun pixelStrideRotationAndUnicodeAreDecoded() {
        val payload = "https://b\u00fccher.example"
        val (buffer, size, stride) = encoded(payload, 2, true)
        assertEquals(payload, ServerQrDecoder().decode(buffer, size, size, stride, 2))
    }

    @Test
    fun aFrameWithoutACodeDoesNotReuseThePreviousResult() {
        val payload = "https://media.example"
        val (buffer, size, stride) = encoded(payload)
        val decoder = ServerQrDecoder()
        assertEquals(payload, decoder.decode(buffer, size, size, stride, 1))
        assertNull(decoder.decode(ByteBuffer.wrap(ByteArray(size * size) { 255.toByte() }), size, size, size, 1))
    }

    @Test
    fun invalidCameraPlaneBoundsAreRejected() {
        for (values in listOf(intArrayOf(0, 10, 10, 1), intArrayOf(10, 10, 2, 1), intArrayOf(10, 10, 10, 0), intArrayOf(4096, 4096, 4096, 1), intArrayOf(10, 10, Int.MAX_VALUE, 1))) {
            assertThrows(IllegalArgumentException::class.java) {
                ServerQrDecoder().decode(ByteBuffer.allocate(100), values[0], values[1], values[2], values[3])
            }
        }
    }

    @Test
    fun anOffCenterCodeInALandscapeCameraFrameIsDecoded() {
        val payload = "https://10.0.2.2:18496"
        val matrix = QRCodeWriter().encode(payload, BarcodeFormat.QR_CODE, 240, 240)
        val frame = ByteBuffer.wrap(ByteArray(640 * 480) { 255.toByte() })
        for (y in 0 until matrix.height) for (x in 0 until matrix.width) {
            frame.put((y + 32) * 640 + x + 32, if (matrix[x, y]) 0 else 255.toByte())
        }
        assertEquals(payload, ServerQrDecoder().decode(frame, 640, 480, 640, 1))
    }

    @Test
    fun oversizedCodesAreNotReturnedToTheClient() {
        val (buffer, size, stride) = encoded("a".repeat(2049))
        assertNull(ServerQrDecoder().decode(buffer, size, size, stride, 1))
    }
}
