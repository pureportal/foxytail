package net.foxytail.media

import android.app.Application
import androidx.media3.common.C
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

internal val fileDefaultTracks =
    PlaybackPreferences(
        listOf("movies", "series", "anime").associateWith { LanguagePreference("", "", false) },
        autoplayNext = true,
        skipIntros = false,
        maxQuality = 0,
        subtitleSize = 100,
        subtitlePosition = "bottom",
        subtitleStyle = "outline",
        subtitleColor = "white",
        subtitleFont = "sans-serif",
        bufferAhead = 30,
        bufferBehind = 0,
    )

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class VideoSessionsLiveTest {
    @Test
    fun movieSelectionOwnsItsVersionChaptersResumeAndFingerprint() {
        assumeTrue(System.getenv("FOXYTAIL_NATIVE_TEST_ORIGIN") != null)
        val origin = requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_ORIGIN"))
        val api =
            PlaybackApi(
                origin,
                "Bearer ${requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_TOKEN"))}",
                requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_PROFILE")),
                requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_SESSION")),
                requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_PERMISSIONS")),
            )
        val capabilities =
            JSONObject()
                .put("containers", JSONArray().put("mp4"))
                .put("video_codecs", JSONArray().put("h264"))
                .put("audio_codecs", JSONArray().put("aac"))
        val sessions = VideoSessions(api, capabilities, fileDefaultTracks)
        val movie = requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_MOVIE_WORK"))
        try {
            val first = sessions.startMovie(movie, null, null, null, false, null)
            assertEquals(2, first.chapters.size)
            assertEquals(6.0, first.chapters[1].start, 0.01)
            assertEquals("Ending", first.chapters[1].title)
            assertEquals(0.0, first.resumePosition, 0.01)
            sessions.progress(first, VideoPosition(1.25, first.duration, false))
            sessions.revoke(first)
            val resumed =
                sessions.startMovie(
                    movie,
                    null,
                    first.selection.fileId,
                    first.tracks.fingerprint,
                    true,
                    null,
                )
            assertEquals(1.25, resumed.resumePosition, 0.01)
            assertEquals(first.selection.fileId, resumed.selection.fileId)
            sessions.revoke(resumed)
            val chapter =
                sessions.startMovie(
                    movie,
                    null,
                    first.selection.fileId,
                    first.tracks.fingerprint,
                    false,
                    6.0,
                )
            assertEquals(6.0, chapter.resumePosition, 0.01)
            val language = chapter.tracks.audio.single { it.language == "spa" }
            val replacement =
                sessions.prepare(
                    chapter.itemId,
                    chapter.selection.copy(audio = language.index),
                    6.0,
                )
            assertEquals(chapter.chapters, replacement.chapters)
            assertEquals(chapter.tracks.fingerprint, replacement.tracks.fingerprint)
            sessions.revoke(chapter)
            sessions.revoke(replacement)
            assertThrows(PlaybackApiError::class.java) {
                sessions.startMovie(movie, null, first.selection.fileId, "0".repeat(64), false, 6.0)
            }
        } finally {
            sessions.close()
        }
    }

    @Test
    fun realSessionsSelectAudioAndCaptionsSaveProgressRevokeOldTicketsAndProtectMetadata() {
        assumeTrue(System.getenv("FOXYTAIL_NATIVE_TEST_ORIGIN") != null)
        val origin = requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_ORIGIN"))
        val api =
            PlaybackApi(
                origin,
                "Bearer ${requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_TOKEN"))}",
                requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_PROFILE")),
                requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_SESSION")),
                requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_PERMISSIONS")),
            )
        val capabilities =
            JSONObject()
                .put("containers", JSONArray(listOf("mp4")))
                .put("video_codecs", JSONArray(listOf("h264")))
                .put("audio_codecs", JSONArray(listOf("aac")))
                .put("hdr", false)
                .put("max_width", 1920)
                .put("max_height", 1080)
                .put("max_bitrate", 0)
        val sessions = VideoSessions(api, capabilities, fileDefaultTracks)
        val movie = requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_MOVIE"))
        val sensitive = requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_SENSITIVE"))
        try {
            api.verify()
            val first = sessions.prepare(movie)
            assertFalse(first.protectedContent)
            assertEquals("Synthetic Movie", first.item.mediaMetadata.title.toString())
            assertTrue(first.item.localConfiguration!!.subtitleConfigurations.isEmpty())
            assertEquals(2, first.tracks.audio.size)
            val original = first.item.localConfiguration!!.uri.toString()
            sessions.progress(first, VideoPosition(2.25, first.duration, false))
            assertTrue(first.revision > 0)
            sessions.revoke(first)
            assertThrows(PlaybackApiError::class.java) {
                api.request(original.removePrefix(origin), "HEAD")
            }
            val spanish = first.tracks.audio.single { it.language == "spa" }
            val caption =
                first.tracks.subtitles.single { it.sidecar != null && it.language == "es" }
            val second =
                sessions.prepare(
                    movie,
                    first.selection.copy(
                        audio = spanish.index,
                        subtitle = null,
                        sidecar = caption.sidecar,
                        offsetMillis = 1250,
                    ),
                )
            assertEquals(2.25, second.resumePosition, 0.01)
            assertEquals(spanish.index, second.selection.audio)
            val config = second.item.localConfiguration!!.subtitleConfigurations.single()
            assertEquals(C.SELECTION_FLAG_DEFAULT, config.selectionFlags)
            assertEquals("text/vtt", config.mimeType)
            assertEquals("foxytail-caption-${second.sessionId}", config.id)
            assertTrue(
                config.uri
                    .toString()
                    .startsWith(
                        "$origin/api/v1/playback/sessions/${second.sessionId}/subtitles.vtt?ticket="
                    )
            )
            sessions.http
                .newCall(Request.Builder().url(config.uri.toString()).build())
                .execute()
                .use {
                    assertTrue(it.isSuccessful)
                    val text = requireNotNull(it.body).string()
                    assertTrue(text.contains("00:00:01.250 --> 00:00:11.250 line:20% position:40%"))
                }
            sessions.progress(second, VideoPosition(4.5, second.duration, true))
            sessions.revoke(second)
            val third =
                sessions.prepare(
                    movie,
                    second.selection.copy(subtitle = null, sidecar = null, offsetMillis = 0),
                )
            assertEquals(4.5, third.resumePosition, 0.01)
            assertTrue(third.item.localConfiguration!!.subtitleConfigurations.isEmpty())
            assertThrows(PlaybackApiError::class.java) {
                api.request(config.uri.toString().removePrefix(origin), "HEAD")
            }
            assertThrows(PlaybackApiError::class.java) { sessions.prepare(sensitive) }
            api.request(
                "/api/v1/protected/unlock",
                "POST",
                JSONObject().put("pin", requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_PIN"))),
            )
            val restricted = sessions.prepare(sensitive)
            val external = restricted.tracks.subtitles.first { it.sidecar != null && it.selectable }
            sessions.revoke(restricted)
            val protectedCaption =
                sessions.prepare(
                    sensitive,
                    restricted.selection.copy(subtitle = null, sidecar = external.sidecar),
                )
            assertTrue(protectedCaption.protectedContent)
            assertNull(protectedCaption.item.mediaMetadata.title)
            assertEquals(
                "Subtitles",
                protectedCaption.item.localConfiguration!!.subtitleConfigurations.single().label,
            )
            ProtectedScope.close()
            assertThrows(IllegalArgumentException::class.java) {
                PlayerStore.loadVideo(
                    RuntimeEnvironment.getApplication(),
                    sessions,
                    protectedCaption,
                ) {}
            }
            api.request("/api/v1/protected/lock", "POST")
            assertThrows(PlaybackApiError::class.java) { sessions.renew(protectedCaption) }
            assertThrows(PlaybackApiError::class.java) {
                PlaybackApi(
                        origin,
                        "Bearer ${requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_TOKEN"))}",
                        movie,
                        requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_SESSION")),
                        requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_PERMISSIONS")),
                    )
                    .verify()
            }
            sessions.halt()
            assertThrows(PlaybackApiError::class.java) { sessions.prepare(movie) }
        } finally {
            sessions.close()
        }
    }
}
