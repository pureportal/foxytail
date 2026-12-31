package net.foxytail.media

import org.json.JSONException
import org.json.JSONObject

internal fun problemReason(text: String): String? =
    try {
        JSONObject(text).run { optString("reason").ifEmpty { getString("code") } }
    } catch (_: JSONException) {
        null
    }
