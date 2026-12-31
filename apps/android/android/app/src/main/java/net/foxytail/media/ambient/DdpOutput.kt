package net.foxytail.media.ambient

import android.os.SystemClock
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress

internal class DdpOutput(private val host: String) {
    private val data = ByteArray(HEADER + MAX_DATA)
    private var packet: DatagramPacket? = null
    private var retryAt = 0L
    private var sequence = 0

    fun send(socket: DatagramSocket, colors: ByteArray, rgbw: Boolean) {
        val target = packet ?: resolve() ?: return
        sequence = sequence % 15 + 1
        var offset = 0
        while (offset < colors.size) {
            val length = minOf(MAX_DATA, colors.size - offset)
            val last = offset + length >= colors.size
            data[0] = if (last) 0x41 else 0x40
            data[1] = sequence.toByte()
            data[2] = if (rgbw) 0x1B else 0x0B
            data[3] = 1
            data[4] = (offset ushr 24).toByte()
            data[5] = (offset ushr 16).toByte()
            data[6] = (offset ushr 8).toByte()
            data[7] = offset.toByte()
            data[8] = (length ushr 8).toByte()
            data[9] = length.toByte()
            colors.copyInto(data, HEADER, offset, offset + length)
            target.length = HEADER + length
            try {
                socket.send(target)
            } catch (_: IOException) {
                packet = null
                retryAt = SystemClock.uptimeMillis() + RETRY_MS
                return
            }
            offset += length
        }
    }

    private fun resolve(): DatagramPacket? {
        if (SystemClock.uptimeMillis() < retryAt) return null
        return try {
            DatagramPacket(data, data.size, InetAddress.getByName(host), PORT).also { packet = it }
        } catch (_: IOException) {
            retryAt = SystemClock.uptimeMillis() + RETRY_MS
            null
        }
    }

    private companion object {
        const val PORT = 4048
        const val HEADER = 10
        const val MAX_DATA = 1440
        const val RETRY_MS = 5000L
    }
}
