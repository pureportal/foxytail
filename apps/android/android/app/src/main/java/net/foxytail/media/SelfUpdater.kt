package net.foxytail.media

import android.app.Activity

internal interface SelfUpdater {
    fun snapshot(): String
    fun automatic(enabled: Boolean)
    fun check(origin: String, automatic: Boolean, activity: Activity?)
    fun install(activity: Activity, automatic: Boolean)
}
