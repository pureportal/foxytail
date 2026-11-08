package net.foxytail.media

import android.os.Handler
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import java.util.UUID

internal class OfflineController(private val downloads: OfflineDownloads, private val player: ExoPlayer) {
    val id: String = UUID.randomUUID().toString()
    private val main = Handler(Looper.getMainLooper())
    private var current: String? = player.currentMediaItem?.mediaId
    private var duration = 0L
    private val saver =
        object : Runnable {
            override fun run() {
                save()
                main.postDelayed(this, 15_000)
            }
        }
    private val listener =
        object : Player.Listener {
            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                val finished = current
                if (finished != null && reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO && duration > 0)
                    downloads.progress(finished, duration / 1000.0, duration / 1000.0)
                current = mediaItem?.mediaId
                duration = 0
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                if (!isPlaying) save()
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                if (playbackState == Player.STATE_ENDED) {
                    val finished = current ?: return
                    if (duration > 0) downloads.progress(finished, duration / 1000.0, duration / 1000.0)
                }
            }
        }

    init {
        player.addListener(listener)
        main.postDelayed(saver, 15_000)
    }

    private fun save() {
        val item = current ?: return
        if (player.duration > 0) duration = player.duration
        if (duration <= 0 || player.playbackState == Player.STATE_ENDED) return
        downloads.progress(item, player.currentPosition / 1000.0, duration / 1000.0)
    }

    fun close() {
        save()
        main.removeCallbacks(saver)
        player.removeListener(listener)
    }
}
