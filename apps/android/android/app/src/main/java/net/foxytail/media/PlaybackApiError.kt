package net.foxytail.media

import java.io.IOException
import org.json.JSONException
import org.json.JSONObject

internal class PlaybackApiError(val code: String) : IOException(code) {
    companion object {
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
            if (status == 409 && queueAction) {
                val code =
                    try {
                        JSONObject(text).optString("error")
                    } catch (_: JSONException) {
                        return PlaybackApiError("playback_response_invalid")
                    }
                if (code in queueConflicts) return PlaybackApiError(code)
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
