package net.foxytail.media

import android.app.Activity
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.provider.Settings
import android.util.TypedValue
import android.view.GestureDetector
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import android.widget.TextView
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import kotlin.math.abs
import kotlin.math.roundToInt

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class PlaybackGestures(private val activity: Activity, private val view: PlayerView) :
    GestureDetector.SimpleOnGestureListener(), ScaleGestureDetector.OnScaleGestureListener {
    private enum class Slide(val label: String) {
        BRIGHTNESS("Brightness"),
        VOLUME("Volume"),
    }

    private val density = activity.resources.displayMetrics.density
    private val audio = activity.getSystemService(AudioManager::class.java)
    private val taps = GestureDetector(activity, this)
    private val pinch = ScaleGestureDetector(activity, this)
    private val seek = TapSeek(SEEK_STEP_MS, CHAIN_MS)
    private val fade = Runnable { feedback.visibility = View.INVISIBLE }
    private var speedBeforeHold: Float? = null
    private var slide: Slide? = null
    private var level = 0f
    private var pinched = false
    private var stretch = 1f

    val feedback =
        TextView(activity).apply {
            val side = (16 * density).toInt()
            setPadding(side, side / 2, side, side / 2)
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            background =
                GradientDrawable().apply {
                    cornerRadius = 24 * density
                    setColor(FEEDBACK_COLOR)
                }
            visibility = View.INVISIBLE
        }

    init {
        view.setOnTouchListener { _, event -> touch(event) }
    }

    private fun touch(event: MotionEvent): Boolean {
        if (!view.useController) return false
        if (event.actionMasked == MotionEvent.ACTION_DOWN) {
            slide = null
            pinched = false
        }
        pinch.onTouchEvent(event)
        taps.onTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL)
            releaseHold()
        return true
    }

    override fun onDown(event: MotionEvent) = true

    override fun onSingleTapUp(event: MotionEvent): Boolean {
        if (seek.chained(event.eventTime)) seekFrom(event)
        return true
    }

    override fun onSingleTapConfirmed(event: MotionEvent): Boolean {
        if (!seek.chained(event.eventTime)) view.performClick()
        return true
    }

    override fun onDoubleTap(event: MotionEvent): Boolean {
        seekFrom(event)
        return true
    }

    override fun onLongPress(event: MotionEvent) {
        val player = view.player ?: return
        if (
            pinched ||
                PlayerStore.listening ||
                !player.isPlaying ||
                !player.isCommandAvailable(Player.COMMAND_SET_SPEED_AND_PITCH)
        )
            return
        view.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
        speedBeforeHold = player.playbackParameters.speed
        player.setPlaybackSpeed(HOLD_SPEED)
        view.hideController()
        feedback.removeCallbacks(fade)
        feedback.text = "${HOLD_SPEED.toInt()}×"
        feedback.visibility = View.VISIBLE
    }

    override fun onScroll(
        start: MotionEvent?,
        event: MotionEvent,
        distanceX: Float,
        distanceY: Float,
    ): Boolean {
        if (start == null || pinched || event.pointerCount > 1) return false
        val current = slide ?: beginSlide(start, event) ?: return false
        level = (level + distanceY / (view.height * SLIDE_SPAN)).coerceIn(0f, 1f)
        when (current) {
            Slide.BRIGHTNESS -> changeBrightness()
            Slide.VOLUME ->
                audio.setStreamVolume(
                    AudioManager.STREAM_MUSIC,
                    (level * audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)).roundToInt(),
                    0,
                )
        }
        announce("${current.label} ${(level * 100).roundToInt()}%")
        return true
    }

    override fun onScaleBegin(detector: ScaleGestureDetector): Boolean {
        pinched = true
        stretch = 1f
        return true
    }

    override fun onScale(detector: ScaleGestureDetector): Boolean {
        stretch *= detector.scaleFactor
        return true
    }

    override fun onScaleEnd(detector: ScaleGestureDetector) {
        val fill = stretch > 1
        if (abs(stretch - 1) < PINCH_THRESHOLD) return
        PlayerStore.resizeMode =
            if (fill) AspectRatioFrameLayout.RESIZE_MODE_ZOOM
            else AspectRatioFrameLayout.RESIZE_MODE_FIT
        view.resizeMode = PlayerStore.resizeMode
        announce(if (fill) "Fill" else "Fit")
    }

    fun releaseHold() {
        val speed = speedBeforeHold ?: return
        speedBeforeHold = null
        view.player?.setPlaybackSpeed(speed)
        fade.run()
    }

    private fun seekFrom(event: MotionEvent) {
        val player = view.player ?: return
        if (
            player.duration == C.TIME_UNSET ||
                !player.isCommandAvailable(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
        )
            return
        val forward = event.x > view.width / 2
        val total = seek.tap(forward, event.eventTime) / 1000
        if (forward) player.seekForward() else player.seekBack()
        announce(if (forward) "+$total s" else "−${-total} s")
    }

    private fun beginSlide(start: MotionEvent, event: MotionEvent): Slide? {
        val edge = EDGE_DP * density
        if (start.y < edge || start.y > view.height - edge) return null
        if (abs(event.y - start.y) < abs(event.x - start.x)) return null
        val chosen = if (start.x < view.width / 2) Slide.BRIGHTNESS else Slide.VOLUME
        if (chosen == Slide.VOLUME && audio.isVolumeFixed) return null
        level =
            if (chosen == Slide.BRIGHTNESS) brightness()
            else
                audio.getStreamVolume(AudioManager.STREAM_MUSIC).toFloat() /
                    audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        slide = chosen
        return chosen
    }

    private fun brightness(): Float {
        val chosen = activity.window.attributes.screenBrightness
        if (chosen >= 0) return chosen
        return Settings.System.getInt(
            activity.contentResolver,
            Settings.System.SCREEN_BRIGHTNESS,
            SYSTEM_BRIGHTNESS / 2,
        ) / SYSTEM_BRIGHTNESS.toFloat()
    }

    private fun changeBrightness() {
        activity.window.attributes =
            activity.window.attributes.apply {
                screenBrightness = level.coerceAtLeast(DIMMEST)
            }
    }

    private fun announce(text: String) {
        feedback.text = text
        feedback.visibility = View.VISIBLE
        feedback.removeCallbacks(fade)
        feedback.postDelayed(fade, FEEDBACK_MS)
    }

    private companion object {
        const val CHAIN_MS = 700L
        const val FEEDBACK_MS = 700L
        const val HOLD_SPEED = 2f
        const val SLIDE_SPAN = 0.7f
        const val PINCH_THRESHOLD = 0.12f
        const val EDGE_DP = 40
        const val DIMMEST = 0.01f
        const val SYSTEM_BRIGHTNESS = 255
        const val FEEDBACK_COLOR = 0xB3000000.toInt()
    }
}
