package net.foxytail.media

import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

internal data class MusicQueueState(
    val items: List<String>,
    val position: Int,
    val repeat: String,
    val shuffle: Boolean,
    val revision: Long,
) {
    init {
        require(items.size <= 10000 && items.all { UUID.fromString(it).toString() == it })
        require(
            position >= 0 &&
                (items.isEmpty() && position == 0 || items.isNotEmpty() && position < items.size)
        )
        require(repeat in listOf("off", "all", "one") && revision >= 0)
    }

    fun next(position: Int): Int? =
        when {
            position + 1 < items.size -> position + 1
            repeat == "all" && items.isNotEmpty() -> 0
            else -> null
        }

    fun json(): JSONObject =
        JSONObject()
            .put("items", JSONArray(items))
            .put("position", position)
            .put("repeat_mode", repeat)
            .put("shuffle", shuffle)
            .put("revision", revision)

    companion object {
        fun parse(value: JSONObject): MusicQueueState {
            val items = value.getJSONArray("items")
            require(items.length() <= 10000)
            return MusicQueueState(
                (0 until items.length()).map(items::getString),
                value.getInt("position"),
                value.getString("repeat_mode"),
                value.getBoolean("shuffle"),
                value.getLong("revision"),
            )
        }
    }
}
