package net.foxytail.media.ambient

import android.app.Activity
import android.app.Application
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import net.foxytail.media.PlaybackActivity
import net.foxytail.media.PlayerStore

internal object AppFrames : Application.ActivityLifecycleCallbacks, FrameSource {
    private val main = Handler(Looper.getMainLooper())
    private var resumed: Activity? = null
    private var consumer: FrameConsumer? = null
    private var frames: AutoCloseable? = null
    private val leave = Runnable { consumer?.let { it.handler.post { it.deliver(null) } } }

    fun install(application: Application) = application.registerActivityLifecycleCallbacks(this)

    override fun start(consumer: FrameConsumer) {
        main.post {
            this.consumer = consumer
            attach()
        }
    }

    override fun stop() {
        main.post {
            consumer = null
            attach()
        }
    }

    fun attach() {
        frames?.close()
        frames = null
        main.removeCallbacks(leave)
        val watching = consumer ?: return
        val activity = resumed
        if (activity == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            main.postDelayed(leave, LEAVE_MS)
            return
        }
        val surface = (activity as? PlaybackActivity)?.videoSurface
        val player = PlayerStore.player
        frames =
            if (surface != null && player != null) VideoFrames(player, surface, watching)
            else WindowFrames(activity, watching)
    }

    override fun onActivityResumed(activity: Activity) {
        resumed = activity
        attach()
    }

    override fun onActivityPaused(activity: Activity) {
        if (resumed !== activity) return
        resumed = null
        attach()
    }

    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
    override fun onActivityStarted(activity: Activity) = Unit
    override fun onActivityStopped(activity: Activity) = Unit
    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
    override fun onActivityDestroyed(activity: Activity) = Unit

    private const val LEAVE_MS = 400L
}
