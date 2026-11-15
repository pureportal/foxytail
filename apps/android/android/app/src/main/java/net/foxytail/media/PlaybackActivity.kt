package net.foxytail.media

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ProgressBar
import android.widget.Toast
import androidx.media3.common.Player
import androidx.media3.ui.DefaultTimeBar
import androidx.media3.ui.PlayerView
import androidx.media3.ui.R.drawable as Media3Drawables

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
class PlaybackActivity : Activity() {
    private lateinit var view: PlayerView
    private lateinit var audio: ImageButton
    private lateinit var videoTrack: ImageButton
    private lateinit var subtitles: ImageButton
    private lateinit var delay: ImageButton
    private lateinit var chapters: ImageButton
    private lateinit var version: ImageButton
    private lateinit var sleep: ImageButton
    private lateinit var quality: ImageButton
    private lateinit var skip: VideoSkipButton
    private lateinit var preparing: ProgressBar
    private var engine: Player? = null
    private var video: VideoController? = null
    private var trackDialog: VideoTrackDialog? = null
    private var chapterDialog: VideoChapterDialog? = null
    private var errorDialog: AlertDialog? = null
    private var lastError: String? = null
    private val changed: () -> Unit = { refresh() }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        if (PlayerStore.player == null) {
            finish()
            return
        }
        window.setBackgroundDrawable(ColorDrawable(Color.BLACK))
        view =
            PlayerView(this).apply {
                useController = true
                setShowSubtitleButton(false)
                setShowBuffering(PlayerView.SHOW_BUFFERING_ALWAYS)
                setShutterBackgroundColor(Color.BLACK)
                setBackgroundColor(Color.BLACK)
                requestFocus()
            }
        view.findViewById<DefaultTimeBar>(androidx.media3.ui.R.id.exo_progress).apply {
            setKeyTimeIncrement(SEEK_STEP_MS)
            setAdMarkerColor(CHAPTER_MARKER_COLOR)
            setPlayedAdMarkerColor(CHAPTER_MARKER_COLOR)
        }
        audio =
            controlButton(R.string.playback_audio, Media3Drawables.exo_styled_controls_audiotrack) {
                trackDialog?.audio()
            }
        videoTrack =
            controlButton(R.string.playback_video, R.drawable.playback_video_track) {
                trackDialog?.videoTrack()
            }
        subtitles =
            controlButton(
                R.string.playback_subtitles,
                Media3Drawables.exo_styled_controls_subtitle_off,
            ) {
                trackDialog?.subtitles()
            }
        delay =
            controlButton(R.string.playback_subtitle_delay, R.drawable.playback_subtitle_delay) {
                trackDialog?.delay()
            }
        chapters =
            controlButton(R.string.playback_chapters, R.drawable.playback_chapters) {
                chapterDialog?.open()
            }
        version =
            controlButton(R.string.playback_version, R.drawable.playback_versions) {
                trackDialog?.version()
            }
        sleep =
            controlButton(R.string.playback_sleep, R.drawable.playback_sleep) {
                trackDialog?.sleep()
            }
        quality =
            controlButton(R.string.playback_quality, R.drawable.playback_quality) {
                trackDialog?.quality()
            }
        view.findViewById<ViewGroup>(androidx.media3.ui.R.id.exo_basic_controls).apply {
            listOf(sleep, quality, chapters, delay, subtitles, videoTrack, audio, version)
                .forEach { addView(it, 0) }
        }
        skip = VideoSkipButton(this, view)
        preparing = ProgressBar(this).apply { visibility = View.GONE }
        setContentView(
            FrameLayout(this).apply {
                setBackgroundColor(Color.BLACK)
                addView(
                    view,
                    FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT,
                    ),
                )
                addView(
                    skip.button,
                    FrameLayout.LayoutParams(
                            FrameLayout.LayoutParams.WRAP_CONTENT,
                            FrameLayout.LayoutParams.WRAP_CONTENT,
                            Gravity.BOTTOM or Gravity.END,
                        )
                        .apply {
                            val density = resources.displayMetrics.density
                            setMargins(0, 0, (48 * density).toInt(), (120 * density).toInt())
                        },
                )
                addView(
                    preparing,
                    FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.WRAP_CONTENT,
                        FrameLayout.LayoutParams.WRAP_CONTENT,
                        Gravity.CENTER,
                    ),
                )
            }
        )
        bind()
    }

    private fun controlButton(label: Int, icon: Int, action: () -> Unit) =
        ImageButton(
                this,
                null,
                0,
                androidx.media3.ui.R.style.ExoStyledControls_Button_Bottom,
            )
            .apply {
            setImageResource(icon)
            contentDescription = getString(label)
            visibility = View.GONE
            setOnClickListener { action() }
        }

    private fun bind() {
        if (video?.changed === changed) video?.changed = null
        trackDialog?.close()
        chapterDialog?.close()
        engine = PlayerStore.player
        video = PlayerStore.video
        video?.changed = changed
        trackDialog = video?.let { VideoTrackDialog(this, it) }
        chapterDialog = video?.let { VideoChapterDialog(this, it) }
        skip.attach(video)
        view.player = PlayerStore.music?.controls ?: video?.controls ?: engine
        view.setShowSubtitleButton(PlayerStore.offline != null)
        if (PlayerStore.sensitive || ProtectedScope.enabled)
            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        refresh()
    }

    private fun refresh() {
        val current = video
        if (current?.closed == true || engine == null || engine !== PlayerStore.player) {
            trackDialog?.close()
            chapterDialog?.close()
            errorDialog?.dismiss()
            view.player = null
            if (current?.errorCode != null)
                Toast.makeText(
                        this,
                        when {
                            current.errorCode == "video_queue_blocked" ->
                                "Next episode is unavailable."
                            current.failure == VideoFailure.PLAYBACK ->
                                "This video can't be played on this device."
                            else -> "Playback stopped. Reconnect and try again."
                        },
                        Toast.LENGTH_LONG,
                    )
                    .show()
            finish()
            return
        }
        val source = current?.source
        val subtitle = source?.tracks?.selected(source.selection) != null
        show(audio, source != null && source.tracks.audio.size > 1)
        show(videoTrack, source != null && source.tracks.videos.size > 1)
        show(version, source != null && source.versions.size > 1)
        show(sleep, source != null)
        show(quality, source != null && source.tracks.qualities.isNotEmpty())
        show(subtitles, source != null && source.tracks.subtitles.isNotEmpty())
        subtitles.setImageResource(
            if (subtitle) Media3Drawables.exo_styled_controls_subtitle_on
            else Media3Drawables.exo_styled_controls_subtitle_off
        )
        show(
            delay,
            subtitle && source?.subtitleBurnIn == false && !source.subtitleEmbedded,
        )
        show(chapters, source != null && source.chapters.size > 1)
        listOf(audio, videoTrack, subtitles, delay, chapters, version, sleep, quality)
            .forEach { it.isEnabled = current?.busy == false }
        view.setShowPreviousButton(current?.queued == true)
        view.setShowNextButton(current?.queued == true)
        val markers =
            source?.chapters.orEmpty().map { (it.start * 1000).toLong() }.filter { it > 0 }
        view.setExtraAdGroupMarkers(markers.toLongArray(), BooleanArray(markers.size))
        preparing.visibility = if (current?.busy == true) View.VISIBLE else View.GONE
        if (current?.busy == true) trackDialog?.close()
        if (current?.busy == true) chapterDialog?.close()
        if (current?.errorCode != null && current.errorCode != lastError) {
            errorDialog?.dismiss()
            errorDialog =
                AlertDialog.Builder(this)
                    .setMessage(
                        if (current.failure == VideoFailure.QUEUE)
                            "Playback could not advance. Resume the episode queue."
                        else "Track change failed. Choose a track and try again."
                    )
                    .setPositiveButton("Close", null)
                    .create()
                    .also { it.show() }
        }
        lastError = current?.errorCode
    }

    private companion object {
        const val SEEK_STEP_MS = 10_000L
        const val CHAPTER_MARKER_COLOR = 0xCCFFFFFF.toInt()
    }

    private fun show(button: ImageButton, visible: Boolean) {
        button.visibility = if (visible) View.VISIBLE else View.GONE
    }

    override fun onPause() {
        super.onPause()
        if (isFinishing && engine === PlayerStore.player && PlayerStore.music == null) {
            stopService(Intent(this, PlaybackService::class.java))
            PlayerStore.stop()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        bind()
    }

    override fun onStop() {
        super.onStop()
        if (::skip.isInitialized) skip.stop()
        if (engine === PlayerStore.player) PlayerStore.foreground = false
        if (engine === PlayerStore.player && PlayerStore.sensitive) {
            PlayerStore.stop()
            finish()
        }
    }

    override fun onStart() {
        super.onStart()
        if (::view.isInitialized && engine !== PlayerStore.player) bind()
        if (engine === PlayerStore.player) PlayerStore.foreground = true
        if (::skip.isInitialized) skip.start()
    }

    override fun onDestroy() {
        if (::view.isInitialized) view.player = null
        if (video?.changed === changed) video?.changed = null
        trackDialog?.close()
        errorDialog?.dismiss()
        chapterDialog?.close()
        super.onDestroy()
    }
}
