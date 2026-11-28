package net.foxytail.media

import android.content.Context
import org.json.JSONObject

internal data class LanguagePreference(
    val audio: String,
    val subtitles: String,
    val forcedSubtitles: Boolean,
) {
    init {
        require(audio.length <= 32 && subtitles.length <= 32)
    }

    fun json(): JSONObject =
        JSONObject()
            .put("audioLanguage", audio)
            .put("subtitleLanguage", subtitles)
            .put("forcedSubtitles", forcedSubtitles)

    companion object {
        fun parse(value: JSONObject) =
            LanguagePreference(
                value.getString("audioLanguage"),
                value.getString("subtitleLanguage"),
                value.getBoolean("forcedSubtitles"),
            )
    }
}

internal data class PlaybackPreferences(
    val languages: Map<String, LanguagePreference>,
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
        require(languages.keys == CATEGORIES)
        require(maxQuality == 0 || qualitySteps.any { it.height == maxQuality })
        require(subtitleSize in SUBTITLE_SIZES)
        require(subtitlePosition in SUBTITLE_POSITIONS)
        require(subtitleStyle in SUBTITLE_STYLES)
        require(subtitleColor in SUBTITLE_COLORS)
        require(subtitleFont in SUBTITLE_FONTS)
        require(bufferAhead in BUFFER_AHEAD)
        require(bufferBehind in BUFFER_BEHIND)
    }

    fun languages(item: JSONObject): LanguagePreference =
        languages.getValue(
            when {
                item.optString("category") == "anime" -> "anime"
                item.getString("kind") == "movie" -> "movies"
                else -> "series"
            }
        )

    fun json(): JSONObject =
        JSONObject()
            .put("languages", JSONObject(languages.mapValues { it.value.json() }))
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
        private val CATEGORIES = setOf("movies", "series", "anime")
        val SUBTITLE_SIZES = listOf(75, 100, 125, 150, 200)
        val SUBTITLE_POSITIONS = listOf("bottom", "middle", "top")
        val SUBTITLE_STYLES = listOf("outline", "shadow", "box", "system")
        val SUBTITLE_COLORS = listOf("white", "yellow", "cyan", "green")
        val SUBTITLE_FONTS = listOf("sans-serif", "serif", "monospace")
        val BUFFER_AHEAD = listOf(15, 30, 60, 120)
        val BUFFER_BEHIND = listOf(0, 30, 60, 120)
        private val defaults =
            PlaybackPreferences(
                mapOf(
                    "movies" to LanguagePreference("en", "", false),
                    "series" to LanguagePreference("en", "", false),
                    "anime" to LanguagePreference("ja", "en", true),
                ),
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

        private fun parse(value: JSONObject): PlaybackPreferences {
            val languages = value.getJSONObject("languages")
            return PlaybackPreferences(
                CATEGORIES.associateWith { LanguagePreference.parse(languages.getJSONObject(it)) },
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
        }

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
