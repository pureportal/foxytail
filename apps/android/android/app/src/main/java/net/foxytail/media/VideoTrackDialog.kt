package net.foxytail.media

import android.app.Activity
import android.app.AlertDialog
import android.text.InputType
import android.widget.ArrayAdapter
import android.widget.EditText
import java.math.BigDecimal
import kotlin.math.roundToInt

private val sleepMinutes = listOf(1, 5, 15, 30, 60, 90, 120, 180)

internal class VideoTrackDialog(
    private val activity: Activity,
    private val video: VideoController,
) {
    private var dialog: AlertDialog? = null

    fun close() {
        dialog?.dismiss()
        dialog = null
    }

    private fun available() = !video.closed && !video.busy && PlayerStore.video === video

    private fun choose(
        title: String,
        options: List<VideoTrack>,
        selected: Int,
        apply: (VideoTrack) -> Unit,
    ) =
        choose(
            title,
            options.map { it.label + if (it.selectable) "" else " — unavailable" },
            options.map { it.selectable },
            selected,
        ) {
            apply(options[it])
        }

    private fun choose(
        title: String,
        labels: List<String>,
        selectable: List<Boolean>,
        selected: Int,
        apply: (Int) -> Unit,
    ) {
        close()
        val adapter =
            object :
                ArrayAdapter<String>(
                    activity,
                    android.R.layout.simple_list_item_single_choice,
                    labels,
                ) {
                override fun isEnabled(position: Int): Boolean = selectable[position]

                override fun areAllItemsEnabled(): Boolean = selectable.all { it }
            }
        dialog =
            AlertDialog.Builder(activity)
                .setTitle(title)
                .setSingleChoiceItems(adapter, selected) { _, which ->
                    if (available() && selectable[which]) apply(which)
                    close()
                }
                .setNegativeButton("Cancel", null)
                .create()
                .also { shown ->
                    shown.show()
                    shown.listView.setSelection(selected.coerceAtLeast(0))
                    shown.listView.requestFocus()
                }
    }

    fun audio() {
        if (!available()) return
        val source = video.source
        choose(
            "Audio",
            source.tracks.audio,
            source.tracks.audio.indexOfFirst { it.index == source.selection.audio },
        ) {
            video.select(source.selection.copy(audio = it.index))
        }
    }

    fun videoTrack() {
        if (!available()) return
        val source = video.source
        choose(
            "Video",
            source.tracks.videos,
            source.tracks.videos.indexOfFirst { it.index == source.selection.video },
        ) {
            video.select(source.selection.copy(video = it.index))
        }
    }

    fun version() {
        if (!available()) return
        val source = video.source
        val versions = source.versions
        choose(
            "Version",
            versions.map { it.label },
            versions.map { true },
            versions.indexOfFirst { it.fileId == source.tracks.fileId },
        ) {
            if (versions[it].fileId != source.tracks.fileId)
                video.select(VideoSelection(versions[it].fileId))
        }
    }

    fun quality() {
        if (!available()) return
        val qualities = video.source.tracks.qualities
        choose(
            "Quality",
            listOf("Original") + qualities.map { it.label },
            List(qualities.size + 1) { true },
            qualities.indexOf(video.quality) + 1,
        ) {
            video.changeQuality(if (it == 0) null else qualities[it - 1])
        }
    }

    fun sleep() {
        if (!available()) return
        val current = video.sleepTimer.minutes
        choose(
            "Sleep timer",
            listOf("Off") + sleepMinutes.map { if (it == 1) "1 minute" else "$it minutes" },
            List(sleepMinutes.size + 1) { true },
            if (current == 0) 0 else sleepMinutes.indexOf(current) + 1,
        ) {
            video.sleepTimer.setMinutes(if (it == 0) 0 else sleepMinutes[it - 1])
        }
    }

    fun subtitles() {
        if (!available()) return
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

    fun delay() {
        if (!available()) return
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
                } else if (available()) {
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
