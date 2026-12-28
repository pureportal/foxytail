package net.foxytail.media

import android.content.Context
import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.Tasks
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.installations.FirebaseInstallations
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import org.json.JSONObject

private const val GOOGLE_SECONDS = 30L

@Synchronized internal fun googleInstallation(
    context: Context,
    app: JSONObject,
    state: NotificationState,
): String? = try {
    val options = FirebaseOptions.Builder()
        .setProjectId(app.getString("projectId"))
        .setApplicationId(app.getString("applicationId"))
        .setApiKey(app.getString("apiKey"))
        .setGcmSenderId(app.getString("senderId"))
        .build()
    val current = FirebaseApp.getApps(context).firstOrNull()
    if (current?.options != options) {
        current?.delete()
        FirebaseApp.initializeApp(context, options)
    }
    val installation = answer(FirebaseInstallations.getInstance().id)
    state.googleInstallation = installation
    answer(FirebaseMessaging.getInstance().register())
    installation
} catch (_: ExecutionException) {
    null
} catch (_: TimeoutException) {
    null
} catch (_: IllegalArgumentException) {
    null
}

private fun <T> answer(task: Task<T>): T = Tasks.await(task, GOOGLE_SECONDS, TimeUnit.SECONDS)

class PushService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) = phoneNotifications(this).checkSoon()

    override fun onRegistered(installationId: String) = phoneNotifications(this).registered(installationId)
}
