package net.foxytail.media.ambient

import java.io.ByteArrayOutputStream
import java.net.InetSocketAddress
import java.net.Socket
import org.json.JSONException
import org.json.JSONObject

internal object WledHttp {
    fun get(host: String, path: String) = JSONObject(request(host, "GET", path, null))

    fun post(host: String, path: String, body: JSONObject) {
        request(host, "POST", path, body.toString())
    }

    fun roundTrip(host: String): Float {
        val started = System.nanoTime()
        Socket().use { it.connect(InetSocketAddress(host, 80), TIMEOUT_MS) }
        return (System.nanoTime() - started) / 1_000_000f
    }

    private fun request(host: String, method: String, path: String, body: String?): String =
        Socket().use { socket ->
            socket.connect(InetSocketAddress(host, 80), TIMEOUT_MS)
            socket.soTimeout = TIMEOUT_MS
            val payload = body?.toByteArray() ?: ByteArray(0)
            val headers =
                buildString {
                    append("$method $path HTTP/1.0\r\nHost: $host\r\nConnection: close\r\n")
                    if (body != null) append("Content-Type: application/json\r\nContent-Length: ${payload.size}\r\n")
                    append("\r\n")
                }
            socket.getOutputStream().apply {
                write(headers.toByteArray())
                write(payload)
                flush()
            }
            val response = read(socket).toString(Charsets.UTF_8)
            val split = response.indexOf("\r\n\r\n")
            if (split < 0 || !response.startsWith("HTTP/1.") || response.substringBefore("\r\n").split(" ").getOrNull(1) != "200")
                throw JSONException("$host is not a WLED controller.")
            response.substring(split + 4)
        }

    private fun read(socket: Socket): ByteArray {
        val input = socket.getInputStream()
        val response = ByteArrayOutputStream()
        val chunk = ByteArray(2048)
        while (!complete(response.toByteArray())) {
            val read = input.read(chunk)
            if (read < 0) break
            response.write(chunk, 0, read)
        }
        return response.toByteArray()
    }

    private fun complete(response: ByteArray): Boolean {
        val text = response.toString(Charsets.ISO_8859_1)
        val end = text.indexOf("\r\n\r\n")
        if (end < 0) return false
        val length =
            text.substring(0, end).lineSequence().firstNotNullOfOrNull { line ->
                line.substringBefore(":", "").takeIf { it.equals("content-length", ignoreCase = true) }
                    ?.let { line.substringAfter(":").trim().toIntOrNull() }
            } ?: return false
        return response.size >= end + 4 + length
    }

    private const val TIMEOUT_MS = 3000
}
