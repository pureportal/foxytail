package net.foxytail.media

import android.app.Activity
import android.app.AlertDialog
import android.widget.Toast
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import java.io.IOException

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class VideoPictureDialog(private val activity: Activity, private val view: PlayerView) {
    private var dialog: AlertDialog? = null

    fun open() {
        close()
        val picture = PlayerStore.picture
        val mode = (modes.firstOrNull { it.second == view.resizeMode } ?: modes.first()).first
        val entries =
            listOf<Pair<String, () -> Unit>>("Size · $mode" to ::size) +
                (picture?.let { current ->
                    PictureAdjustment.entries.map { adjustment ->
                        "${adjustment.label} · ${current.level(adjustment)}%" to
                            { level(current, adjustment) }
                    } +
                        listOfNotNull(
                            ("Reset picture" to {
                                    save { current.reset() }
                                    open()
                                })
                                .takeIf { current.adjusted }
                        )
                } ?: emptyList())
        dialog =
            AlertDialog.Builder(activity)
                .setTitle(R.string.playback_picture)
                .setItems(entries.map { it.first }.toTypedArray()) { _, index ->
                    dialog = null
                    entries[index].second()
                }
                .setNegativeButton("Close", null)
                .create()
                .also { shown ->
                    shown.show()
                    shown.listView.setSelection(0)
                    shown.listView.requestFocus()
                }
    }

    private fun size() {
        val current = modes.indexOfFirst { it.second == view.resizeMode }.coerceAtLeast(0)
        choose("Size", modes.map { it.first }, current) { index ->
            PlayerStore.resizeMode = modes[index].second
            view.resizeMode = PlayerStore.resizeMode
        }
    }

    private fun level(picture: PlayerPicture, adjustment: PictureAdjustment) {
        val current = pictureLevels.indexOf(picture.level(adjustment))
        choose(adjustment.label, pictureLevels.map { "$it%" }, current) { index ->
            save { picture.change(adjustment, pictureLevels[index]) }
        }
    }

    private fun choose(title: String, labels: List<String>, current: Int, apply: (Int) -> Unit) {
        dialog =
            AlertDialog.Builder(activity)
                .setTitle(title)
                .setSingleChoiceItems(labels.toTypedArray(), current) { _, index ->
                    apply(index)
                    open()
                }
                .setNegativeButton("Cancel", null)
                .create()
                .also { shown ->
                    shown.show()
                    shown.listView.setSelection(current)
                    shown.listView.requestFocus()
                }
    }

    private fun save(change: () -> Unit) {
        try {
            change()
        } catch (_: IOException) {
            Toast.makeText(activity, "Settings could not be saved. Try again.", Toast.LENGTH_LONG)
                .show()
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
