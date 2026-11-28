package net.foxytail.media

import android.app.Activity
import android.app.AlertDialog
import android.net.Uri
import android.util.TypedValue
import android.view.Gravity
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import java.util.Locale
import java.util.concurrent.Executors

internal const val SUBTITLE_FILE_REQUEST = 4107

private val sleepMinutes = listOf(1, 5, 15, 30, 60, 90, 120, 180)

internal class VideoTrackDialog(
    private val activity: Activity,
    private val video: VideoController,
    private val style: () -> Unit,
) {
    private var dialog: AlertDialog? = null
    private val copier = Executors.newSingleThreadExecutor()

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
        val local = video.loadedSubtitle
        val files = canLoadFiles
        val load = options.size + if (local != null) 1 else 0
        val labels =
            options.map { it.label + if (it.selectable) "" else " — unavailable" } +
                listOfNotNull(local?.name) +
                listOfNotNull("Load subtitle file".takeIf { files }) +
                activity.getString(R.string.playback_subtitle_style)
        choose(
            "Subtitles",
            labels,
            labels.indices.map { it >= options.size || options[it].selectable },
            if (local != null) options.size
            else
                options.indexOfFirst {
                    it.index == source.selection.subtitle && it.sidecar == source.selection.sidecar
                },
        ) { which ->
            when {
                which < options.size ->
                    video.selectSubtitle(
                        source.selection.copy(
                            subtitle = options[which].index,
                            sidecar = options[which].sidecar,
                            offsetMillis = 0,
                        )
                    )
                which == labels.lastIndex -> style()
                files && which == load ->
                    activity.startActivityForResult(DocumentProviders.openIntent(), SUBTITLE_FILE_REQUEST)
            }
        }
    }

    val canLoadFiles: Boolean
        get() = DocumentProviders.available(activity.packageManager)

    fun subtitleFileChosen(uri: Uri) {
        val itemId = video.source.itemId
        copier.execute {
            val subtitle =
                try {
                    LocalSubtitle.copy(activity, uri, itemId)
                } catch (_: Exception) {
                    null
                }
            activity.runOnUiThread {
                if (subtitle == null)
                    Toast.makeText(
                            activity,
                            "Choose an SRT, VTT, ASS or SSA file up to 10 MB.",
                            Toast.LENGTH_LONG,
                        )
                        .show()
                else if (available()) video.loadSubtitle(subtitle)
            }
        }
    }

    fun release() {
        close()
        copier.shutdownNow()
    }

    fun delay() {
        if (!available()) return
        close()
        var offset = video.source.selection.offsetMillis
        val density = activity.resources.displayMetrics.density
        val value =
            TextView(activity).apply {
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
                gravity = Gravity.CENTER
                minWidth = (120 * density).toInt()
                text = delayLabel(offset)
            }
        fun step(change: Int, label: String, description: String) =
            Button(activity).apply {
                text = label
                contentDescription = description
                setOnClickListener {
                    offset = (offset + change).coerceIn(-MAX_DELAY_MS, MAX_DELAY_MS)
                    value.text = delayLabel(offset)
                }
            }
        val later = step(DELAY_STEP_MS, "+", "Show subtitles later")
        val padding = (16 * density).toInt()
        dialog =
            AlertDialog.Builder(activity)
                .setTitle("Subtitle delay")
                .setView(
                    LinearLayout(activity).apply {
                        gravity = Gravity.CENTER
                        setPadding(padding, padding, padding, 0)
                        addView(step(-DELAY_STEP_MS, "−", "Show subtitles earlier"))
                        addView(value)
                        addView(later)
                    }
                )
                .setPositiveButton("Apply") { _, _ -> applyDelay(offset) }
                .setNeutralButton("Reset") { _, _ -> applyDelay(0) }
                .setNegativeButton("Cancel", null)
                .create()
                .also { shown ->
                    shown.show()
                    later.requestFocus()
                }
    }

    private fun applyDelay(offset: Int) {
        if (available() && offset != video.source.selection.offsetMillis)
            video.select(video.source.selection.copy(offsetMillis = offset))
        dialog = null
    }

    private fun delayLabel(offset: Int) =
        (if (offset > 0) "+" else "") + String.format(Locale.ROOT, "%.1f s", offset / 1000.0)

    private companion object {
        const val DELAY_STEP_MS = 100
        const val MAX_DELAY_MS = 600_000
    }
}
