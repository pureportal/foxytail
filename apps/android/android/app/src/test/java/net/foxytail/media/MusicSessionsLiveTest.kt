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
class MusicSessionsLiveTest {
    @Test
    fun localLyricsMatchThePreparedNativeMusicSourceAndRejectCancelledSessions() {
        assumeTrue(System.getenv("FOXYTAIL_NATIVE_TEST_ORIGIN") != null)
        val api = PlaybackApi(
            requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_ORIGIN")),
            "Bearer ${requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_TOKEN"))}",
            requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_PROFILE")),
            requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_SESSION")),
            requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_PERMISSIONS")),
        )
        val sessions = MusicSessions(api, JSONObject()
            .put("containers", JSONArray().put("flac"))
            .put("audio_codecs", JSONArray().put("flac"))
            .put("video_codecs", JSONArray()))
        try {
            val track = sessions.prepare(MusicQueueState(
                listOf(requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_MUSIC"))), 0, "off", false, 0
            ), 0)
            val lyrics = api.request("/api/v1/playback/sessions/${track.sessionId}/lyrics")
            assertEquals(track.fileId, lyrics.getString("file_id"))
            assertEquals(track.sourceFingerprint, lyrics.getString("source_fingerprint"))
            assertTrue(lyrics.getBoolean("timed"))
            assertEquals("Opening verse", lyrics.getJSONArray("lines").getJSONObject(0).getString("text"))
            assertEquals(2000L, lyrics.getJSONArray("lines").getJSONObject(1).getLong("start_ms"))
            sessions.cancel(track.sessionId)
            assertThrows(PlaybackApiError::class.java) {
                api.request("/api/v1/playback/sessions/${track.sessionId}/lyrics")
            }
        } finally {
            sessions.close()
        }
    }
}
