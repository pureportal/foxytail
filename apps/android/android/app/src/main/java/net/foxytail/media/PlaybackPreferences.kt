package net.foxytail.media

import android.content.Context
import org.json.JSONObject

internal data class PlaybackPreferences(
    val autoplayNext: Boolean,
    val skipIntros: Boolean,
    val maxQuality: Int,
    val subtitleSize: Int,
    val subtitlePosition: String,
    val subtitleStyle: String,
    val subtitleColor: String,
    val subtitleFont: String,
    val bufferAhead: Int,
    val bufferBehind: Int,
) {
    init {
        require(maxQuality == 0 || qualitySteps.any { it.height == maxQuality })
        require(subtitleSize in SUBTITLE_SIZES)
        require(subtitlePosition in SUBTITLE_POSITIONS)
        require(subtitleStyle in SUBTITLE_STYLES)
        require(subtitleColor in SUBTITLE_COLORS)
        require(subtitleFont in SUBTITLE_FONTS)
        require(bufferAhead in BUFFER_AHEAD)
        require(bufferBehind in BUFFER_BEHIND)
    }

    fun json(): JSONObject =
        JSONObject()
            .put("autoplayNext", autoplayNext)
            .put("skipIntros", skipIntros)
            .put("maxQuality", maxQuality)
            .put("subtitleSize", subtitleSize)
            .put("subtitlePosition", subtitlePosition)
            .put("subtitleStyle", subtitleStyle)
            .put("subtitleColor", subtitleColor)
            .put("subtitleFont", subtitleFont)
            .put("bufferAhead", bufferAhead)
            .put("bufferBehind", bufferBehind)

    companion object {
        private const val STORE = "playback"
        private const val KEY = "preferences"
        val SUBTITLE_SIZES = listOf(75, 100, 125, 150, 200)
        val SUBTITLE_POSITIONS = listOf("bottom", "middle", "top")
        val SUBTITLE_STYLES = listOf("outline", "shadow", "box", "system")
        val SUBTITLE_COLORS = listOf("white", "yellow", "cyan", "green")
        val SUBTITLE_FONTS = listOf("sans-serif", "serif", "monospace")
        val BUFFER_AHEAD = listOf(15, 30, 60, 120)
        val BUFFER_BEHIND = listOf(0, 30, 60, 120)
        private val defaults =
            PlaybackPreferences(
                autoplayNext = true,
                skipIntros = false,
                maxQuality = 0,
                subtitleSize = 100,
                subtitlePosition = "bottom",
                subtitleStyle = "outline",
                subtitleColor = "white",
                subtitleFont = "sans-serif",
                bufferAhead = 30,
                bufferBehind = 30,
            )

        private fun parse(value: JSONObject): PlaybackPreferences =
            PlaybackPreferences(
                value.getBoolean("autoplayNext"),
                value.getBoolean("skipIntros"),
                value.getInt("maxQuality"),
                value.optInt("subtitleSize", defaults.subtitleSize),
                value.optString("subtitlePosition", defaults.subtitlePosition),
                value.optString("subtitleStyle", defaults.subtitleStyle),
                value.optString("subtitleColor", defaults.subtitleColor),
                value.optString("subtitleFont", defaults.subtitleFont),
                value.optInt("bufferAhead", defaults.bufferAhead),
                value.optInt("bufferBehind", defaults.bufferBehind),
            )

        private fun store(context: Context) =
            context.getSharedPreferences(STORE, Context.MODE_PRIVATE)

        fun read(context: Context): PlaybackPreferences =
            store(context).getString(KEY, null)?.let { parse(JSONObject(it)) } ?: defaults

        fun save(context: Context, value: String) {
            val saved = parse(JSONObject(value)).json().toString()
            val preferences = store(context)
            preferences.commitOrRestore(preferences.edit().putString(KEY, saved))
        }
    }
}
