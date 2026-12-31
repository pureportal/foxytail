package net.foxytail.media.ambient

import android.content.Context
import org.json.JSONObject

internal class AmbientTarget(
    val id: String,
    val name: String,
    val host: String,
    val rgbw: Boolean,
    val zones: FloatArray,
) {
    val ledCount get() = zones.size / 4

    fun sameLayout(other: AmbientTarget) = rgbw == other.rgbw && zones.contentEquals(other.zones)
}

internal data class AmbientConfig(
    val enabled: Boolean,
    val screen: Boolean,
    val brightness: Float,
    val smoothing: Float,
    val delay: Long,
    val blackBars: Boolean,
    val targets: List<AmbientTarget>,
)

internal object AmbientStore {
    private const val PREFERENCES = "ambient"
    private const val SETTINGS = "settings"
    private const val ZONES = "zones"
    const val DELAY_LIMIT = 500L

    private fun preferences(context: Context) =
        context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

    fun settings(context: Context): String = preferences(context).getString(SETTINGS, null) ?: ""

    fun save(context: Context, settings: String, zones: String): AmbientConfig {
        val config = parse(JSONObject(settings), JSONObject(zones))
        check(preferences(context).edit().putString(SETTINGS, settings).putString(ZONES, zones).commit()) {
            "Ambient light settings could not be saved."
        }
        return config
    }

    fun update(context: Context, change: (JSONObject) -> Unit): AmbientConfig? {
        val stored = settings(context).ifEmpty { return null }
        val settings = JSONObject(stored).also(change)
        return save(context, settings.toString(), preferences(context).getString(ZONES, null) ?: "{}")
    }

    fun config(context: Context): AmbientConfig? {
        val stored = preferences(context)
        val settings = stored.getString(SETTINGS, null) ?: return null
        return parse(JSONObject(settings), JSONObject(stored.getString(ZONES, null) ?: "{}"))
    }

    private fun parse(settings: JSONObject, zones: JSONObject): AmbientConfig {
        val controllers = settings.optJSONArray("controllers")
        val targets =
            (0 until (controllers?.length() ?: 0)).mapNotNull { index ->
                val controller = controllers!!.getJSONObject(index)
                val id = controller.getString("id")
                val values = zones.optJSONArray(id) ?: return@mapNotNull null
                AmbientTarget(
                    id,
                    controller.getString("name"),
                    controller.getString("host"),
                    controller.optBoolean("rgbw"),
                    FloatArray(values.length()) { values.getDouble(it).toFloat() },
                )
            }
        return AmbientConfig(
            enabled = settings.optBoolean("enabled", true),
            screen = settings.optString("mode") == "screen",
            brightness = settings.optInt("brightness", 100).coerceIn(10, 100) / 100f,
            smoothing = settings.optInt("smoothingMs", 60).coerceIn(0, 1000) / 1000f,
            delay = settings.optLong("delayMs", 0).coerceIn(0, DELAY_LIMIT),
            blackBars = settings.optBoolean("blackBars", true),
            targets = targets,
        )
    }
}
