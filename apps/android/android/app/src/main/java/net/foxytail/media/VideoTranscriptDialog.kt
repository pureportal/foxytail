package net.foxytail.media

import android.app.Activity
import android.app.AlertDialog
import android.os.Handler
import android.os.Looper
import android.text.Editable
import android.text.TextWatcher
import android.widget.ArrayAdapter
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.TextView
import android.widget.Toast
import androidx.core.view.doOnLayout
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.extractor.text.DefaultSubtitleParserFactory
import androidx.media3.extractor.text.SubtitleParser
import java.util.Locale
import java.util.concurrent.Executors
import okhttp3.Request

internal class TranscriptLine(val startMs: Long, val text: String) {
    override fun toString(): String {
        val seconds = startMs / 1000
        val time =
            if (seconds >= 3600)
                String.format(
                    Locale.ROOT,
                    "%d:%02d:%02d",
                    seconds / 3600,
                    seconds / 60 % 60,
                    seconds % 60,
                )
            else String.format(Locale.ROOT, "%d:%02d", seconds / 60, seconds % 60)
        return "$time  $text"
    }
}

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal fun transcriptLines(bytes: ByteArray, mimeType: String, offsetMs: Long): List<TranscriptLine> {
    val format = Format.Builder().setSampleMimeType(mimeType).build()
    val lines = mutableListOf<TranscriptLine>()
    val parser = DefaultSubtitleParserFactory().create(format)
    parser.parse(bytes, SubtitleParser.OutputOptions.allCues()) { cues ->
        val text = cues.cues.joinToString(" ") { it.text?.toString().orEmpty() }.trim()
        if (text.isNotEmpty())
            lines.add(TranscriptLine(offsetMs + cues.startTimeUs / 1000, text.replace('\n', ' ')))
    }
    return lines.sortedBy { it.startMs }
}

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class VideoTranscriptDialog(
    private val activity: Activity,
    private val controller: VideoController,
) {
    private val main = Handler(Looper.getMainLooper())
    private val work = Executors.newSingleThreadExecutor()
    private var dialog: AlertDialog? = null
    private var request = 0

    val available: Boolean
        get() = controller.loadedSubtitle != null || subtitleUrl() != null

    fun open() {
        close()
        val local = controller.loadedSubtitle
        val url = subtitleUrl()
        if (local == null && url == null) return
        val source = controller.source
        val scope = ++request
        val offsetMs = (source.startPosition * 1000).toLong()
        work.execute {
            var problem = "Subtitles could not be loaded."
            val lines =
                try {
                    if (local != null) transcriptLines(local.read(), local.mimeType, offsetMs)
                    else transcriptLines(download(requireNotNull(url)), MimeTypes.TEXT_VTT, offsetMs)
                } catch (error: Exception) {
                    if (error is PlaybackApiError && error.code == "media_preparing")
                        problem = "Subtitles are still loading. Try again in a moment."
                    null
                }
            main.post {
                if (scope != request || controller.closed || controller.source !== source)
                    return@post
                if (lines == null)
                    Toast.makeText(activity, problem, Toast.LENGTH_LONG).show()
                else show(lines)
            }
        }
    }

    fun close() {
        request++
        dialog?.dismiss()
        dialog = null
    }

    fun release() {
        close()
        work.shutdownNow()
    }

    private fun subtitleUrl() =
        controller.source.item.localConfiguration
            ?.subtitleConfigurations
            ?.firstOrNull()
            ?.uri
            ?.toString()

    private fun download(url: String) =
        controller.http.newCall(Request.Builder().url(url).build()).execute().use { response ->
            if (response.code == 503) throw PlaybackApiError("media_preparing")
            if (!response.isSuccessful) throw PlaybackApiError("playback_unavailable")
            response.body?.bytes() ?: throw PlaybackApiError("playback_unavailable")
        }

    private fun show(lines: List<TranscriptLine>) {
        val density = activity.resources.displayMetrics.density
        val padding = (20 * density).toInt()
        val adapter = ArrayAdapter(activity, android.R.layout.simple_list_item_1, lines.toMutableList())
        val empty =
            TextView(activity).apply {
                text = "No lines found"
                setPadding(padding, padding, padding, padding)
            }
        val list =
            ListView(activity).apply {
                this.adapter = adapter
                emptyView = empty
                setOnItemClickListener { _, _, index, _ ->
                    val line = adapter.getItem(index) ?: return@setOnItemClickListener
                    if (!controller.closed && !controller.busy) controller.controls.seekTo(line.startMs)
                    close()
                }
            }
        val search =
            EditText(activity).apply {
                hint = "Search"
                isSingleLine = true
                addTextChangedListener(
                    object : TextWatcher {
                        override fun beforeTextChanged(
                            text: CharSequence?,
                            start: Int,
                            count: Int,
                            after: Int,
                        ) = Unit

                        override fun onTextChanged(
                            text: CharSequence?,
                            start: Int,
                            before: Int,
                            count: Int,
                        ) = Unit

                        override fun afterTextChanged(text: Editable?) {
                            val query = text.toString().trim().lowercase()
                            adapter.clear()
                            adapter.addAll(
                                if (query.isEmpty()) lines
                                else lines.filter { it.text.lowercase().contains(query) }
                            )
                        }
                    }
                )
            }
        val results =
            FrameLayout(activity).apply {
                addView(empty)
                addView(list)
            }
        val layout =
            LinearLayout(activity).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(padding, padding / 2, padding, 0)
                addView(search)
                addView(results)
            }
        val position = controller.controls.currentPosition
        val current = lines.indexOfLast { it.startMs <= position }.coerceAtLeast(0)
        dialog =
            AlertDialog.Builder(activity)
                .setTitle(R.string.playback_transcript)
                .setView(layout)
                .setNegativeButton("Close", null)
                .create()
                .also { shown ->
                    shown.show()
                    results.doOnLayout { it.minimumHeight = it.height }
                    list.setSelection(current)
                    list.requestFocus()
                }
    }
}
