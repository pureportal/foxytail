package net.foxytail.media

import android.app.Activity
import android.app.AlertDialog
import android.widget.Toast
import java.io.IOException

internal class SubtitleStyleDialog(
    private val activity: Activity,
    private val changed: (PlaybackPreferences) -> Unit,
) {
    private var dialog: AlertDialog? = null

    fun close() {
        dialog?.dismiss()
        dialog = null
    }

    fun show(video: VideoController) {
        close()
        val fields = fields(video.preferences)
        dialog =
            AlertDialog.Builder(activity)
                .setTitle(R.string.playback_subtitle_style)
                .setItems(
                    fields.map { "${it.label} · ${it.selectedLabel(video.preferences)}" }.toTypedArray()
                ) { _, which ->
                    dialog = null
                    choose(video, fields[which])
                }
                .setNegativeButton("Close", null)
                .create()
                .also { shown ->
                    shown.show()
                    shown.listView.setSelection(0)
                    shown.listView.requestFocus()
                }
    }

    private fun choose(video: VideoController, field: StyleField) {
        val selected = field.options.indexOfFirst { it.first == field.value(video.preferences) }
        dialog =
            AlertDialog.Builder(activity)
                .setTitle(field.label)
                .setSingleChoiceItems(field.options.map { it.second }.toTypedArray(), selected) {
                    _,
                    which ->
                    close()
                    if (!video.closed) save(video, field.change(video.preferences, field.options[which].first))
                    show(video)
                }
                .setNegativeButton("Cancel", null)
                .create()
                .also { shown ->
                    shown.show()
                    shown.listView.setSelection(selected)
                    shown.listView.requestFocus()
                }
    }

    private fun save(video: VideoController, next: PlaybackPreferences) {
        try {
            video.changePreferences(activity, next)
            changed(next)
        } catch (_: IOException) {
            Toast.makeText(activity, "Settings could not be saved. Try again.", Toast.LENGTH_LONG)
                .show()
        }
    }

    private fun fields(preferences: PlaybackPreferences): List<StyleField> {
        val custom = preferences.subtitleStyle != "system"
        return listOfNotNull(
            StyleField(
                    "Size",
                    PlaybackPreferences.SUBTITLE_SIZES.map { it.toString() to "$it%" },
                    { it.subtitleSize.toString() },
                    { current, value -> current.copy(subtitleSize = value.toInt()) },
                )
                .takeIf { custom },
            StyleField(
                "Position",
                listOf("bottom" to "Bottom", "middle" to "Middle", "top" to "Top"),
                { it.subtitlePosition },
                { current, value -> current.copy(subtitlePosition = value) },
            ),
            StyleField(
                "Style",
                listOf(
                    "outline" to "Outline",
                    "shadow" to "Shadow",
                    "box" to "Background",
                    "system" to "System",
                ),
                { it.subtitleStyle },
                { current, value -> current.copy(subtitleStyle = value) },
            ),
            StyleField(
                    "Color",
                    listOf(
                        "white" to "White",
                        "yellow" to "Yellow",
                        "cyan" to "Cyan",
                        "green" to "Green",
                    ),
                    { it.subtitleColor },
                    { current, value -> current.copy(subtitleColor = value) },
                )
                .takeIf { custom },
            StyleField(
                    "Font",
                    listOf("sans-serif" to "Sans serif", "serif" to "Serif", "monospace" to "Monospace"),
                    { it.subtitleFont },
                    { current, value -> current.copy(subtitleFont = value) },
                )
                .takeIf { custom },
        )
    }

    private class StyleField(
        val label: String,
        val options: List<Pair<String, String>>,
        val value: (PlaybackPreferences) -> String,
        val change: (PlaybackPreferences, String) -> PlaybackPreferences,
    ) {
        fun selectedLabel(preferences: PlaybackPreferences) =
            options.first { it.first == value(preferences) }.second
    }
}
