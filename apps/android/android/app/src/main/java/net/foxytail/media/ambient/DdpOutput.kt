package net.foxytail.media.ambient

import android.os.SystemClock
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress

internal class DdpOutput(private val host: String) {
    private var address: InetAddress? = null
    private var retryAt = 0L
    private var sequence = 0

    fun send(socket: DatagramSocket, colors: ByteArray, rgbw: Boolean) {
        val target = resolve() ?: return
        sequence = sequence % 15 + 1
        var offset = 0
        val packet = ByteArray(HEADER + MAX_DATA)
        while (offset < colors.size) {
            val length = minOf(MAX_DATA, colors.size - offset)
            val last = offset + length >= colors.size
            packet[0] = if (last) 0x41 else 0x40
            packet[1] = sequence.toByte()
            packet[2] = if (rgbw) 0x1B else 0x0B
            packet[3] = 1
            packet[4] = (offset ushr 24).toByte()
            packet[5] = (offset ushr 16).toByte()
            packet[6] = (offset ushr 8).toByte()
            packet[7] = offset.toByte()
            packet[8] = (length ushr 8).toByte()
            packet[9] = length.toByte()
            System.arraycopy(colors, offset, packet, HEADER, length)
            try {
                socket.send(DatagramPacket(packet, HEADER + length, target, PORT))
            } catch (_: IOException) {
                address = null
                retryAt = SystemClock.elapsedRealtime() + RETRY_MS
                return
            }
            offset += length
        }
    }

    private fun resolve(): InetAddress? {
        address?.let { return it }
        if (SystemClock.elapsedRealtime() < retryAt) return null
        return try {
            InetAddress.getByName(host).also { address = it }
        } catch (_: IOException) {
            retryAt = SystemClock.elapsedRealtime() + RETRY_MS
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
