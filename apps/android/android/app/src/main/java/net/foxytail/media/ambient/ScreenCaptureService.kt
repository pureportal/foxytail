package net.foxytail.media.ambient

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import net.foxytail.media.R

internal class ScreenCaptureService : Service() {
    private var projection: MediaProjection? = null
    private var display: VirtualDisplay? = null
    private var thread: HandlerThread? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val consent = intent?.let { IntentCompat.getParcelableExtra(it, CONSENT, Intent::class.java) }
        if (consent == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        promote()
        release()
        val manager = getSystemService(MediaProjectionManager::class.java)
        val started = manager.getMediaProjection(intent.getIntExtra(RESULT, 0), consent)
        if (started == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        val worker = HandlerThread("ambient-capture").also { it.start() }
        val handler = Handler(worker.looper)
        thread = worker
        projection = started
        started.registerCallback(
            object : MediaProjection.Callback() {
                override fun onStop() {
                    stopSelf()
                }
            },
            handler,
        )
        val reader = ImageReader.newInstance(WIDTH, HEIGHT, PixelFormat.RGBA_8888, 2)
        ScreenFrames.attach(reader)
        display =
            started.createVirtualDisplay(
                "foxytail-ambient",
                WIDTH,
                HEIGHT,
                resources.displayMetrics.densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                reader.surface,
                null,
                handler,
            )
        return START_NOT_STICKY
    }

    private fun promote() {
        NotificationManagerCompat.from(this)
            .createNotificationChannel(
                NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_MIN)
                    .setName(getString(R.string.ambient_light))
                    .build()
            )
        val notification =
            NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.playback_ambient)
                .setContentTitle(getString(R.string.ambient_light))
                .setOngoing(true)
                .build()
        ServiceCompat.startForeground(
            this,
            NOTIFICATION,
            notification,
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION,
        )
    }

    private fun release() {
        ScreenFrames.attach(null)
        display?.release()
        display = null
        projection?.stop()
        projection = null
        thread?.quitSafely()
        thread = null
    }

    override fun onDestroy() {
        release()
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL = "ambient"
        private const val NOTIFICATION = 4108
        private const val CONSENT = "consent"
        private const val RESULT = "result"
        private const val WIDTH = 160
        private const val HEIGHT = 90

        fun start(context: Context, result: Int, consent: Intent) {
            ContextCompat.startForegroundService(
                context,
                Intent(context, ScreenCaptureService::class.java).putExtra(RESULT, result).putExtra(CONSENT, consent)
            )
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, ScreenCaptureService::class.java))
        }
    }
}
