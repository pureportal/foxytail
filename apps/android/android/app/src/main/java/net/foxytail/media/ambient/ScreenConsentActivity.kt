package net.foxytail.media.ambient

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Bundle

internal class ScreenConsentActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        if (state != null) return
        startActivityForResult(
            getSystemService(MediaProjectionManager::class.java).createScreenCaptureIntent(),
            REQUEST,
        )
    }

    @Suppress("OVERRIDE_DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        val granted = resultCode == RESULT_OK && data != null
        if (granted) ScreenCaptureService.start(this, resultCode, data!!)
        finished?.invoke(granted)
        finished = null
        finish()
    }

    companion object {
        private const val REQUEST = 4109
        private var finished: ((Boolean) -> Unit)? = null

        fun open(context: Context, done: (Boolean) -> Unit) {
            finished?.invoke(false)
            finished = done
            context.startActivity(
                Intent(context, ScreenConsentActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
        }
    }
}
