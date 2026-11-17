package net.foxytail.media

import android.app.Activity
import android.app.AlertDialog
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class VideoPictureDialog(private val activity: Activity, private val view: PlayerView) {
    private var dialog: AlertDialog? = null

    fun open() {
        close()
        val current = modes.indexOfFirst { it.second == view.resizeMode }.coerceAtLeast(0)
        dialog =
            AlertDialog.Builder(activity)
                .setTitle(R.string.playback_picture)
                .setSingleChoiceItems(modes.map { it.first }.toTypedArray(), current) { _, index ->
                    PlayerStore.resizeMode = modes[index].second
                    view.resizeMode = PlayerStore.resizeMode
                    close()
                }
                .setNegativeButton("Cancel", null)
                .create()
                .also { shown ->
                    shown.show()
                    shown.listView.setSelection(current)
                    shown.listView.requestFocus()
                }
    }

    fun close() {
        dialog?.dismiss()
        dialog = null
    }

    private companion object {
        val modes =
            listOf(
                "Fit" to AspectRatioFrameLayout.RESIZE_MODE_FIT,
                "Fill" to AspectRatioFrameLayout.RESIZE_MODE_ZOOM,
                "Stretch" to AspectRatioFrameLayout.RESIZE_MODE_FILL,
            )
    }
}
