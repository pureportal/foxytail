package net.foxytail.media

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.KeyEvent
import android.view.View
import android.widget.Button
import android.widget.Toast
import androidx.media3.common.Player
import androidx.media3.ui.PlayerView

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class VideoSkipButton(context: Context, private val view: PlayerView) {
    private val handler = Handler(Looper.getMainLooper())
    private var video: VideoController? = null
    private var target: VideoChapter? = null
    private var offered: VideoChapter? = null
    private var dismissed: VideoChapter? = null
    private var skippedItem: String? = null
    private val skipped = mutableSetOf<Int>()
    private val tick =
        object : Runnable {
            override fun run() {
                update()
                handler.postDelayed(this, POLL_MS)
            }
        }

    val button =
        Button(context).apply {
            setBackgroundResource(R.drawable.playback_skip)
            setTextColor(context.getColorStateList(R.color.playback_skip_text))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            isAllCaps = false
            val horizontal = (24 * resources.displayMetrics.density).toInt()
            val vertical = (10 * resources.displayMetrics.density).toInt()
            setPadding(horizontal, vertical, horizontal, vertical)
            visibility = View.GONE
            setOnClickListener { skip() }
            setOnKeyListener { _, code, event ->
                val passed = code in selectKeys || code == KeyEvent.KEYCODE_BACK
                if (event.action != KeyEvent.ACTION_DOWN || passed) return@setOnKeyListener false
                view.showController()
                view.requestFocus()
                true
            }
        }

    fun attach(controller: VideoController?) {
        video = controller
        offered = null
        dismissed = null
        update()
    }

    fun start() {
        handler.removeCallbacks(tick)
        handler.post(tick)
    }

    fun stop() {
        handler.removeCallbacks(tick)
    }

    private fun update() {
        val current = video?.takeIf { !it.closed && !it.busy }
        val position = (current?.controls?.currentPosition ?: 0) / 1000.0
        val chapter = current?.source?.chapters?.find { position >= it.start && position < it.end }
        if (video?.source?.itemId != skippedItem) {
            skippedItem = video?.source?.itemId
            skipped.clear()
        }
        if (current != null && chapter != null && skipsAutomatically(current, chapter)) {
            skipped.add(chapter.index)
            current.controls.seekTo((chapter.end * 1000).toLong())
            Toast.makeText(
                    button.context,
                    if (chapter.recap) "Recap skipped" else "Intro skipped",
                    Toast.LENGTH_SHORT,
                )
                .show()
            target = null
            hide()
            return
        }
        val label = chapter?.skipLabel(current.source.duration)
        if (chapter != dismissed) dismissed = null
        if (chapter == null || label == null || chapter == dismissed) {
            target = null
            hide()
            return
        }
        target = chapter
        button.text = label
        button.visibility = View.VISIBLE
        if (offered != chapter) {
            offered = chapter
            if (!view.isControllerFullyVisible) button.requestFocus()
        }
    }

    private fun skipsAutomatically(current: VideoController, chapter: VideoChapter) =
        current.preferences.skipIntros &&
            chapter.intro &&
            chapter.index !in skipped &&
            current.controls.playbackState == Player.STATE_READY

    private fun hide() {
        if (button.visibility == View.GONE) return
        val focused = button.hasFocus()
        button.visibility = View.GONE
        if (focused) view.requestFocus()
    }

    private fun skip() {
        val current = video ?: return
        val chapter = target ?: return
        current.controls.seekTo((chapter.end * 1000).toLong())
        dismissed = chapter
        target = null
        hide()
    }

    private companion object {
        const val POLL_MS = 500L
        val selectKeys =
            setOf(
                KeyEvent.KEYCODE_DPAD_CENTER,
                KeyEvent.KEYCODE_ENTER,
                KeyEvent.KEYCODE_NUMPAD_ENTER,
                KeyEvent.KEYCODE_BUTTON_A,
            )
    }
}
