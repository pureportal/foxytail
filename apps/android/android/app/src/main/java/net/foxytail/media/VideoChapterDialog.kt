package net.foxytail.media

import android.app.Activity
import android.app.AlertDialog

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class VideoChapterDialog(
    private val activity: Activity,
    private val controller: VideoController,
) {
    private var dialog: AlertDialog? = null

    fun open() {
        close()
        if (controller.closed || controller.busy || controller.source.chapters.isEmpty()) return
        val source = controller.source
        val chapters = source.chapters
        val position = controller.controls.currentPosition
        val current = chapters.indexOfLast { it.start * 1000 <= position }.coerceAtLeast(0)
        dialog =
            AlertDialog.Builder(activity)
                .setTitle("Chapters")
                .setItems(chapters.map { it.label(source.protectedContent) }.toTypedArray()) {
                    _,
                    index ->
                    if (!controller.closed && !controller.busy && controller.source === source)
                        controller.controls.seekTo((chapters[index].start * 1000).toLong())
                }
                .setNegativeButton("Close", null)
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
}
