package net.foxytail.media

import android.content.SharedPreferences
import java.io.IOException

internal fun SharedPreferences.commitOrRestore(change: SharedPreferences.Editor) {
    val previous = all
    if (change.commit()) return
    val restore = edit().clear()
    for ((key, value) in previous) {
        when (value) {
            null -> restore.remove(key)
            is String -> restore.putString(key, value)
            is Boolean -> restore.putBoolean(key, value)
            is Int -> restore.putInt(key, value)
            is Long -> restore.putLong(key, value)
            is Float -> restore.putFloat(key, value)
            is Set<*> -> restore.putStringSet(key, value.map { requireNotNull(it as? String) }.toSet())
            else -> error("Unsupported preference value")
        }
    }
    if (!restore.commit()) throw IOException("Storage is unavailable; changes were not saved")
    throw IOException("Changes could not be saved")
}
