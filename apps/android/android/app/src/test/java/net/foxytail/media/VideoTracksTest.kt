package net.foxytail.media

import android.app.Application
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class VideoTracksTest {
    private val file = "af10c167-284e-49c3-9fda-b02f1c8fb36a"
    private val caption = "bf10c167-284e-49c3-9fda-b02f1c8fb36a"

    private fun stream(index: Int, kind: String, selectable: Boolean) =
        JSONObject()
            .put("index", index)
            .put("kind", kind)
            .put("language", "eng")
            .put("title", "English")
            .put("codec", if (kind == "audio") "eac3" else "subrip")
            .put("channels", if (kind == "audio") 6 else 0)
            .put("commentary", kind == "audio")
            .put("hearingImpaired", kind == "subtitle")
            .put("visualImpaired", false)
            .put("forced", false)
            .put("selectable", selectable)

    private fun tracks() =
        JSONObject()
            .put("fileId", file)
            .put("fingerprint", "a".repeat(64))
            .put("chapters", JSONArray())
            .put("segments", JSONArray())
            .put(
                "tracks",
                JSONArray()
                    .put(stream(5, "audio", true))
                    .put(stream(8, "subtitle", true))
                    .put(stream(12, "subtitle", false)),
            )
            .put(
                "sidecars",
                JSONArray()
                    .put(
                        JSONObject()
                            .put("id", caption)
                            .put("title", "Film.en.srt")
                            .put("language", "en")
                            .put("selectable", true)
                    ),
            )

    @Test
    fun selectionsAreBoundToTheFileAndKeepEmbeddedAndExternalCaptionsSeparate() {
        val model = VideoTracks(tracks())
        model.validate(VideoSelection(file, audio = 5, subtitle = 8, offsetMillis = -1250))
        model.validate(VideoSelection(file, audio = 5, sidecar = caption, offsetMillis = 2000))
        assertEquals("English · Dolby Digital Plus 5.1 · Commentary", model.audio.single().label)
        assertEquals("English · SDH", model.subtitles.first().label)
        assertEquals(caption, model.selected(VideoSelection(file, sidecar = caption))!!.sidecar)
        for (choice in
            listOf(
                VideoSelection(file, audio = 99),
                VideoSelection(file, subtitle = 12),
                VideoSelection(file, sidecar = "cf10c167-284e-49c3-9fda-b02f1c8fb36a"),
                VideoSelection(caption, audio = 5),
            )) {
            assertThrows(IllegalArgumentException::class.java) { model.validate(choice) }
        }
    }

    @Test
    fun labelsSkipDetailsTheTrackTitleAlreadyNames() {
        val value =
            tracks()
                .put(
                    "tracks",
                    JSONArray()
                        .put(
                            stream(3, "subtitle", true)
                                .put("title", "German (SDH)")
                                .put("language", "ger")
                        ),
                )
        assertEquals("German (SDH)", VideoTracks(value).subtitles.first().label)
    }

    @Test
    fun videoTracksAreListedWithResolutionAndFormat() {
        fun video(index: Int, codec: String, width: Int, height: Int, dolbyVision: Boolean) =
            JSONObject()
                .put("index", index)
                .put("kind", "video")
                .put("codec", codec)
                .put("width", width)
                .put("height", height)
                .put("dolbyVision", dolbyVision)
                .put("selectable", true)
        val model =
            VideoTracks(
                tracks()
                    .put(
                        "tracks",
                        JSONArray()
                            .put(video(0, "hevc", 3840, 2160, true))
                            .put(video(1, "h264", 1920, 1080, false)),
                    )
            )
        assertEquals(
            listOf("4K · HEVC · Dolby Vision", "1080p · H.264"),
            model.videos.map { it.label },
        )
        assertEquals("4K · HEVC · Dolby Vision", model.label)
        assertEquals(listOf(1440, 1080, 720, 480, 360), model.qualities.map { it.height })
        model.validate(VideoSelection(file, video = 1))
        assertThrows(IllegalArgumentException::class.java) {
            model.validate(VideoSelection(file, video = 5))
        }
    }

    @Test
    fun invalidOffsetsAndIdentifiersCannotCreatePlaybackRequests() {
        assertThrows(IllegalArgumentException::class.java) {
            VideoSelection(file, subtitle = 8, sidecar = caption)
        }
        assertThrows(IllegalArgumentException::class.java) {
            VideoSelection(file, offsetMillis = 1)
        }
        assertThrows(IllegalArgumentException::class.java) {
            VideoSelection(file, subtitle = 8, offsetMillis = 600001)
        }
        assertThrows(IllegalArgumentException::class.java) { VideoSelection(file, audio = -1) }
        assertThrows(IllegalArgumentException::class.java) {
            VideoSelection("https://media.example")
        }
        val original = VideoSelection(file, 5, video = 0, sidecar = caption, offsetMillis = -1250)
        assertEquals(original, VideoSelection.fromPlan(file, original.json()))
        assertTrue(VideoSelection(file).json().isNull("subtitleFileId"))
    }

    @Test
    fun ambiguousStreamAndCaptionIdentifiersAreRejected() {
        val duplicated = tracks()
        duplicated.getJSONArray("tracks").put(stream(5, "audio", true))
        assertThrows(IllegalArgumentException::class.java) { VideoTracks(duplicated) }
        val repeated = tracks()
        repeated.getJSONArray("sidecars").put(repeated.getJSONArray("sidecars").getJSONObject(0))
        assertThrows(IllegalArgumentException::class.java) { VideoTracks(repeated) }
    }

    @Test
    fun malformedWireNumbersAndFlagsAreRejectedWithoutCoercion() {
        for (invalid in listOf<Any>("5", 5.5, 4294967301L)) {
            val value = tracks()
            value.getJSONArray("tracks").getJSONObject(0).put("index", invalid)
            assertThrows(IllegalArgumentException::class.java) { VideoTracks(value) }
        }
        val value = tracks()
        value.getJSONArray("sidecars").getJSONObject(0).put("selectable", "true")
        assertThrows(IllegalArgumentException::class.java) { VideoTracks(value) }
        val plan = VideoSelection(file, subtitle = 8).json().put("subtitleOffsetMs", 1250.5)
        assertThrows(IllegalArgumentException::class.java) { VideoSelection.fromPlan(file, plan) }
    }
}
