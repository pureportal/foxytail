package net.foxytail.media

import android.content.Context
import androidx.core.content.edit
import org.json.JSONObject

internal class NotificationState(context: Context) {
    private val preferences = context.getSharedPreferences("foxytail-notifications", Context.MODE_PRIVATE)

    var chosen: Boolean?
        get() = if (preferences.contains("chosen")) preferences.getBoolean("chosen", false) else null
        set(value) = preferences.edit { if (value == null) remove("chosen") else putBoolean("chosen", value) }

    var seen: Set<String>?
        get() = preferences.getStringSet("seen", null)
        set(value) = preferences.edit { putStringSet("seen", value) }

    var googleInstallation: String?
        get() = preferences.getString("googleInstallation", null)
        set(value) = preferences.edit { putString("googleInstallation", value) }

    var target: NotificationTarget?
        get() = preferences.getString("target", null)?.let {
            val saved = JSONObject(it)
            NotificationTarget(
                saved.getString("serverId"),
                saved.getString("origin"),
                saved.getString("sessionId"),
                saved.getString("profileId"),
            )
        }
        set(value) = preferences.edit {
            val saved = value?.let {
                JSONObject()
                    .put("serverId", it.serverId)
                    .put("origin", it.origin)
                    .put("sessionId", it.sessionId)
                    .put("profileId", it.profileId)
                    .toString()
            }
            putString("target", saved)
        }
}

internal fun unseen(entries: List<InboxEntry>, seen: Set<String>?): List<InboxEntry> =
    if (seen == null) emptyList() else entries.filter { !it.read && it.version !in seen }
