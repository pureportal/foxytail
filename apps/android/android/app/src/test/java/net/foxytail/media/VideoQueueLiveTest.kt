package net.foxytail.media

import android.app.Application
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class VideoQueueLiveTest {
    @Test
    fun realQueueAttachesTrackReplacementsAdvancesCombinedFilesRestoresCursorAndStopsAtMissingEpisodes() {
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
        val series = requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_SERIES"))
        val capabilities =
            JSONObject()
                .put("containers", JSONArray(listOf("mp4")))
                .put("video_codecs", JSONArray(listOf("h264")))
                .put("audio_codecs", JSONArray(listOf("aac")))
        val sessions = VideoSessions(api, capabilities, fileDefaultTracks)
        val restored = VideoSessions(api, capabilities, fileDefaultTracks)
        val reset = VideoSessions(api, capabilities, fileDefaultTracks)
        val episodes =
            api.request("/api/v1/television/series/$series/episodes?order=aired&season=1")
                .getJSONArray("items")
        try {
            val combined = sessions.startQueue(series, null)
            assertEquals("Combined", combined.item.mediaMetadata.title.toString())
            assertEquals(4, sessions.queue!!.state.total)
            assertThrows(PlaybackApiError::class.java) { sessions.queue!!.advance(1, true) }
            sessions.progress(combined, VideoPosition(2.0, combined.duration, false))
            sessions.revoke(combined)
            val changed =
                sessions.prepare(
                    combined.itemId,
                    combined.selection.copy(
                        audio = combined.tracks.audio.single { it.language == "spa" }.index
                    ),
                    2.0,
                )
            assertNotEquals(combined.sessionId, changed.sessionId)
            assertEquals(VideoQueueStatus.PLAYING, sessions.queue!!.state.status)
            val third =
                requireNotNull(
                    sessions.advance(
                        changed,
                        VideoPosition(changed.duration, changed.duration, false),
                        1,
                        true,
                    )
                )
            assertTrue(changed.revoked)
            assertEquals(2, sessions.queue!!.state.position)
            assertEquals("Third", third.item.mediaMetadata.title.toString())
            val watched =
                api.request("/api/v1/television/series/$series/episodes?order=aired&season=1")
                    .getJSONArray("items")
            assertTrue(watched.getJSONObject(0).getBoolean("watched"))
            assertTrue(watched.getJSONObject(1).getBoolean("watched"))
            assertFalse(watched.getJSONObject(2).getBoolean("watched"))
            sessions.progress(third, VideoPosition(1.5, third.duration, false))
            sessions.close()
            val resumed = restored.startQueue(null, null)
            assertEquals(third.itemId, resumed.itemId)
            assertEquals(1.5, resumed.resumePosition, 0.01)
            assertEquals(
                "video_queue_changed",
                assertThrows(PlaybackApiError::class.java) { sessions.queue!!.advance(1, false) }
                    .code,
            )
            assertNull(
                restored.advance(
                    resumed,
                    VideoPosition(resumed.duration, resumed.duration, false),
                    1,
                    true,
                )
            )
            assertTrue(resumed.revoked)
            assertEquals(3, restored.queue!!.state.position)
            assertEquals(VideoQueueStatus.BLOCKED, restored.queue!!.state.status)
            val persisted = api.request("/api/v1/television/queue")
            assertEquals(4, persisted.getJSONObject("current").getInt("number"))
            assertEquals("episode_unavailable", persisted.getString("reason"))
        } finally {
            sessions.close()
            restored.close()
            try {
                for (index in listOf(0, 2)) {
                    val episode = episodes.getJSONObject(index)
                    api.request(
                        "/api/v1/television/episodes/${episode.getString("id")}/watched",
                        "PUT",
                        JSONObject().put("watched", false),
                    )
                    val source =
                        reset.prepare(
                            episode.getJSONArray("versions").getJSONObject(0).getString("id")
                        )
                    reset.progress(source, VideoPosition(0.0, source.duration, false))
                    reset.revoke(source)
                }
            } finally {
                reset.close()
            }
        }
    }
}
