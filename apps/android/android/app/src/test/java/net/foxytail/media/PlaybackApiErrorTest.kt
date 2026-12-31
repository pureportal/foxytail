package net.foxytail.media

import android.app.Application
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class PlaybackApiErrorTest {
    private fun conflict(reason: String) = """{"code":"conflict","reason":"$reason"}"""

    @Test
    fun queueConflictsPreserveOnlyKnownRecoveryCodes() {
        for (code in
            listOf(
                "video_queue_changed",
                "video_queue_order_changed",
                "video_queue_session_changed",
                "video_completion_unverified",
            )) {
            assertEquals(code, PlaybackApiError.response(409, conflict(code), true).code)
        }
        assertEquals(
            "playback_conflict",
            PlaybackApiError.response(409, conflict("private_provider_token"), true).code,
        )
        assertEquals(
            "playback_conflict",
            PlaybackApiError.response(409, conflict("video_queue_changed"), false).code,
        )
        assertEquals(
            "queue_changed",
            PlaybackApiError.response(409, conflict("queue_changed"), false).code,
        )
    }

    @Test
    fun malformedQueueErrorsAndDeniedRequestsNeverExposeResponseText() {
        assertEquals(
            "playback_response_invalid",
            PlaybackApiError.response(409, "private error text", true).code,
        )
        assertEquals(
            "playback_unavailable",
            PlaybackApiError.response(403, "private error text", true).code,
        )
        assertEquals(
            "playback_request_failed",
            PlaybackApiError.response(500, "private error text", false).code,
        )
    }
}
