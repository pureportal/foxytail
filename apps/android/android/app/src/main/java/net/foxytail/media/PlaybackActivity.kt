package net.foxytail.media

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.media3.common.Player
import androidx.media3.ui.DefaultTimeBar
import androidx.media3.ui.PlayerView
import androidx.media3.ui.R.drawable as Media3Drawables
import net.foxytail.media.ambient.AmbientPlayerDialog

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
    private lateinit var picture: ImageButton
    private lateinit var stream: ImageButton
    private lateinit var ambient: ImageButton
    private lateinit var sound: ImageButton
    private lateinit var options: ImageButton
    private lateinit var speed: ImageButton
    private lateinit var transcript: ImageButton
    private lateinit var frame: ImageButton
    private lateinit var title: TextView
    private lateinit var remote: PlaybackRemote
    private lateinit var pictureDialog: VideoPictureDialog
    private lateinit var streamDialog: VideoStreamDialog
    private lateinit var ambientDialog: AmbientPlayerDialog
    private lateinit var optionsDialog: VideoOptionsDialog
    private lateinit var styleDialog: SubtitleStyleDialog
    private lateinit var captions: PlaybackPreferences
    private var controlsVisible = false
    private lateinit var frameCapture: VideoFrameCapture
    private lateinit var skip: VideoSkipButton
    private lateinit var preparing: ProgressBar
    private lateinit var seekPreview: VideoSeekPreview
    private lateinit var floating: FloatingVideo
    private var started = false
    private var watchingDialog: AlertDialog? = null
    private var engine: Player? = null
    private var video: VideoController? = null
    private var trackDialog: VideoTrackDialog? = null
    private var chapterDialog: VideoChapterDialog? = null
    private var transcriptDialog: VideoTranscriptDialog? = null
    private var errorDialog: AlertDialog? = null
    private var lastError: String? = null
    private var bufferNotice: VideoController? = null
    private val changed: () -> Unit = { refresh() }
    private val screen =
        object : Player.Listener {
            override fun onEvents(player: Player, events: Player.Events) {
                keepScreenOn(player)
                showTitle(player.mediaMetadata.title, view.isControllerFullyVisible)
                floating.update(player)
            }
        }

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
                resizeMode = PlayerStore.resizeMode
                requestFocus()
            }
        val timeBar =
            view.findViewById<DefaultTimeBar>(androidx.media3.ui.R.id.exo_progress).apply {
                setKeyTimeIncrement(SEEK_STEP_MS)
                setAdMarkerColor(CHAPTER_MARKER_COLOR)
                setPlayedAdMarkerColor(CHAPTER_MARKER_COLOR)
            }
        title =
            TextView(this).apply {
                setTextColor(Color.WHITE)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
                setShadowLayer(8f, 0f, 2f, Color.BLACK)
                maxLines = 1
                ellipsize = TextUtils.TruncateAt.END
                visibility = View.GONE
            }
        view.setControllerVisibilityListener(
            PlayerView.ControllerVisibilityListener { visibility ->
                showTitle(title.text, visibility == View.VISIBLE)
                controlsVisible = visibility == View.VISIBLE
                styleSubtitles()
                if (visibility != View.VISIBLE) {
                    skip.controlsHidden()
                    seekPreview.hide()
                }
            }
        )
        view.subtitleView?.addOnLayoutChangeListener {
            subtitles,
            _,
            top,
            _,
            bottom,
            _,
            oldTop,
            _,
            oldBottom ->
            if (bottom - top != oldBottom - oldTop) subtitles.post { styleSubtitles() }
        }
        pictureDialog = VideoPictureDialog(this, view)
        streamDialog = VideoStreamDialog(this)
        ambientDialog = AmbientPlayerDialog(this)
        optionsDialog = VideoOptionsDialog(this)
        styleDialog =
            SubtitleStyleDialog(this) {
                captions = it
                styleSubtitles()
            }
        frameCapture = VideoFrameCapture(this, view)
        seekPreview = VideoSeekPreview(this, timeBar) { skip.offering = !it }
        floating = FloatingVideo(this)
        remote =
            PlaybackRemote(
                view,
                timeBar,
                { if (audio.isShown) trackDialog?.audio() },
                { if (subtitles.isShown) trackDialog?.subtitles() },
            )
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
        stream =
            controlButton(R.string.playback_stream, R.drawable.playback_info) {
                PlayerStore.player?.let { streamDialog.open(it, video?.source) }
            }
        picture =
            controlButton(R.string.playback_picture, R.drawable.playback_picture) {
                pictureDialog.open()
            }
        ambient =
            controlButton(R.string.ambient_light, R.drawable.playback_ambient) {
                ambientDialog.open()
            }
        sound =
            controlButton(R.string.playback_sound, R.drawable.playback_sound) {
                optionsDialog.sound()
            }
        options =
            controlButton(R.string.playback_options, R.drawable.playback_options) {
                video?.let(optionsDialog::playback)
            }
        speed =
            controlButton(R.string.playback_speed, Media3Drawables.exo_styled_controls_speed) {
                PlayerStore.player?.let(optionsDialog::speed)
            }
        transcript =
            controlButton(R.string.playback_transcript, R.drawable.playback_transcript) {
                transcriptDialog?.open()
            }
        frame =
            controlButton(R.string.playback_save_frame, R.drawable.playback_frame) {
                video?.let(frameCapture::capture)
            }
        view.findViewById<ViewGroup>(androidx.media3.ui.R.id.exo_basic_controls).apply {
            listOf(
                    stream,
                    frame,
                    ambient,
                    options,
                    speed,
                    sleep,
                    sound,
                    picture,
                    quality,
                    chapters,
                    transcript,
                    delay,
                    subtitles,
                    videoTrack,
                    audio,
                    version,
                )
                .forEach { addView(it, 0) }
        }
        highlightFocus(view.findViewById(androidx.media3.ui.R.id.exo_controller))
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
                    title,
                    FrameLayout.LayoutParams(
                            FrameLayout.LayoutParams.MATCH_PARENT,
                            FrameLayout.LayoutParams.WRAP_CONTENT,
                            Gravity.TOP,
                        )
                        .apply {
                            val margin = (48 * resources.displayMetrics.density).toInt()
                            setMargins(margin, margin / 2, margin, 0)
                        },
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
                    seekPreview.view,
                    FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.WRAP_CONTENT,
                        FrameLayout.LayoutParams.WRAP_CONTENT,
                    ),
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

    private fun highlightFocus(group: ViewGroup) {
        for (index in 0 until group.childCount) {
            when (val child = group.getChildAt(index)) {
                is ImageButton -> child.setBackgroundResource(R.drawable.playback_control)
                is ViewGroup -> highlightFocus(child)
            }
        }
    }

    private fun bind() {
        if (video?.changed === changed) video?.changed = null
        closeDialogs()
        trackDialog?.release()
        transcriptDialog?.release()
        show(ambient, ambientDialog.available)
        engine?.removeListener(screen)
        engine = PlayerStore.player
        engine?.addListener(screen)
        engine?.let(::keepScreenOn)
        showTitle(engine?.mediaMetadata?.title, view.isControllerFullyVisible)
        video = PlayerStore.video
        video?.changed = changed
        trackDialog =
            video?.let { current -> VideoTrackDialog(this, current) { styleDialog.show(current) } }
        captions = video?.preferences ?: PlaybackPreferences.read(this)
        styleSubtitles()
        chapterDialog = video?.let { VideoChapterDialog(this, it) }
        transcriptDialog = video?.let { VideoTranscriptDialog(this, it) }
        skip.attach(video)
        floating.update(engine)
        view.player = PlayerStore.music?.controls ?: video?.controls ?: engine
        view.setShowSubtitleButton(PlayerStore.offline != null)
        if (PlayerStore.sensitive || ProtectedScope.enabled)
            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        refresh()
    }

    private fun closeDialogs() {
        trackDialog?.close()
        chapterDialog?.close()
        transcriptDialog?.close()
        pictureDialog.close()
        streamDialog.close()
        ambientDialog.close()
        optionsDialog.close()
        styleDialog.close()
    }

    private fun refresh() {
        val current = video
        if (current?.closed == true || engine == null || engine !== PlayerStore.player) {
            trackDialog?.close()
            chapterDialog?.close()
            transcriptDialog?.close()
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
        seekPreview.attach(current)
        askToContinue(current)
        if (current?.bufferLimited == true && bufferNotice !== current) {
            bufferNotice = current
            Toast.makeText(
                    this,
                    "Playback keeps pausing to buffer. Set Keep behind to 0 seconds in Settings → Playback.",
                    Toast.LENGTH_LONG,
                )
                .show()
        }
        val source = current?.source
        val subtitle =
            source?.tracks?.selected(source.selection) != null || current?.loadedSubtitle != null
        show(audio, source != null && source.tracks.audio.size > 1)
        show(videoTrack, source != null && source.tracks.videos.size > 1)
        show(version, source != null && source.versions.size > 1)
        show(sleep, source != null)
        show(sound, PlayerStore.sound?.let { it.boostAvailable || it.nightAvailable } == true)
        show(options, current?.let(optionsDialog::hasPlaybackOptions) == true)
        show(speed, PlayerStore.picture != null)
        show(picture, source != null)
        show(stream, engine != null && PlayerStore.music == null)
        show(quality, source != null && source.tracks.qualities.isNotEmpty())
        show(
            subtitles,
            source != null &&
                (source.tracks.subtitles.isNotEmpty() || trackDialog?.canLoadFiles == true),
        )
        subtitles.setImageResource(
            if (subtitle) Media3Drawables.exo_styled_controls_subtitle_on
            else Media3Drawables.exo_styled_controls_subtitle_off
        )
        show(
            delay,
            subtitle && source?.subtitleBurnIn == false && !source.subtitleEmbedded,
        )
        show(chapters, source != null && source.chapters.size > 1)
        show(transcript, transcriptDialog?.available == true)
        show(frame, frameCapture.available(source))
        listOf(
                audio,
                videoTrack,
                subtitles,
                delay,
                chapters,
                transcript,
                options,
                version,
                sleep,
                quality,
                picture,
            )
            .forEach { it.isEnabled = current?.busy == false }
        view.setShowPreviousButton(current?.queued == true)
        view.setShowNextButton(current?.queued == true)
        val markers =
            source?.chapters.orEmpty().map { (it.start * 1000).toLong() }.filter { it > 0 }
        view.setExtraAdGroupMarkers(markers.toLongArray(), BooleanArray(markers.size))
        preparing.visibility = if (current?.busy == true) View.VISIBLE else View.GONE
        if (current?.busy == true) trackDialog?.close()
        if (current?.busy == true) styleDialog.close()
        if (current?.busy == true) chapterDialog?.close()
        if (current?.busy == true) transcriptDialog?.close()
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

    private fun askToContinue(current: VideoController?) {
        if (current?.asksToContinue != true) {
            watchingDialog?.dismiss()
            watchingDialog = null
            return
        }
        if (watchingDialog != null) return
        val stop = { PlayerStore.stopVideo(current) }
        watchingDialog =
            AlertDialog.Builder(this)
                .setMessage("Still watching?")
                .setPositiveButton("Keep watching") { _, _ -> current.keepWatching() }
                .setNegativeButton("Stop") { _, _ -> stop() }
                .setOnCancelListener { stop() }
                .show()
                .also { it.getButton(AlertDialog.BUTTON_POSITIVE).requestFocus() }
    }

    private fun styleSubtitles() {
        view.subtitleView?.let { SubtitleStyle.apply(it, captions, controlsVisible) }
    }

    private fun showTitle(text: CharSequence?, controls: Boolean) {
        title.text = text
        title.visibility = if (controls && !text.isNullOrEmpty()) View.VISIBLE else View.GONE
    }

    private fun keepScreenOn(player: Player) {
        view.keepScreenOn =
            player.playWhenReady &&
                player.playbackState in listOf(Player.STATE_BUFFERING, Player.STATE_READY)
    }

    @Suppress("OVERRIDE_DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        val uri = data?.data
        if (requestCode == SUBTITLE_FILE_REQUEST && resultCode == RESULT_OK && uri != null)
            trackDialog?.subtitleFileChosen(uri)
    }

    override fun onUserInteraction() {
        super.onUserInteraction()
        video?.attended()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        video?.attended()
        if (::remote.isInitialized && remote.handle(event)) return true
        return super.dispatchKeyEvent(event)
    }

    private companion object {
        const val CHAPTER_MARKER_COLOR = 0xCCFFFFFF.toInt()
    }

    private fun show(button: ImageButton, visible: Boolean) {
        button.visibility = if (visible) View.VISIBLE else View.GONE
    }

    override fun startActivityForResult(intent: Intent, requestCode: Int, options: Bundle?) {
        floating.suspended = true
        floating.update(engine)
        super.startActivityForResult(intent, requestCode, options)
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (::floating.isInitialized) floating.leaving(engine)
    }

    override fun onPictureInPictureModeChanged(active: Boolean, configuration: Configuration) {
        super.onPictureInPictureModeChanged(active, configuration)
        if (!active && !started) {
            endPlayback()
            finish()
            return
        }
        if (active) closeDialogs()
        view.useController = !active
        skip.offering = !active
    }

    override fun onResume() {
        super.onResume()
        if (!::floating.isInitialized) return
        floating.suspended = false
        floating.update(engine)
    }

    override fun onPause() {
        super.onPause()
        if (isFinishing) endPlayback()
    }

    private fun endPlayback() {
        if (engine !== PlayerStore.player || PlayerStore.music != null) return
        stopService(Intent(this, PlaybackService::class.java))
        PlayerStore.stop()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        bind()
    }

    override fun onStop() {
        super.onStop()
        started = false
        if (::skip.isInitialized) skip.stop()
        if (engine === PlayerStore.player) PlayerStore.foreground = false
        if (engine === PlayerStore.player && PlayerStore.sensitive) {
            PlayerStore.stop()
            finish()
        }
    }

    override fun onStart() {
        super.onStart()
        started = true
        if (::view.isInitialized && engine !== PlayerStore.player) bind()
        if (engine === PlayerStore.player) PlayerStore.foreground = true
        if (::skip.isInitialized) skip.start()
    }

    override fun onDestroy() {
        engine?.removeListener(screen)
        if (::view.isInitialized) view.player = null
        if (video?.changed === changed) video?.changed = null
        trackDialog?.release()
        errorDialog?.dismiss()
        watchingDialog?.dismiss()
        if (::seekPreview.isInitialized) seekPreview.attach(null)
        chapterDialog?.close()
        transcriptDialog?.release()
        if (::pictureDialog.isInitialized) pictureDialog.close()
        if (::streamDialog.isInitialized) streamDialog.close()
        if (::ambientDialog.isInitialized) ambientDialog.close()
        if (::optionsDialog.isInitialized) optionsDialog.close()
        if (::styleDialog.isInitialized) styleDialog.close()
        if (::frameCapture.isInitialized) frameCapture.release()
        super.onDestroy()
    }
}
