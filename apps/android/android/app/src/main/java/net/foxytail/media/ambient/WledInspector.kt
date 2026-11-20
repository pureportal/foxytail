package net.foxytail.media.ambient

import org.json.JSONObject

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
}
