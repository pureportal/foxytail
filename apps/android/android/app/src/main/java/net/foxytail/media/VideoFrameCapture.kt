package net.foxytail.media

import android.app.Activity
import android.content.ContentValues
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.view.PixelCopy
import android.view.SurfaceView
import android.widget.Toast
import androidx.annotation.RequiresApi
import androidx.media3.ui.PlayerView
import java.io.IOException
import java.util.concurrent.Executors

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class VideoFrameCapture(private val activity: Activity, private val view: PlayerView) {
    private val main = Handler(Looper.getMainLooper())
    private val writer = Executors.newSingleThreadExecutor()

    fun available(source: VideoSource?) =
        source != null &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
            !source.protectedContent &&
            !ProtectedScope.enabled &&
            !activity.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK) &&
            view.videoSurfaceView is SurfaceView

    fun capture(video: VideoController) {
        if (!available(video.source)) return
        val surface = view.videoSurfaceView as SurfaceView
        if (surface.width <= 0 || surface.height <= 0) return
        val title = video.controls.mediaMetadata.title?.toString() ?: "Frame"
        val seconds = video.controls.currentPosition / 1000
        val bitmap = Bitmap.createBitmap(surface.width, surface.height, Bitmap.Config.ARGB_8888)
        PixelCopy.request(
            surface,
            bitmap,
            { result ->
                if (result == PixelCopy.SUCCESS && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
                    writer.execute { save(bitmap, "$title ${seconds}s.png") }
                else {
                    bitmap.recycle()
                    failed()
                }
            },
            main,
        )
    }

    fun release() {
        writer.shutdownNow()
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private fun save(bitmap: Bitmap, name: String) {
        val resolver = activity.contentResolver
        val values =
            ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, name.replace(Regex("""[\\/:*?"<>|]"""), " "))
                put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/Foxytail")
                put(MediaStore.Images.Media.IS_PENDING, 1)
            }
        val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
        try {
            requireNotNull(uri)
            resolver.openOutputStream(uri).use { output ->
                if (output == null || !bitmap.compress(Bitmap.CompressFormat.PNG, 100, output))
                    throw IOException("Frame could not be written")
            }
            resolver.update(uri, ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }, null, null)
            main.post { Toast.makeText(activity, "Frame saved to Pictures", Toast.LENGTH_SHORT).show() }
        } catch (_: Exception) {
            if (uri != null) resolver.delete(uri, null, null)
            failed()
        } finally {
            bitmap.recycle()
        }
    }

    private fun failed() {
        main.post { Toast.makeText(activity, "Frame could not be saved.", Toast.LENGTH_LONG).show() }
    }
}
