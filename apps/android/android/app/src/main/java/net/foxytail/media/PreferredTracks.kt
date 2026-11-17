package net.foxytail.media

import org.json.JSONArray
import org.json.JSONObject

private val bitmapSubtitleCodecs = setOf("hdmv_pgs_subtitle", "dvd_subtitle", "dvb_subtitle", "xsub")

private fun JSONArray.objects() = (0 until length()).map { getJSONObject(it) }

private fun JSONObject.trackLanguage() = languageTag(opt("language") as? String)

private fun subtitleRank(track: JSONObject) =
    (if (track.getBoolean("forced")) 2 else 0) + if (track.getBoolean("hearing_impaired")) 1 else 0

internal fun preferredTracks(file: JSONObject, preferences: LanguagePreference): VideoSelection? {
    val tracks = file.getJSONArray("tracks").objects()
    val audioTracks = tracks.filter { it.getString("kind") == "audio" }
    val audioLanguage = languageTag(preferences.audio)
    val audio =
        audioTracks
            .filter {
                audioLanguage.isNotEmpty() &&
                    it.trackLanguage() == audioLanguage &&
                    !it.getBoolean("commentary") &&
                    !it.getBoolean("visual_impaired")
            }
            .let { candidates -> candidates.find { it.getBoolean("default") } ?: candidates.firstOrNull() }
    val subtitleLanguage = languageTag(preferences.subtitles)
    val spoken = audio ?: audioTracks.find { it.getBoolean("default") } ?: audioTracks.firstOrNull()
    val language = subtitleLanguage.ifEmpty { spoken?.trackLanguage().orEmpty() }
    val forcedOnly = subtitleLanguage.isEmpty()
    val audioIndex = audio?.getInt("index")
    if (language.isEmpty() || forcedOnly && !preferences.forcedSubtitles)
        return trackSelection(file, audioIndex, null, null)
    val matches = { track: JSONObject ->
        track.getBoolean("selectable") &&
            track.trackLanguage() == language &&
            (!forcedOnly || track.getBoolean("forced"))
    }
    val embedded =
        tracks
            .filter {
                it.getString("kind") == "subtitle" &&
                    it.getString("codec") !in bitmapSubtitleCodecs &&
                    matches(it)
            }
            .minByOrNull(::subtitleRank)
    val external = file.getJSONArray("sidecars").objects().filter(matches).minByOrNull(::subtitleRank)
    return when {
        embedded != null && (external == null || subtitleRank(embedded) <= subtitleRank(external)) ->
            trackSelection(file, audioIndex, embedded.getInt("index"), null)
        external != null -> trackSelection(file, audioIndex, null, external.getString("id"))
        else -> trackSelection(file, audioIndex, null, null)
    }
}

private fun trackSelection(file: JSONObject, audio: Int?, subtitle: Int?, sidecar: String?) =
    if (audio == null && subtitle == null && sidecar == null) null
    else VideoSelection(file.getString("file_id"), audio = audio, subtitle = subtitle, sidecar = sidecar)
