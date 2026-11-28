package net.foxytail.media

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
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
    private var target: Offer? = null
    private var offered: Offer? = null
    private var dismissed: Offer? = null
    private var skippedItem: String? = null
    private var restartUntil: Long? = null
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

    fun controlsHidden() {
        if (button.visibility == View.VISIBLE) button.requestFocus()
    }

    private fun update() {
        val current = video?.takeIf { !it.closed && !it.busy }
        val position = (current?.controls?.currentPosition ?: 0) / 1000.0
        val chapter = current?.source?.chapters?.find { position >= it.start && position < it.end }
        if (video?.source?.itemId != skippedItem) {
            skippedItem = video?.source?.itemId
            skipped.clear()
            restartUntil = if ((video?.source?.resumePosition ?: 0.0) > 0) 0L else null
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
        val offer = current?.let { offer(it, chapter, position) }
        if (offer != dismissed) dismissed = null
        if (offer == null || offer == dismissed) {
            target = null
            hide()
            return
        }
        target = offer
        button.text = offer.label
        button.visibility = View.VISIBLE
        if (offered != offer) {
            offered = offer
            if (!view.isControllerFullyVisible) button.requestFocus()
        }
    }

    private fun offer(current: VideoController, chapter: VideoChapter?, position: Double): Offer? {
        val duration = current.source.duration
        val now = SystemClock.elapsedRealtime()
        if (restartUntil == 0L && current.controls.playbackState == Player.STATE_READY)
            restartUntil = now + RESTART_OFFER_MS
        val creditsRoll =
            current.queued &&
                (chapter?.credits == true ||
                    duration > 60 && duration - position < 30 && position > 0)
        return when {
            restartUntil?.let { now < it } == true -> Offer.Restart
            creditsRoll -> Offer.Next
            chapter != null -> chapter.skipLabel(duration)?.let { Offer.Skip(chapter, it) }
            else -> null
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
        val offer = target ?: return
        when (offer) {
            Offer.Restart -> current.controls.seekTo(0)
            Offer.Next -> current.advance(1)
            is Offer.Skip -> current.controls.seekTo((offer.chapter.end * 1000).toLong())
        }
        if (offer == Offer.Restart) restartUntil = null
        dismissed = offer
        target = null
        hide()
    }

    private sealed class Offer(val label: String) {
        object Restart : Offer("Start over")

        object Next : Offer("Up next")

        data class Skip(val chapter: VideoChapter, val text: String) : Offer(text)
    }

    private companion object {
        const val POLL_MS = 500L
        const val RESTART_OFFER_MS = 10_000L
        val selectKeys =
            setOf(
                KeyEvent.KEYCODE_DPAD_CENTER,
                KeyEvent.KEYCODE_ENTER,
                KeyEvent.KEYCODE_NUMPAD_ENTER,
                KeyEvent.KEYCODE_BUTTON_A,
            )
    }
}
