package net.foxytail.media

import android.app.Activity
import android.app.AlertDialog
import android.text.InputType
import android.widget.ArrayAdapter
import android.widget.EditText
import java.math.BigDecimal
import kotlin.math.roundToInt

internal class VideoTrackDialog(
    private val activity: Activity,
    private val video: VideoController,
) {
    private var dialog: AlertDialog? = null

    fun close() {
        dialog?.dismiss()
        dialog = null
    }

    fun open() {
        if (video.closed || video.busy || PlayerStore.video !== video) return
        val actions = mutableListOf<Pair<String, () -> Unit>>()
        if (video.source.tracks.audio.size > 1) actions.add("Audio" to ::audio)
        if (video.source.tracks.subtitles.isNotEmpty()) actions.add("Subtitles" to ::subtitles)
        if (video.source.tracks.selected(video.source.selection) != null)
            actions.add("Subtitle delay" to ::delay)
        if (actions.isEmpty()) return
        close()
        dialog =
            AlertDialog.Builder(activity)
                .setTitle("Tracks")
                .setItems(actions.map { it.first }.toTypedArray()) { _, which ->
                    actions[which].second()
                }
                .setNegativeButton("Close", null)
                .create()
                .also { it.show() }
    }

    private fun choose(
        title: String,
        options: List<VideoTrack>,
        selected: Int,
        apply: (VideoTrack) -> Unit,
    ) {
        close()
        val adapter =
            object :
                ArrayAdapter<String>(
                    activity,
                    android.R.layout.simple_list_item_single_choice,
                    options.map { it.label + if (it.selectable) "" else " — unavailable" },
                ) {
                override fun isEnabled(position: Int): Boolean = options[position].selectable

                override fun areAllItemsEnabled(): Boolean = options.all { it.selectable }
            }
        dialog =
            AlertDialog.Builder(activity)
                .setTitle(title)
                .setSingleChoiceItems(adapter, selected) { _, which ->
                    if (
                        !video.closed &&
                            !video.busy &&
                            PlayerStore.video === video &&
                            options[which].selectable
                    )
                        apply(options[which])
                    close()
                }
                .setNegativeButton("Cancel", null)
                .create()
                .also { it.show() }
    }

    private fun audio() {
        val source = video.source
        choose(
            "Audio",
            source.tracks.audio,
            source.tracks.audio.indexOfFirst { it.index == source.selection.audio },
        ) {
            video.select(source.selection.copy(audio = it.index))
        }
    }

    private fun subtitles() {
        val source = video.source
        val options = listOf(VideoTrack(null, null, "Off", null, true)) + source.tracks.subtitles
        choose(
            "Subtitles",
            options,
            options.indexOfFirst {
                it.index == source.selection.subtitle && it.sidecar == source.selection.sidecar
            },
        ) {
            video.select(
                source.selection.copy(subtitle = it.index, sidecar = it.sidecar, offsetMillis = 0)
            )
        }
    }

    private fun delay() {
        close()
        val input =
            EditText(activity).apply {
                inputType =
                    InputType.TYPE_CLASS_NUMBER or
                        InputType.TYPE_NUMBER_FLAG_DECIMAL or
                        InputType.TYPE_NUMBER_FLAG_SIGNED
                setText(
                    BigDecimal.valueOf(video.source.selection.offsetMillis.toLong(), 3)
                        .stripTrailingZeros()
                        .toPlainString()
                )
                selectAll()
            }
        val current =
            AlertDialog.Builder(activity)
                .setTitle("Subtitle delay (seconds)")
                .setView(input)
                .setPositiveButton("Apply delay", null)
                .setNegativeButton("Cancel", null)
                .create()
        dialog = current
        current.setOnShowListener {
            current.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val seconds = input.text.toString().trim().replace(',', '.').toDoubleOrNull()
                if (seconds == null || !seconds.isFinite() || seconds !in -600.0..600.0) {
                    input.error = "Enter a delay from -600 to 600 seconds."
                } else if (!video.closed && !video.busy && PlayerStore.video === video) {
                    video.select(
                        video.source.selection.copy(offsetMillis = (seconds * 1000).roundToInt())
                    )
                    close()
                }
            }
        }
        current.show()
    }
}
