package net.foxytail.media

import androidx.media3.common.C
import androidx.media3.common.Player
import org.json.JSONObject

internal fun playbackSnapshot(sessionId: String, player: Player): JSONObject {
    val state = when (player.playbackState) {
        Player.STATE_BUFFERING -> "buffering"
        Player.STATE_READY -> "ready"
        Player.STATE_ENDED -> "ended"
        else -> "idle"
    }
    return JSONObject()
        .put("session_id", sessionId)
        .put("position", player.currentPosition.toDouble() / 1000)
        .put("duration", if (player.duration == C.TIME_UNSET) JSONObject.NULL else player.duration.toDouble() / 1000)
        .put("buffered_position", player.bufferedPosition.toDouble() / 1000)
        .put("state", state)
        .put("playing", player.isPlaying)
        .put("error_code", player.playerError?.errorCodeName ?: JSONObject.NULL)
}
