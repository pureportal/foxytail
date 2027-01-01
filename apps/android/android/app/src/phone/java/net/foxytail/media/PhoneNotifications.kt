package net.foxytail.media

import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

internal fun flavorNotifications(context: Context): SystemNotifications? = PhoneNotifications(context)

internal fun phoneNotifications(context: Context): PhoneNotifications =
    (context.applicationContext as MainApplication).notifications as PhoneNotifications

internal class PhoneNotifications(private val context: Context) : SystemNotifications {
    private companion object {
        const val CHANNEL = "inbox"
        const val ENTRY = 1
        const val PERIODIC = "notifications"
        const val ONCE = "notifications-now"
        const val POLL_MINUTES = 15L
        const val PUSHED_MINUTES = 24 * 60L
    }

    private val state = NotificationState(context)
    private val manager = NotificationManagerCompat.from(context)
    private val connected = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    override val choice: Boolean?
        get() = state.chosen?.let { it && manager.areNotificationsEnabled() }

    override fun choose(enabled: Boolean) {
        state.chosen = enabled
        if (enabled) begin() else end()
    }

    override fun watch(target: NotificationTarget) {
        val previous = state.target
        if (previous != target) {
            state.target = target
            if (previous?.copy(origin = target.origin) != target) {
                clear()
                state.seen = null
            }
        }
        if (choice == true) begin()
    }

    override fun forget(serverId: String, sessionId: String) {
        val target = state.target ?: return
        if (target.serverId == serverId && target.sessionId == sessionId) forgetTarget()
    }

    override fun clear() = shown().forEach { manager.cancel(it, ENTRY) }

    fun checkSoon() {
        val check = OneTimeWorkRequestBuilder<NotificationCheck>().setConstraints(connected)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
            check.setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
        WorkManager.getInstance(context).enqueueUniqueWork(ONCE, ExistingWorkPolicy.REPLACE, check.build())
    }

    fun registered(installation: String) {
        if (installation != state.googleInstallation) checkSoon()
    }

    fun check() {
        val target = state.target
        if (target == null || choice != true) return end()
        val credential = DeviceCredentialSessions.open(
            target.serverId, target.origin, target.sessionId, CredentialStore(context),
        ) ?: return forgetTarget()
        try {
            val api = InboxApi(target.origin, credential)
            val installation = api.googleApp()?.let { googleInstallation(context, it, state) }
            if (installation != null) api.register(installation)
            repeatEvery(if (installation == null) POLL_MINUTES else PUSHED_MINUTES)
            show(api.entries(), target)
        } catch (error: DeviceCredentialFailure) {
            if (error.code != "sign_in_required") throw error
            forgetTarget()
        }
    }

    private fun begin() {
        if (state.target == null) return
        repeatEvery(POLL_MINUTES)
        checkSoon()
    }

    private fun end() {
        val work = WorkManager.getInstance(context)
        work.cancelUniqueWork(PERIODIC)
        work.cancelUniqueWork(ONCE)
        clear()
    }

    private fun forgetTarget() {
        state.target = null
        state.seen = null
        end()
    }

    private fun repeatEvery(minutes: Long) {
        val check = PeriodicWorkRequestBuilder<NotificationCheck>(minutes, TimeUnit.MINUTES)
            .setConstraints(connected)
            .build()
        WorkManager.getInstance(context)
            .enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.UPDATE, check)
    }

    private fun shown(): List<String> =
        context.getSystemService(NotificationManager::class.java).activeNotifications
            .filter { it.id == ENTRY }
            .mapNotNull { it.tag }

    @Synchronized private fun show(entries: List<InboxEntry>, target: NotificationTarget) {
        if (state.target != target) return
        val unread = entries.filterNot { it.read }.map { it.id }.toSet()
        shown().filterNot { it in unread }.forEach { manager.cancel(it, ENTRY) }
        val fresh = unseen(entries, state.seen)
        if (fresh.isNotEmpty()) createChannel()
        fresh.asReversed().forEach(::post)
        state.seen = entries.map { it.version }.toSet()
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val name = context.getString(R.string.notifications_channel)
        context.getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(CHANNEL, name, NotificationManager.IMPORTANCE_DEFAULT))
    }

    @SuppressLint("MissingPermission", "NotificationPermission")
    private fun post(entry: InboxEntry) {
        val intent = OpenedNotification.describe(
            Intent(context, MainActivity::class.java), entry.kind, entry.movieId, entry.seriesId,
        )
        val open = PendingIntent.getActivity(
            context, entry.id.hashCode(), intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        manager.notify(entry.id, ENTRY, NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.notification_bell)
            .setContentTitle(entry.title)
            .setContentText(entry.text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(entry.text))
            .setContentIntent(open)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .build())
    }
}
