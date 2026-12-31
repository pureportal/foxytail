package net.foxytail.media

import java.io.IOException

internal class PlaybackApiError(val code: String) : IOException(code) {
    companion object {
        const val STALE_REVISION = "stale_revision"
        const val QUEUE_CHANGED = "queue_changed"

        val transientProgress =
            setOf(
                STALE_REVISION,
                "playback_conflict",
                "playback_request_failed",
                "playback_response_invalid",
            )

        private val queueConflicts =
            setOf(
                "video_queue_changed",
                "video_queue_order_changed",
                "video_queue_session_changed",
                "video_completion_unverified",
                "video_queue_blocked",
                "video_queue_start",
                "video_queue_limit",
            )

        fun response(status: Int, text: String, queueAction: Boolean): PlaybackApiError {
            if (status == 409) {
                val reason =
                    problemReason(text) ?: return PlaybackApiError("playback_response_invalid")
                if (
                    reason == STALE_REVISION ||
                        reason == QUEUE_CHANGED ||
                        queueAction && reason in queueConflicts
                )
                    return PlaybackApiError(reason)
            }
            return PlaybackApiError(
                when (status) {
                    401,
                    403,
                    404 -> "playback_unavailable"
                    409 -> "playback_conflict"
                    else -> "playback_request_failed"
                }
            )
        }
    }
}
