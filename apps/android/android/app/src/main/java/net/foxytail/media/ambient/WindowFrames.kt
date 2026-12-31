package net.foxytail.media.ambient

import android.app.Activity
import android.os.Build
import android.view.PixelCopy
import android.view.ViewTreeObserver
import androidx.annotation.RequiresApi

@RequiresApi(Build.VERSION_CODES.O)
internal class WindowFrames(activity: Activity, consumer: FrameConsumer) : AutoCloseable {
    private val decor = activity.window.decorView
    private val grabber =
        PixelGrabber(consumer) { bitmap, copied ->
            PixelCopy.request(activity.window, bitmap, copied, consumer.handler)
        }
    private val committed = Runnable { grabber.grab(System.nanoTime()) }
    private val drawing =
        ViewTreeObserver.OnPreDrawListener {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
                decor.viewTreeObserver.registerFrameCommitCallback(committed)
            else decor.postDelayed(committed, FRAME_MS)
            true
        }

    init {
        decor.viewTreeObserver.addOnPreDrawListener(drawing)
        decor.invalidate()
    }

    override fun close() {
        decor.viewTreeObserver.removeOnPreDrawListener(drawing)
        grabber.close()
    }

    private companion object {
        const val FRAME_MS = 16L
    }
}
