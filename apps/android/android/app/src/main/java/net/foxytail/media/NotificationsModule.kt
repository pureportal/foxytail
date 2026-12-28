package net.foxytail.media

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule

@ReactModule(name = NotificationsModule.NAME)
class NotificationsModule(context: ReactApplicationContext) : NativeNotificationsSpec(context) {
    companion object {
        const val NAME = "FoxytailNotifications"
    }

    private val notifications = (context.applicationContext as MainApplication).notifications

    override fun choice(promise: Promise) =
        promise.resolve(notifications?.choice?.let { if (it) "on" else "off" })

    override fun choose(enabled: Boolean, promise: Promise) {
        notifications?.choose(enabled)
        promise.resolve(null)
    }

    override fun watch(serverId: String, origin: String, sessionId: String, profileId: String, promise: Promise) {
        try {
            notifications?.watch(NotificationTarget(serverId, origin, sessionId, profileId))
            promise.resolve(null)
        } catch (error: IllegalArgumentException) {
            promise.reject("notifications_failed", "Notifications could not be turned on.", error)
        }
    }

    override fun clear(promise: Promise) {
        notifications?.clear()
        promise.resolve(null)
    }

    override fun takeOpened(promise: Promise) = promise.resolve(OpenedNotification.take())
}
