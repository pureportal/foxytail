package net.foxytail.media.ambient

import java.net.InetSocketAddress
import java.net.Socket
import org.json.JSONException
import org.json.JSONObject

internal object WledInspector {
    fun inspect(host: String): JSONObject {
        val body =
            Socket().use { socket ->
                socket.connect(InetSocketAddress(host, 80), TIMEOUT_MS)
                socket.soTimeout = TIMEOUT_MS
                socket.getOutputStream().write("GET /json/info HTTP/1.0\r\nHost: $host\r\nConnection: close\r\n\r\n".toByteArray())
                val response = socket.getInputStream().readBytes().toString(Charsets.UTF_8)
                val split = response.indexOf("\r\n\r\n")
                if (split < 0 || !response.startsWith("HTTP/1.") || response.substringBefore("\r\n").split(" ").getOrNull(1) != "200")
                    throw JSONException("$host is not a WLED controller.")
                response.substring(split + 4)
            }
        val info = JSONObject(body)
        val leds = info.getJSONObject("leds")
        val matrix = leds.optJSONObject("matrix")
        val capabilities = leds.optInt("lc", 1)
        return JSONObject()
            .put("name", info.optString("name").ifBlank { host })
            .put("ledCount", leds.getInt("count"))
            .put("rgbw", leds.optBoolean("rgbw", capabilities and 2 != 0))
            .put(
                "matrix",
                matrix?.takeIf { it.optInt("w") > 1 && it.optInt("h") > 1 }?.let {
                    JSONObject().put("width", it.getInt("w")).put("height", it.getInt("h"))
                } ?: JSONObject.NULL,
            )
    }

    private const val TIMEOUT_MS = 3000
}
