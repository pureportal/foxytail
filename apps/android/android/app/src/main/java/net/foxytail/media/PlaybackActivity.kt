package net.foxytail.media

import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.view.Gravity
import android.view.KeyEvent
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.media3.common.Player
import androidx.media3.ui.DefaultTimeBar
import androidx.media3.ui.PlayerControlView
import androidx.media3.ui.PlayerView
import androidx.media3.ui.R.drawable as Media3Drawables
import kotlin.math.roundToInt
import net.foxytail.media.PlayerAction.Place
import net.foxytail.media.ambient.AmbientPlayerDialog
import net.foxytail.media.ambient.AppFrames

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
class PlaybackActivity : ComponentActivity() {
    private lateinit var view: PlayerView
    private lateinit var audio: PlayerAction
    private lateinit var videoTrack: PlayerAction
    private lateinit var subtitles: PlayerAction
    private lateinit var delay: PlayerAction
    private lateinit var chapters: PlayerAction
    private lateinit var version: PlayerAction
    private lateinit var sleep: PlayerAction
    private lateinit var quality: PlayerAction
    private lateinit var picture: PlayerAction
    private lateinit var stream: PlayerAction
    private lateinit var ambient: PlayerAction
    private lateinit var sound: PlayerAction
    private lateinit var options: PlayerAction
    private lateinit var speed: PlayerAction
    private lateinit var transcript: PlayerAction
    private lateinit var frame: PlayerAction
    private lateinit var actions: PlayerActions
    private lateinit var header: PlayerHeader
    private lateinit var cover: MusicCover
    private lateinit var systemBars: PlayerSystemBars
    private lateinit var remote: PlaybackRemote
    private lateinit var gestures: PlaybackGestures
    private lateinit var pictureDialog: VideoPictureDialog
    private lateinit var streamDialog: VideoStreamDialog
    private lateinit var ambientDialog: AmbientPlayerDialog
    private lateinit var optionsDialog: VideoOptionsDialog
    private lateinit var styleDialog: SubtitleStyleDialog
    private lateinit var captions: PlaybackPreferences
    private var controlsVisible = false
    private val hideControls =
        object : OnBackPressedCallback(false) {
            override fun handleOnBackPressed() = view.hideController()
        }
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
                showTitle()
                if (events.contains(Player.EVENT_MEDIA_METADATA_CHANGED)) showCover()
                if (events.contains(Player.EVENT_TIMELINE_CHANGED)) reservePosition()
                if (PlayerStore.music?.failed == true) finish()
                floating.update(player)
            }
        }

    internal val videoSurface
        get() = if (::view.isInitialized && PlayerStore.music == null) view.videoSurfaceView as? SurfaceView else null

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
                artworkDisplayMode = PlayerView.ARTWORK_DISPLAY_MODE_OFF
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
        val touch = !packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
        header = PlayerHeader(this, touch) { finish() }
        cover = MusicCover(this)
        view.setControllerVisibilityListener(
            PlayerView.ControllerVisibilityListener { visibility ->
                controlsVisible = visibility == View.VISIBLE
                hideControls.isEnabled = controlsVisible && !PlayerStore.listening
                showTitle()
                systemBars.show(controlsVisible)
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
                { if (audio.available) trackDialog?.audio() },
                { if (subtitles.available) trackDialog?.subtitles() },
            )
        addActions()
        highlightFocus(view.findViewById(androidx.media3.ui.R.id.exo_controller))
        returnFocusToPlay()
        gestures = PlaybackGestures(this, view)
        skip = VideoSkipButton(this, view)
        preparing = ProgressBar(this).apply { visibility = View.GONE }
        arrange(touch)
        onBackPressedDispatcher.addCallback(this, hideControls)
        bind()
    }

    private fun addActions() {
        actions = PlayerActions(this, view)
        audio =
            actions.add(
                R.string.playback_audio,
                Media3Drawables.exo_styled_controls_audiotrack,
                Place.BAR,
            ) {
                trackDialog?.audio()
            }
        subtitles =
            actions.add(
                R.string.playback_subtitles,
                Media3Drawables.exo_styled_controls_subtitle_off,
                Place.BAR,
            ) {
                trackDialog?.subtitles()
            }
        chapters =
            actions.add(
                R.string.playback_chapters,
                R.drawable.playback_chapters,
                Place.WIDE_BAR,
            ) {
                chapterDialog?.open()
            }
        quality =
            actions.add(
                R.string.playback_quality,
                R.drawable.playback_quality,
                Place.WIDE_BAR,
            ) {
                trackDialog?.quality()
            }
        speed =
            actions.add(
                R.string.playback_speed,
                Media3Drawables.exo_styled_controls_speed,
                Place.WIDE_BAR,
            ) {
                PlayerStore.player?.let(optionsDialog::speed)
            }
        version =
            actions.add(R.string.playback_version, R.drawable.playback_versions, Place.MENU) {
                trackDialog?.version()
            }
        videoTrack =
            actions.add(R.string.playback_video, R.drawable.playback_video_track, Place.MENU) {
                trackDialog?.videoTrack()
            }
        delay =
            actions.add(
                R.string.playback_subtitle_delay,
                R.drawable.playback_subtitle_delay,
                Place.MENU,
            ) {
                trackDialog?.delay()
            }
        transcript =
            actions.add(
                R.string.playback_transcript,
                R.drawable.playback_transcript,
                Place.MENU,
            ) {
                transcriptDialog?.open()
            }
        picture =
            actions.add(R.string.playback_picture, R.drawable.playback_picture, Place.MENU) {
                pictureDialog.open()
            }
        sound =
            actions.add(R.string.playback_sound, R.drawable.playback_sound, Place.MENU) {
                optionsDialog.sound()
            }
        ambient =
            actions.add(R.string.ambient_light, R.drawable.playback_ambient, Place.MENU) {
                ambientDialog.open()
            }
        sleep =
            actions.add(R.string.playback_sleep, R.drawable.playback_sleep, Place.MENU) {
                trackDialog?.sleep()
            }
        options =
            actions.add(R.string.playback_options, R.drawable.playback_options, Place.MENU) {
                video?.let(optionsDialog::playback)
            }
        frame =
            actions.add(R.string.playback_save_frame, R.drawable.playback_frame, Place.MENU) {
                video?.let(frameCapture::capture)
            }
        stream =
            actions.add(R.string.playback_stream, R.drawable.playback_info, Place.MENU) {
                PlayerStore.player?.let { streamDialog.open(it, video?.source) }
            }
    }

    private fun arrange(touch: Boolean) {
        val density = resources.displayMetrics.density
        fun pixels(dp: Int) = (dp * density).toInt()
        val headerPlace =
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP,
            )
        val skipPlace =
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM or Gravity.END,
            )
        val feedbackPlace =
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP or Gravity.CENTER_HORIZONTAL,
            )
        val root =
            FrameLayout(this).apply {
                setBackgroundColor(Color.BLACK)
                addView(
                    view,
                    FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT,
                    ),
                )
                addView(cover)
                addView(header.view, headerPlace)
                addView(skip.button, skipPlace)
                addView(
                    seekPreview.view,
                    FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.WRAP_CONTENT,
                        FrameLayout.LayoutParams.WRAP_CONTENT,
                    ),
                )
                addView(gestures.feedback, feedbackPlace)
                addView(
                    preparing,
                    FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.WRAP_CONTENT,
                        FrameLayout.LayoutParams.WRAP_CONTENT,
                        Gravity.CENTER,
                    ),
                )
            }
        systemBars =
            PlayerSystemBars(this, root) { edge ->
                val side = pixels(if (touch) 4 else 48)
                val above = pixels(if (touch) 4 else 24)
                headerPlace.setMargins(edge.left + side, edge.top + above, edge.right + side, 0)
                skipPlace.setMargins(
                    0,
                    0,
                    edge.right + pixels(if (touch) 16 else 48),
                    edge.bottom + pixels(120),
                )
                feedbackPlace.topMargin = edge.top + pixels(72)
                view.findViewById<View>(androidx.media3.ui.R.id.exo_controller)
                    .setPadding(edge.left, edge.top, edge.right, edge.bottom)
                root.requestLayout()
            }
        setContentView(root)
    }

    private fun returnFocusToPlay() {
        val play = view.findViewById<View>(androidx.media3.ui.R.id.exo_play_pause)
        listOf(androidx.media3.ui.R.id.exo_prev, androidx.media3.ui.R.id.exo_next)
            .map { view.findViewById<View>(it) }
            .forEach { button ->
                button.setOnFocusChangeListener { _, focused ->
                    if (!focused) button.post { if (!button.isEnabled) play.requestFocus() }
                }
            }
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
        ambient.available = ambientDialog.available
        engine?.removeListener(screen)
        engine = PlayerStore.player
        engine?.addListener(screen)
        engine?.let(::keepScreenOn)
        view.controllerShowTimeoutMs =
            if (PlayerStore.listening) 0 else PlayerControlView.DEFAULT_SHOW_TIMEOUT_MS
        view.controllerHideOnTouch = !PlayerStore.listening
        showTitle()
        showCover()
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
        if (PlayerStore.listening) view.post { view.showController() }
        view.setShowSubtitleButton(PlayerStore.offline != null)
        AppFrames.attach()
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
        actions.close()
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
        val music = PlayerStore.music != null
        val subtitle =
            source?.tracks?.selected(source.selection) != null || current?.loadedSubtitle != null
        audio.available = source != null && source.tracks.audio.size > 1
        videoTrack.available = source != null && source.tracks.videos.size > 1
        version.available = source != null && source.versions.size > 1
        sleep.available = source != null
        sound.available =
            PlayerStore.sound?.let { it.boostAvailable || it.nightAvailable } == true
        options.available = current?.let(optionsDialog::hasPlaybackOptions) == true
        speed.available = source != null || music
        picture.available = PlayerStore.picture != null
        stream.available = engine != null && !music
        quality.available = source != null && source.tracks.qualities.isNotEmpty()
        subtitles.available =
            source != null &&
                (source.tracks.subtitles.isNotEmpty() || trackDialog?.canLoadFiles == true)
        subtitles.icon =
            if (subtitle) Media3Drawables.exo_styled_controls_subtitle_on
            else Media3Drawables.exo_styled_controls_subtitle_off
        delay.available =
            subtitle && source?.subtitleBurnIn == false && !source.subtitleEmbedded
        chapters.available = source != null && source.chapters.size > 1
        transcript.available = transcriptDialog?.available == true
        frame.available = frameCapture.available(source)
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
            )
            .forEach { it.enabled = current?.busy == false }
        actions.update()
        reservePosition()
        view.findViewById<View>(androidx.media3.ui.R.id.exo_settings).visibility =
            if (PlayerStore.offline != null) View.VISIBLE else View.GONE
        val queued = music || current?.queued == true
        view.setShowPreviousButton(queued)
        view.setShowNextButton(queued)
        view.setShowRewindButton(!music)
        view.setShowFastForwardButton(!music)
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

    private fun reservePosition() {
        val hours = (view.player?.duration ?: 0) >= HOUR_MS
        view.findViewById<TextView>(androidx.media3.ui.R.id.exo_position).apply {
            minWidth = if (hours) paint.measureText("0:00:00").roundToInt() else 0
        }
    }

    private fun showTitle() = header.show(engine?.mediaMetadata, controlsVisible)

    private fun showCover() =
        cover.show(engine?.mediaMetadata?.takeIf { PlayerStore.listening })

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

    @SuppressLint("RestrictedApi")
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        video?.attended()
        if (::remote.isInitialized && remote.handle(event)) return true
        return super.dispatchKeyEvent(event)
    }

    private companion object {
        const val CHAPTER_MARKER_COLOR = 0xCCFFFFFF.toInt()
        const val HOUR_MS = 3_600_000L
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
        if (::gestures.isInitialized) gestures.releaseHold()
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
