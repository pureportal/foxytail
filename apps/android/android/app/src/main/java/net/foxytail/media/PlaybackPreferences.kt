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
) {
    init {
        require(languages.keys == CATEGORIES)
        require(maxQuality == 0 || qualitySteps.any { it.height == maxQuality })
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

    companion object {
        private const val STORE = "playback"
        private const val KEY = "preferences"
        private val CATEGORIES = setOf("movies", "series", "anime")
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
            )

        private fun parse(value: JSONObject): PlaybackPreferences {
            val languages = value.getJSONObject("languages")
            return PlaybackPreferences(
                CATEGORIES.associateWith { LanguagePreference.parse(languages.getJSONObject(it)) },
                value.getBoolean("autoplayNext"),
                value.getBoolean("skipIntros"),
                value.getInt("maxQuality"),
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
