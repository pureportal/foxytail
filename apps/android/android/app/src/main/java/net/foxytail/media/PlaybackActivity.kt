package net.foxytail.media

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.Toast
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.media3.common.Player
import androidx.media3.ui.PlayerView

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
class PlaybackActivity : Activity() {
    private lateinit var view: PlayerView
    private lateinit var tracks: Button
    private lateinit var chapters: Button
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
        view =
            PlayerView(this).apply {
                useController = true
                setShowSubtitleButton(false)
                requestFocus()
            }
        tracks =
            Button(this).apply {
                setText(R.string.playback_tracks)
                setOnClickListener { trackDialog?.open() }
            }
        preparing = ProgressBar(this).apply { visibility = View.GONE }
        chapters =
            Button(this).apply {
                setText(R.string.playback_chapters)
                setOnClickListener { chapterDialog?.open() }
            }
        setContentView(
            FrameLayout(this).apply {
                addView(
                    view,
                    FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT,
                    ),
                )
                addView(
                    tracks,
                    FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.WRAP_CONTENT,
                        FrameLayout.LayoutParams.WRAP_CONTENT,
                        Gravity.TOP or Gravity.END,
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
                addView(
                    chapters,
                    FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.WRAP_CONTENT,
                        FrameLayout.LayoutParams.WRAP_CONTENT,
                        Gravity.TOP or Gravity.START,
                    ),
                )
                ViewCompat.setOnApplyWindowInsetsListener(this) { _, insets ->
                    val bars =
                        insets.getInsets(
                            WindowInsetsCompat.Type.systemBars() or
                                WindowInsetsCompat.Type.displayCutout()
                        )
                    (tracks.layoutParams as FrameLayout.LayoutParams).setMargins(0, bars.top, bars.right, 0)
                    (chapters.layoutParams as FrameLayout.LayoutParams).setMargins(bars.left, bars.top, 0, 0)
                    tracks.requestLayout()
                    chapters.requestLayout()
                    insets
                }
            }
        )
        bind()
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
                        if (current.errorCode == "video_queue_blocked")
                            "Next episode is unavailable."
                        else "Playback stopped. Reconnect and try again.",
                        Toast.LENGTH_LONG,
                    )
                    .show()
            finish()
            return
        }
        tracks.visibility =
            if (
                current != null &&
                    (current.source.tracks.audio.size > 1 ||
                        current.source.tracks.subtitles.isNotEmpty())
            )
                View.VISIBLE
            else View.GONE
        tracks.isEnabled = current != null && !current.busy
        chapters.visibility =
            if (current != null && current.source.chapters.isNotEmpty()) View.VISIBLE else View.GONE
        chapters.isEnabled = current != null && !current.busy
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

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        bind()
    }

    override fun onStop() {
        super.onStop()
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
