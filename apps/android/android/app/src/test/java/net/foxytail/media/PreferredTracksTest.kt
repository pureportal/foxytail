package net.foxytail.media

import android.app.Application
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class PreferredTracksTest {
    private val fileId = "af10c167-284e-49c3-9fda-b02f1c8fb36a"
    private val sidecarId = "bf10c167-284e-49c3-9fda-b02f1c8fb36a"

    private fun track(
        index: Int,
        kind: String,
        codec: String,
        language: String? = null,
        default: Boolean = false,
        forced: Boolean = false,
        commentary: Boolean = false,
        selectable: Boolean = true,
    ) =
        JSONObject()
            .put("index", index)
            .put("kind", kind)
            .put("codec", codec)
            .put("language", language ?: JSONObject.NULL)
            .put("default", default)
            .put("forced", forced)
            .put("hearing_impaired", false)
            .put("visual_impaired", false)
            .put("commentary", commentary)
            .put("selectable", selectable)

    private fun file(tracks: List<JSONObject>, sidecars: List<JSONObject> = emptyList()) =
        JSONObject()
            .put("file_id", fileId)
            .put("tracks", JSONArray(tracks))
            .put("sidecars", JSONArray(sidecars))

    private fun choose(file: JSONObject, audio: String, subtitles: String, forced: Boolean = true) =
        preferredTracks(file, LanguagePreference(audio, subtitles, forced))

    private fun selection(audio: Int? = null, subtitle: Int? = null, sidecar: String? = null) =
        VideoSelection(fileId, audio = audio, subtitle = subtitle, sidecar = sidecar)

    @Test
    fun forcedSubtitlesInTheSpokenLanguageTurnOnUnlessOff() {
        val source =
            file(
                listOf(
                    track(0, "video", "h264"),
                    track(1, "audio", "aac", "eng", default = true),
                    track(2, "audio", "aac", "ger"),
                    track(3, "subtitle", "subrip", "eng"),
                    track(4, "subtitle", "subrip", "eng", forced = true),
                    track(5, "subtitle", "subrip", "ger", forced = true),
                    track(6, "subtitle", "hdmv_pgs_subtitle", "fre", forced = true),
                )
            )
        assertEquals(selection(subtitle = 4), choose(source, "", ""))
        assertEquals(selection(audio = 2, subtitle = 5), choose(source, "de", ""))
        assertNull(choose(source, "", "", forced = false))
        assertEquals(selection(subtitle = 3), choose(source, "", "en"))
        assertEquals(selection(subtitle = 4), choose(source, "fr", ""))
    }

    @Test
    fun preferredLanguagesAvoidCommentaryForcedAndBitmapCaptions() {
        val source =
            file(
                listOf(
                    track(0, "video", "h264"),
                    track(1, "audio", "aac", "eng", default = true),
                    track(2, "audio", "aac", "ger", commentary = true),
                    track(3, "audio", "ac3", "deu"),
                    track(4, "subtitle", "hdmv_pgs_subtitle", "ger"),
                    track(5, "subtitle", "subrip", "deu", forced = true),
                    track(6, "subtitle", "subrip", "ger"),
                    track(7, "subtitle", "hdmv_pgs_subtitle", "fra"),
                    track(8, "subtitle", "eia_608", "ita", selectable = false),
                ),
                listOf(
                    JSONObject()
                        .put("id", sidecarId)
                        .put("language", "es")
                        .put("forced", false)
                        .put("hearing_impaired", false)
                        .put("selectable", true)
                ),
            )
        assertNull(choose(source, "", ""))
        assertEquals(selection(audio = 3, subtitle = 6), choose(source, "de", "de"))
        assertEquals(selection(sidecar = sidecarId), choose(source, "", "spa"))
        assertNull(choose(source, "", "fr"))
        assertNull(choose(source, "kor", "it"))
    }
}
