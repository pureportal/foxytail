package net.foxytail.media.ambient

import java.io.IOException
import org.json.JSONException
import org.json.JSONObject

internal class WledReach(val roundTripMs: Float, val refreshRate: Int?, val signal: Int?, val receiving: Boolean)

internal object WledInspector {
    fun inspect(host: String): JSONObject {
        val info = WledHttp.get(host, "/json/info")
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

    fun reach(host: String): WledReach? =
        try {
            val roundTripMs = WledHttp.roundTrip(host)
            val info = WledHttp.get(host, "/json/info")
            WledReach(
                roundTripMs,
                info.optJSONObject("leds")?.optInt("fps")?.takeIf { it > 0 },
                info.optJSONObject("wifi")?.optInt("signal")?.takeIf { it > 0 },
                info.optBoolean("live"),
            )
        } catch (_: IOException) {
            null
        } catch (_: JSONException) {
            null
        }
}
