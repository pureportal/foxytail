package net.foxytail.media

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageInstaller
import android.os.Build
import java.io.File

internal class AppUpdateInstaller(private val context: Context, private val preferences: SharedPreferences) {
    private val installer = context.packageManager.packageInstaller

    fun prepare(apk: File) {
        abandon()
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(apk.length())
            if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        preferences.commitOrRestore(preferences.edit().putInt("session", id))
        installer.openSession(id).use { session ->
            session.openWrite("base.apk", 0, apk.length()).use { output ->
                apk.inputStream().use { it.copyTo(output) }
                session.fsync(output)
            }
        }
    }

    fun commit() {
        val id = preferences.getInt("session", -1)
        require(id != -1)
        val callback = Intent(context, AppUpdateReceiver::class.java).setAction("${context.packageName}.APP_UPDATE")
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
        val pending = PendingIntent.getBroadcast(context, id, callback, flags)
        installer.openSession(id).use { it.commit(pending.intentSender) }
    }

    fun abandon() {
        val id = preferences.getInt("session", -1)
        if (id != -1 && installer.getSessionInfo(id) != null) installer.abandonSession(id)
        preferences.edit().remove("session").apply()
    }
}

class AppUpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val preferences = context.getSharedPreferences("app-updates", Context.MODE_PRIVATE)
        if (intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1) != preferences.getInt("session", -2)) return
        val updater = (context.applicationContext as MainApplication).selfUpdater as AppUpdater
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                val confirmation = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
                    else intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                if (confirmation != null) updater.pending(confirmation)
                else updater.failed("Android could not confirm the update. Check for updates again.")
            }
            PackageInstaller.STATUS_SUCCESS -> {
                preferences.edit().remove("session").apply()
                File(context.cacheDir, "app-update.apk").delete()
            }
            PackageInstaller.STATUS_FAILURE_ABORTED -> updater.declined()
            else -> updater.failed("Android did not install the update. Check for updates to try again.")
        }
    }
}
