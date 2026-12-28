package net.foxytail.media

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import java.io.File
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

internal class AppUpdater(private val context: Context) : SelfUpdater {
    private companion object {
        val CHECK_INTERVAL = TimeUnit.MINUTES.toMillis(5)
        val RETRY_INTERVAL = TimeUnit.MINUTES.toMillis(15)
    }

    private val preferences = context.getSharedPreferences("app-updates", Context.MODE_PRIVATE)
    private val network = Executors.newSingleThreadExecutor()
    private val http = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
        .callTimeout(10, TimeUnit.MINUTES).connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS).build()
    private val apk = File(context.cacheDir, "app-update.apk")
    private var server: String? = null
    private var available: AppUpdate? = null
    private var nextCheck = 0L
    private var active = false
    private var status = "idle"
    private var error: String? = null
    private var requested = false
    private var confirmation: Intent? = null
    private val installer = AppUpdateInstaller(context, preferences)

    @Synchronized override fun snapshot(): String = JSONObject()
        .put("version", BuildConfig.VERSION_NAME)
        .put("automatic", preferences.getBoolean("automatic", true))
        .put("status", status)
        .put("availableVersion", available?.version ?: JSONObject.NULL)
        .put("required", available?.required ?: false)
        .put("error", error ?: JSONObject.NULL)
        .put("playback", PlayerStore.player != null)
        .put("permission", canInstall()).toString()

    @Synchronized override fun automatic(enabled: Boolean) {
        preferences.commitOrRestore(preferences.edit().putBoolean("automatic", enabled))
    }

    private fun canInstall() = Build.VERSION.SDK_INT < 26 || context.packageManager.canRequestPackageInstalls()

    @Synchronized override fun check(origin: String, automatic: Boolean, activity: Activity?) {
        if (active || status == "installing") return
        if (origin != server) {
            discard()
            server = origin
            available = null
            nextCheck = 0
            status = "idle"
        }
        if (status == "ready" || status == "confirmation") {
            if (automatic) activity?.runOnUiThread { install(activity, true) }
            return
        }
        if (automatic && System.currentTimeMillis() < nextCheck) return
        active = true
        status = "checking"
        error = null
        network.execute {
            try {
                val update = latest(origin)
                val wanted = update != null && update.versionCode > BuildConfig.VERSION_CODE
                synchronized(this) {
                    nextCheck = System.currentTimeMillis() + CHECK_INTERVAL
                    available = null
                    if (!wanted) status = "current"
                    else if (automatic && !update.required && !preferences.getBoolean("automatic", true)) status = "idle"
                    else {
                        available = update
                        status = "downloading"
                    }
                    if (available == null) return@execute
                }
                download(origin, update!!)
                update.verify(context, apk)
                synchronized(this) { status = "ready" }
                if (automatic) activity?.runOnUiThread { install(activity, true) }
            } catch (failure: Exception) {
                apk.delete()
                synchronized(this) {
                    status = "error"
                    error = when (failure) {
                        is IOException -> "The update download failed. Check your connection and available storage, then try again."
                        is org.json.JSONException, is ArithmeticException -> "The server returned an invalid update. Check for updates again."
                        else -> failure.message ?: "The update failed. Check your connection and try again."
                    }
                    nextCheck = System.currentTimeMillis() + RETRY_INTERVAL
                }
            } finally {
                synchronized(this) { active = false }
            }
        }
    }

    private fun latest(origin: String): AppUpdate? {
        val request = Request.Builder().url("$origin/api/v1/app-updates/android/${BuildConfig.FLAVOR}").build()
        return http.newCall(request).execute().use { response ->
            requireSuccess(response)
            val source = requireNotNull(response.body).source()
            require(!source.request(64 * 1024 + 1)) { "The update response is invalid. Try again." }
            val text = source.readUtf8()
            if (text == "null") null else AppUpdate.parse(JSONObject(text))
        }
    }

    private fun download(origin: String, update: AppUpdate) {
        http.newCall(Request.Builder().url("$origin${update.path}").build()).execute().use { response ->
            requireSuccess(response)
            requireNotNull(response.body).byteStream().use { input ->
                apk.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    var total = 0L
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        total += count
                        require(total <= update.size) { "The update size is invalid. Try again." }
                        output.write(buffer, 0, count)
                    }
                }
            }
        }
    }

    private fun requireSuccess(response: okhttp3.Response) =
        check(response.isSuccessful) { "Could not download updates. Check your connection and try again." }

    @Synchronized override fun install(activity: Activity, automatic: Boolean) {
        if (activity.isFinishing || activity.isDestroyed || !activity.hasWindowFocus() || PlayerStore.player != null) return
        if (automatic && !preferences.getBoolean("automatic", true)) return
        confirmation?.let {
            if (!automatic) { activity.startActivity(it); confirmation = null }
            return
        }
        val update = available ?: return
        if (status != "ready" && (automatic || status != "confirmation")) return
        if (Build.VERSION.SDK_INT >= 26 && !canInstall()) {
            if (!automatic) activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")))
            return
        }
        status = "installing"
        requested = !automatic
        network.execute {
            try {
                update.verify(context, apk)
                installer.prepare(apk)
                activity.runOnUiThread {
                    synchronized(this) {
                        if (!activity.hasWindowFocus() || PlayerStore.player != null || (automatic && !preferences.getBoolean("automatic", true))) {
                            installer.abandon()
                            status = "ready"
                        } else {
                            try { installer.commit() }
                            catch (failure: Exception) { failed(failure.message ?: "Installation failed. Try again.") }
                        }
                    }
                }
            } catch (failure: Exception) { failed(failure.message ?: "Installation failed. Try again.") }
        }
    }

    @Synchronized internal fun pending(intent: Intent) {
        status = "confirmation"
        if (requested) context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        else confirmation = intent
    }

    @Synchronized internal fun declined() {
        installer.abandon()
        confirmation = null
        status = "ready"
    }

    @Synchronized internal fun failed(message: String) {
        discard()
        nextCheck = System.currentTimeMillis() + RETRY_INTERVAL
        status = "error"
        error = message
    }

    private fun discard() {
        installer.abandon()
        confirmation = null
        error = null
        apk.delete()
    }
}
