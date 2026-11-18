package net.foxytail.media.ambient

import android.app.Activity
import android.app.Application
import android.graphics.Bitmap
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import java.lang.ref.WeakReference
import net.foxytail.media.PlaybackActivity

internal object AppFrames : Application.ActivityLifecycleCallbacks {
    private val main = Handler(Looper.getMainLooper())
    private val bitmap = Bitmap.createBitmap(FRAME_WIDTH, FRAME_HEIGHT, Bitmap.Config.ARGB_8888)
    private val pixels = IntArray(FRAME_WIDTH * FRAME_HEIGHT)
    private var resumed: WeakReference<Activity>? = null
    @Volatile private var pending = false

    fun install(application: Application) = application.registerActivityLifecycleCallbacks(this)

    fun request(handler: Handler, deliver: (AmbientFrame?) -> Unit): Boolean {
        if (pending) return false
        pending = true
        main.post {
            val activity = resumed?.get()
            if (activity == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                pending = false
                handler.post { deliver(null) }
                return@post
            }
            val copied =
                PixelCopy.OnPixelCopyFinishedListener { result ->
                    val frame =
                        if (result == PixelCopy.SUCCESS) {
                            bitmap.getPixels(pixels, 0, FRAME_WIDTH, 0, 0, FRAME_WIDTH, FRAME_HEIGHT)
                            AmbientFrame(FRAME_WIDTH, FRAME_HEIGHT, pixels)
                        } else null
                    pending = false
                    deliver(frame)
                }
            try {
                val video = if (activity is PlaybackActivity) videoSurface(activity.window.decorView) else null
                if (video != null) PixelCopy.request(video, bitmap, copied, handler)
                else PixelCopy.request(activity.window, bitmap, copied, handler)
            } catch (_: IllegalArgumentException) {
                pending = false
                handler.post { deliver(null) }
            }
        }
        return true
    }

    private fun videoSurface(view: View): SurfaceView? {
        if (view is SurfaceView) return view.takeIf { it.isShown && it.holder.surface.isValid }
        if (view !is ViewGroup) return null
        for (index in 0 until view.childCount) videoSurface(view.getChildAt(index))?.let { return it }
        return null
    }

    override fun onActivityResumed(activity: Activity) {
        resumed = WeakReference(activity)
    }

    override fun onActivityPaused(activity: Activity) {
        if (resumed?.get() === activity) resumed = null
    }

    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
    override fun onActivityStarted(activity: Activity) = Unit
    override fun onActivityStopped(activity: Activity) = Unit
    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
    override fun onActivityDestroyed(activity: Activity) = Unit

    private const val FRAME_WIDTH = 160
    private const val FRAME_HEIGHT = 90
}
