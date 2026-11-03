package net.foxytail.media

import android.content.Context
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

internal class ServerStore(context: Context) {
    private val preferences = context.getSharedPreferences("foxytail-servers", Context.MODE_PRIVATE)
    private companion object { val lock = Any() }

    private fun descriptor(serverId: String, origin: String, name: String): JSONObject {
        require(UUID.fromString(serverId).toString() == serverId)
        require(serverAddress(origin).toString().removeSuffix("/") == origin)
        require(name.isNotBlank() && name.length <= 200 && name.none { it.code < 32 || it.code == 127 })
        return JSONObject().put("server_id", serverId).put("origin", origin).put("name", name)
    }

    private fun entries(): List<JSONObject> {
        val encoded = preferences.getString("servers", "[]") ?: error("Server data is missing")
        require(encoded.length <= 256 * 1024)
        val stored = JSONArray(encoded)
        require(stored.length() <= 64)
        val origins = mutableSetOf<String>()
        return (0 until stored.length()).map { index ->
            val entry = stored.getJSONObject(index)
            val origin = entry.getString("origin")
            require(origins.add(origin))
            require(entry.get("name") is String)
            descriptor(entry.getString("server_id"), origin, entry.getString("name"))
        }
    }

    fun list(): String = synchronized(lock) { JSONArray(entries()).toString() }

    fun remember(serverId: String, origin: String, name: String) = synchronized(lock) {
        val entry = descriptor(serverId, origin, name)
        val saved = entries()
        require(saved.none { it.getString("origin") == origin && it.getString("server_id") != serverId })
        val existing = saved.find { it.getString("origin") == origin }
        if (existing != null) entry.put("name", existing.getString("name"))
        val updated = saved.filterNot { it.getString("origin") == origin } + entry
        require(updated.size <= 64)
        preferences.commitOrRestore(preferences.edit().putString("servers", JSONArray(updated).toString()))
    }

    fun rename(serverId: String, origin: String, name: String) = synchronized(lock) {
        val entry = descriptor(serverId, origin, name)
        val saved = entries()
        val index = saved.indexOfFirst { it.getString("origin") == origin && it.getString("server_id") == serverId }
        require(index >= 0)
        val updated = saved.toMutableList().apply { set(index, entry) }
        preferences.commitOrRestore(preferences.edit().putString("servers", JSONArray(updated).toString()))
    }

    fun forget(serverId: String) = synchronized(lock) {
        require(UUID.fromString(serverId).toString() == serverId)
        val updated = entries().filterNot { it.getString("server_id") == serverId }
        preferences.commitOrRestore(preferences.edit().putString("servers", JSONArray(updated).toString()))
    }

    fun clear() = synchronized(lock) { preferences.commitOrRestore(preferences.edit().clear()) }
}
