package net.foxytail.media

import android.app.Activity
import android.app.Application
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.WindowManager
import com.facebook.drawee.backends.pipeline.Fresco

object ProtectedScope : Application.ActivityLifecycleCallbacks {
    private val handler = Handler(Looper.getMainLooper())
    private val started = mutableSetOf<Activity>()
    private var onExit: (() -> Unit)? = null
    private var lease = ""
    private var expiresAt = 0L
    var enabled = false
        private set

    val unlocked: Boolean
        get() = enabled && SystemClock.elapsedRealtime() < expiresAt

    private val background = Runnable { if (started.isEmpty()) lock() }
    private val expiry = Runnable { lock() }

    fun install(application: Application) {
        application.registerActivityLifecycleCallbacks(this)
    }

    fun set(enabled: Boolean, remainingMillis: Long, lease: String, onExit: (() -> Unit)?) {
        require(!enabled || remainingMillis in 1..900_000L)
        require(lease.length <= 80 && (!enabled || lease.isNotEmpty()))
        if (!enabled && this.enabled && this.lease != lease) return
        if (!enabled) lock()
        this.enabled = enabled
        this.lease = if (enabled) lease else ""
        this.onExit = if (enabled) onExit else null
        expiresAt = if (enabled) SystemClock.elapsedRealtime() + remainingMillis else 0
        handler.removeCallbacks(expiry)
        handler.removeCallbacks(background)
        if (enabled) handler.postDelayed(expiry, remainingMillis)
        if (enabled && started.isEmpty()) handler.postDelayed(background, 500)
        started.forEach { secure(it) }
    }

    fun lock() {
        val exit = onExit
        onExit = null
        expiresAt = 0
        ArtworkCache.forgetSensitive()
        if (Fresco.hasBeenInitialized()) Fresco.getImagePipeline().clearCaches()
        if (PlayerStore.sensitive) PlayerStore.stop()
        exit?.invoke()
    }

    fun close() {
        set(false, 0, lease, null)
    }

    private fun secure(activity: Activity) {
        if (enabled || PlayerStore.sensitive)
            activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }

    override fun onActivityStarted(activity: Activity) {
        started.add(activity)
        handler.removeCallbacks(background)
        if (enabled && SystemClock.elapsedRealtime() >= expiresAt) lock()
        secure(activity)
    }

    override fun onActivityStopped(activity: Activity) {
        started.remove(activity)
        if (enabled && started.isEmpty()) handler.postDelayed(background, 500)
    }

    override fun onActivityDestroyed(activity: Activity) {
        started.remove(activity)
    }

    override fun onActivityCreated(activity: Activity, state: Bundle?) {
        secure(activity)
    }

    override fun onActivityResumed(activity: Activity) {
        if (enabled && SystemClock.elapsedRealtime() >= expiresAt) lock()
        secure(activity)
    }

    override fun onActivityPaused(activity: Activity) {}

    override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) {}
}
