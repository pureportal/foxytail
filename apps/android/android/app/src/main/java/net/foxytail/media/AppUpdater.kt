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

internal class AppUpdater(private val context: Context) {
    private val preferences = context.getSharedPreferences("app-updates", Context.MODE_PRIVATE)
    private val network = Executors.newSingleThreadExecutor()
    private val http = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
        .callTimeout(10, TimeUnit.MINUTES).connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS).addInterceptor(DeviceAuthorizationInterceptor()).build()
    private val apk = File(context.cacheDir, "app-update.apk")
    private var candidate: AppUpdate? = null
    private var lastCheck = 0L
    private var active = false
    private var status = "idle"
    private var error: String? = null
    internal var confirmation: Intent? = null
    private val installer = AppUpdateInstaller(context, preferences)

    @Synchronized fun snapshot(): String = JSONObject()
        .put("version", BuildConfig.VERSION_NAME)
        .put("automatic", preferences.getBoolean("automatic", true))
        .put("status", status)
        .put("availableVersion", candidate?.version ?: JSONObject.NULL)
        .put("error", error ?: JSONObject.NULL)
        .put("playback", PlayerStore.player != null)
        .put("permission", canInstall()).toString()

    @Synchronized fun automatic(enabled: Boolean) {
        preferences.commitOrRestore(preferences.edit().putBoolean("automatic", enabled))
    }

    private fun canInstall() = Build.VERSION.SDK_INT < 26 || context.packageManager.canRequestPackageInstalls()

    @Synchronized fun check(origin: String, authorization: String, automatic: Boolean, activity: Activity?) {
        if (active || status == "installing" || (automatic && !preferences.getBoolean("automatic", true))) return
        if (candidate != null) {
            if (automatic) activity?.runOnUiThread { install(activity, true) }
            return
        }
        if (automatic && System.currentTimeMillis() - lastCheck < TimeUnit.HOURS.toMillis(6)) return
        val session = DeviceCredentialSessions.current(origin, authorization)
        active = true
        status = "checking"
        error = null
        network.execute {
            try {
                val request = Request.Builder().url("$origin/api/v1/app-updates/android/${BuildConfig.FLAVOR}")
                    .tag(DeviceCredentialSession::class.java, session).build()
                val update = http.newCall(request).execute().use { response ->
                    checkResponse(response)
                    val body = response.body ?: error("The update response is empty. Try again.")
                    val source = body.source()
                    require(!source.request(64 * 1024 + 1)) { "The update response is invalid. Try again." }
                    val text = source.readUtf8()
                    if (text == "null") null else AppUpdate.parse(JSONObject(text))
                }
                synchronized(this) { lastCheck = System.currentTimeMillis() }
                if (update == null || update.versionCode <= BuildConfig.VERSION_CODE) {
                    synchronized(this) { status = "current" }
                    return@execute
                }
                synchronized(this) { status = "downloading" }
                val download = Request.Builder().url("$origin${update.path}")
                    .tag(DeviceCredentialSession::class.java, session).build()
                http.newCall(download).execute().use { response ->
                    checkResponse(response)
                    val body = response.body ?: error("The update download is empty. Try again.")
                    body.byteStream().use { input ->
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
                update.verify(context, apk)
                synchronized(this) { candidate = update; status = "ready" }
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
                    lastCheck = System.currentTimeMillis() - TimeUnit.HOURS.toMillis(6) + TimeUnit.MINUTES.toMillis(15)
                }
            } finally {
                synchronized(this) { active = false }
            }
        }
    }

    private fun checkResponse(response: okhttp3.Response) {
        if (response.isSuccessful) return
        val code = runCatching { JSONObject(response.peekBody(4096).string()).optString("error") }.getOrNull()
        error(when (code) {
            "app_updates_not_configured" -> "App updates are not configured on this server. Contact the server administrator."
            "app_update_source_unavailable" -> "The server cannot access GitHub releases. Ask the administrator to check its update token."
            else -> "Could not download updates. Check your connection and try again."
        })
    }

    @Synchronized fun install(activity: Activity, automatic: Boolean) {
        if (activity.isFinishing || activity.isDestroyed || !activity.hasWindowFocus() || PlayerStore.player != null) return
        if (automatic && !preferences.getBoolean("automatic", true)) return
        confirmation?.let {
            if (!automatic) { activity.startActivity(it); confirmation = null }
            return
        }
        val update = candidate ?: return
        if (status != "ready") return
        if (Build.VERSION.SDK_INT >= 26 && !canInstall()) {
            if (!automatic) activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")))
            return
        }
        status = "installing"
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

    @Synchronized internal fun pending(intent: Intent) { confirmation = intent; status = "confirmation" }
    @Synchronized internal fun failed(message: String) {
        installer.abandon()
        confirmation = null
        candidate = null
        status = "error"
        error = message
        lastCheck = 0
        apk.delete()
    }
}
