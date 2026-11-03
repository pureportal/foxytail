package net.foxytail.media

import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.ExoPlayer
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executors
import org.json.JSONObject

internal enum class VideoFailure {
    TRACKS,
    QUEUE,
}

internal class VideoController(
    val player: ExoPlayer,
    private val sessions: VideoSessions,
    first: VideoSource,
    private val changedSession: (String) -> Unit,
) : Player.Listener {
    val id = UUID.randomUUID().toString()
    val origin = sessions.api.origin
    var source = first
        private set

    var busy = false
        private set

    @Volatile
    var closed = false
        private set

    var changed: (() -> Unit)? = null
    var errorCode: String? = null
        private set

    var failure: VideoFailure? = null
        private set

    private val main = Handler(Looper.getMainLooper())
    private val work = Executors.newSingleThreadExecutor()
    private var generation = 0L
    private var reporting = false
    private var lastPosition = VideoPosition(first.resumePosition, first.duration, true)
    private var reportsSinceRenewal = 0
    private val completion = CompletableFuture<Void>()
    private val report =
        object : Runnable {
            override fun run() {
                reportProgress()
                if (!closed) main.postDelayed(this, 10000)
            }
        }
    val controls =
        VideoControls(player, { !closed && !busy }, { sessions.queue?.state }, { advance(it) })
    val queued: Boolean
        get() = sessions.queue != null

    init {
        player.addListener(this)
        install(first, lastPosition)
        main.postDelayed(report, 10000)
    }

    private fun position(): VideoPosition {
        if (player.currentMediaItem == null) return lastPosition
        val duration =
            player.duration.takeIf { it != C.TIME_UNSET && it > 0 }?.toDouble()?.div(1000)
                ?: source.duration
        return VideoPosition(
            player.currentPosition.coerceAtLeast(0).toDouble() / 1000,
            duration,
            player.playWhenReady,
        )
    }

    private fun install(next: VideoSource, resume: VideoPosition) {
        source = next
        lastPosition = resume
        val audio = next.tracks.audio.find { it.index == next.selection.audio }
        player.trackSelectionParameters =
            player.trackSelectionParameters
                .buildUpon()
                .clearOverrides()
                .setPreferredAudioLanguage(audio?.language)
                .setTrackTypeDisabled(
                    C.TRACK_TYPE_TEXT,
                    next.item.localConfiguration?.subtitleConfigurations.isNullOrEmpty(),
                )
                .build()
        player.setMediaItem(next.item, (resume.position * 1000).toLong())
        changedSession(next.sessionId)
        player.prepare()
        player.playWhenReady = resume.playing
        controls.refresh()
    }

    fun select(selection: VideoSelection) {
        if (closed || busy || selection == source.selection) return
        source.tracks.validate(selection)
        val previous = source
        val resume = position()
        lastPosition = resume
        busy = true
        errorCode = null
        failure = null
        val operation = ++generation
        player.pause()
        controls.refresh()
        changed?.invoke()
        work.execute {
            try {
                sessions.api.verify()
                sessions.progress(previous, resume)
                sessions.revoke(previous)
                val next =
                    sessions.prepare(
                        previous.itemId,
                        selection,
                        resume.position,
                        previous.tracks.fingerprint,
                    )
                if (next.protectedContent != previous.protectedContent) {
                    sessions.revoke(next)
                    throw PlaybackApiError("playback_unavailable")
                }
                main.post {
                    if (closed || generation != operation) {
                        return@post
                    }
                    install(next, resume)
                    busy = false
                    controls.refresh()
                    changed?.invoke()
                }
            } catch (error: Exception) {
                main.post {
                    if (closed || generation != operation) return@post
                    busy = false
                    failure = VideoFailure.TRACKS
                    errorCode =
                        if (error is PlaybackApiError) error.code else "video_selection_failed"
                    if (previous.revoked) player.clearMediaItems()
                    controls.refresh()
                    if (
                        errorCode in
                            listOf(
                                "playback_unavailable",
                                "playback_session_changed",
                                "video_queue_changed",
                                "video_queue_order_changed",
                            )
                    )
                        PlayerStore.stopVideo(this)
                    changed?.invoke()
                }
            }
        }
    }

    private fun reportProgress() {
        if (closed || busy || reporting || source.revoked) return
        val current = source
        val snapshot = position()
        lastPosition = snapshot
        reporting = true
        val renew = ++reportsSinceRenewal >= 18
        if (renew) reportsSinceRenewal = 0
        work.execute {
            try {
                sessions.api.verify()
                sessions.progress(current, snapshot)
                if (renew) sessions.renew(current)
            } catch (error: Exception) {
                main.post {
                    if (closed) return@post
                    errorCode =
                        if (error is PlaybackApiError) error.code else "video_progress_failed"
                    PlayerStore.stopVideo(this)
                    changed?.invoke()
                }
            } finally {
                main.post { reporting = false }
            }
        }
    }

    fun advance(direction: Int, completed: Boolean = false) {
        require(direction in listOf(-1, 1))
        if (closed || busy || !queued || source.revoked) return
        val previous = source
        val resume = position()
        lastPosition = resume
        busy = true
        errorCode = null
        failure = null
        val operation = ++generation
        player.pause()
        controls.refresh()
        changed?.invoke()
        work.execute {
            try {
                val next = sessions.advance(previous, resume, direction, completed)
                if (next != null && next.protectedContent != previous.protectedContent) {
                    sessions.revoke(next)
                    throw PlaybackApiError("playback_unavailable")
                }
                main.post {
                    if (closed || generation != operation) return@post
                    if (next == null) {
                        if (sessions.queue?.state?.status == VideoQueueStatus.BLOCKED)
                            errorCode = "video_queue_blocked"
                        PlayerStore.stopVideo(this)
                        changed?.invoke()
                        return@post
                    }
                    install(next, VideoPosition(next.resumePosition, next.duration, true))
                    busy = false
                    controls.refresh()
                    changed?.invoke()
                }
            } catch (error: Exception) {
                main.post {
                    if (closed || generation != operation) return@post
                    busy = false
                    failure = VideoFailure.QUEUE
                    errorCode = if (error is PlaybackApiError) error.code else "video_queue_failed"
                    if (
                        previous.revoked ||
                            errorCode in
                                listOf(
                                    "unavailable",
                                    "playback_unavailable",
                                    "playback_session_changed",
                                    "video_queue_changed",
                                    "video_queue_order_changed",
                                )
                    )
                        PlayerStore.stopVideo(this)
                    controls.refresh()
                    changed?.invoke()
                }
            }
        }
    }

    override fun onTracksChanged(tracks: Tracks) {
        if (closed) return
        val caption = "foxytail-caption-${source.sessionId}"
        val group =
            tracks.groups.firstOrNull { group ->
                group.type == C.TRACK_TYPE_TEXT &&
                    (0 until group.length).any { group.getTrackFormat(it).id == caption }
            } ?: return
        val index = (0 until group.length).first { group.getTrackFormat(it).id == caption }
        val override = TrackSelectionOverride(group.mediaTrackGroup, index)
        if (player.trackSelectionParameters.overrides[group.mediaTrackGroup] != override)
            player.trackSelectionParameters =
                player.trackSelectionParameters.buildUpon().setOverrideForType(override).build()
    }

    override fun onPlaybackStateChanged(state: Int) {
        if (state == Player.STATE_ENDED) {
            if (queued) advance(1, true) else reportProgress()
        }
    }

    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
        if (!playWhenReady) reportProgress()
    }

    override fun onPlayerError(error: PlaybackException) {
        if (closed) return
        errorCode = error.errorCodeName
        PlayerStore.stopVideo(this)
        changed?.invoke()
    }

    fun snapshot(): JSONObject =
        playbackSnapshot(source.sessionId, player)
            .put("active", !closed)
            .put("playback_id", id)
            .put("busy", busy)

    fun close(): CompletableFuture<Void> {
        if (closed) return completion
        val current = source
        val snapshot = position()
        closed = true
        generation++
        sessions.halt()
        main.removeCallbacks(report)
        player.removeListener(this)
        controls.refresh()
        work.execute {
            try {
                sessions.progress(current, snapshot)
                sessions.close()
                completion.complete(null)
            } catch (error: Exception) {
                android.util.Log.w("FoxytailMedia", "Playback progress save failed")
                sessions.close()
                completion.completeExceptionally(error)
            }
        }
        work.shutdown()
        changed?.invoke()
        return completion
    }
}
