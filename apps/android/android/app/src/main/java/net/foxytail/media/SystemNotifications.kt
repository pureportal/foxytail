package net.foxytail.media

import android.content.Intent
import java.util.UUID
import org.json.JSONObject

internal data class NotificationTarget(
    val serverId: String,
    val origin: String,
    val sessionId: String,
    val profileId: String,
) {
    init {
        require(serverAddress(origin).toString().removeSuffix("/") == origin)
        for (id in listOf(serverId, sessionId, profileId)) require(UUID.fromString(id).toString() == id)
    }
}

internal interface SystemNotifications {
    val choice: Boolean?
    fun choose(enabled: Boolean)
    fun watch(target: NotificationTarget)
    fun forget(serverId: String, sessionId: String)
    fun clear()
}

internal object OpenedNotification {
    private const val ACTION = "net.foxytail.media.OPEN_NOTIFICATION"
    private val identifiers = listOf("movieId", "seriesId")
    private var value: String? = null

    fun describe(intent: Intent, kind: String, movieId: String?, seriesId: String?): Intent =
        intent.setAction(ACTION).putExtra("kind", kind).putExtra("movieId", movieId).putExtra("seriesId", seriesId)

    @Synchronized fun accept(intent: Intent): Boolean {
        if (intent.action != ACTION || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return false
        val opened = JSONObject().put("kind", intent.getStringExtra("kind") ?: return false)
        for (name in identifiers) {
            val id = intent.getStringExtra(name) ?: continue
            if (runCatching { UUID.fromString(id).toString() }.getOrNull() != id) return false
            opened.put(name, id)
        }
        value = opened.toString()
        return true
    }

    @Synchronized fun take(): String? = value.also { value = null }
}
