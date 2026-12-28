package net.foxytail.media

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.media3.common.C
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.ExoPlaybackException
import androidx.media3.exoplayer.ExoPlayer
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.SettableFuture
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executors
import kotlin.math.abs
import org.json.JSONObject

internal enum class VideoFailure {
    TRACKS,
    QUEUE,
    PLAYBACK,
}

internal class VideoController(
    val player: ExoPlayer,
    private val sessions: VideoSessions,
    first: VideoSource,
    budget: BufferBudget,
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
    private var stalledChecks = 0
    private val reconnects = ArrayDeque<Long>()
    private var seekCompletion: SettableFuture<Void>? = null
    private var queuedSeekMs: Long? = null
    val sleepTimer = SleepTimer { player.pause() }
    var bufferLimited = false
        private set

    private val telemetry =
        VideoTelemetry(player, budget) {
            if (!bufferLimited) {
                bufferLimited = true
                changed?.invoke()
            }
        }
    private val stallWatch =
        object : Runnable {
            override fun run() {
                watchStall()
                if (!closed) main.postDelayed(this, STALL_CHECK_MS)
            }
        }
    private val report =
        object : Runnable {
            override fun run() {
                reportProgress()
                if (!closed) main.postDelayed(this, 10000)
            }
        }
    val controls =
        VideoControls(
            player,
            { !closed && !busy },
            { sessions.queue?.state },
            { advance(it) },
            ::timeline,
            ::seek,
        )
    val queued: Boolean
        get() = sessions.queue != null

    val http
        get() = sessions.http

    private val watching = WatchingCheck()
    var asksToContinue = false
        private set

    fun attended() = watching.attended()

    fun keepWatching() {
        asksToContinue = false
        watching.attended()
        advance(1, true)
    }

    fun previewFrame(seconds: Long) = if (closed || busy) null else sessions.preview(source, seconds)

    init {
        player.addListener(this)
        install(first, lastPosition)
        main.postDelayed(report, 10000)
        main.postDelayed(stallWatch, STALL_CHECK_MS)
    }

    private fun position(): VideoPosition {
        if (player.currentMediaItem == null) return lastPosition
        return VideoPosition(
            source.startPosition + player.currentPosition.coerceAtLeast(0).toDouble() / 1000,
            source.duration,
            player.playWhenReady,
        )
    }

    private fun timeline() =
        if (closed) null
        else VideoTimeline(millis(source.startPosition), millis(source.duration))

    private fun seek(positionMs: Long): ListenableFuture<*> {
        val pending = seekCompletion
        if (pending != null) {
            queuedSeekMs = positionMs
            return pending
        }
        if (closed || busy) return Futures.immediateVoidFuture()
        val target = positionMs.coerceIn(0, millis(source.duration))
        val relative = target - millis(source.startPosition)
        if (relative >= -SEEK_START_TOLERANCE_MS && relative <= availableMs()) {
            player.seekTo(relative.coerceAtLeast(0))
            return Futures.immediateVoidFuture()
        }
        val completion = SettableFuture.create<Void>()
        seekCompletion = completion
        switchTo(
            source.selection,
            null,
            VideoPosition(target.toDouble() / 1000, source.duration, player.playWhenReady),
        )
        return completion
    }

    private fun availableMs(): Long {
        val timeline = player.currentTimeline
        if (timeline.isEmpty) return 0
        val window = timeline.getWindow(player.currentMediaItemIndex, Timeline.Window())
        if (!window.isDynamic) return Long.MAX_VALUE
        return window.durationMs.takeIf { it != C.TIME_UNSET } ?: 0
    }

    @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    private fun settleSeek() {
        val completion = seekCompletion ?: return
        seekCompletion = null
        val queued = queuedSeekMs
        queuedSeekMs = null
        completion.set(null)
        if (queued != null && !closed && !busy) controls.seekTo(queued)
    }

    private fun install(next: VideoSource, resume: VideoPosition) {
        source = next
        lastPosition = resume
        val local = localSubtitle?.takeIf { it.itemId == next.itemId }
        val item =
            if (local == null) next.item
            else
                next.item
                    .buildUpon()
                    .setSubtitleConfigurations(
                        next.item.localConfiguration?.subtitleConfigurations.orEmpty() +
                            local.configuration
                    )
                    .build()
        val audio = next.tracks.audio.find { it.index == next.selection.audio }
        player.trackSelectionParameters =
            player.trackSelectionParameters
                .buildUpon()
                .clearOverrides()
                .setPreferredAudioLanguage(audio?.language)
                .setTrackTypeDisabled(
                    C.TRACK_TYPE_TEXT,
                    !next.subtitleEmbedded &&
                        item.localConfiguration?.subtitleConfigurations.isNullOrEmpty(),
                )
                .build()
        player.setMediaItem(item, millis(resume.position - next.startPosition).coerceAtLeast(0))
        telemetry.restart()
        changedSession(next.sessionId)
        player.prepare()
        player.playWhenReady = resume.playing
        controls.refresh()
    }

    fun select(selection: VideoSelection) {
        if (selection != source.selection) switchTo(selection, null)
    }

    fun chooseAudio(index: Int?) {
        val selection = source.selection.copy(audio = index)
        if (selection != source.selection)
            switchTo(selection, null, choice = index?.let { JSONObject().put("audioTrack", it) })
    }

    private var localSubtitle: LocalSubtitle? = null

    val loadedSubtitle: LocalSubtitle?
        get() = localSubtitle?.takeIf { it.itemId == source.itemId }

    fun selectSubtitle(selection: VideoSelection) {
        if (closed || busy) return
        val hadLocal = loadedSubtitle != null
        localSubtitle = null
        val choice =
            JSONObject()
                .put(
                    "subtitles",
                    JSONObject()
                        .put("track", selection.subtitle ?: JSONObject.NULL)
                        .put("subtitleFileId", selection.sidecar ?: JSONObject.NULL),
                )
        if (selection != source.selection) switchTo(selection, null, choice = choice)
        else if (hadLocal) reload()
    }

    fun loadSubtitle(subtitle: LocalSubtitle) {
        if (closed || busy || subtitle.itemId != source.itemId) return
        localSubtitle = subtitle
        val serverSubtitle = source.selection.subtitle != null || source.selection.sidecar != null
        if (serverSubtitle)
            switchTo(source.selection.copy(subtitle = null, sidecar = null, offsetMillis = 0), null)
        else reload()
        changed?.invoke()
    }

    fun reload() {
        if (!closed && !busy) install(source, position())
    }

    val quality: VideoQuality?
        get() = sessions.quality?.takeIf { it in source.tracks.qualities }

    val preferences: PlaybackPreferences
        get() = sessions.preferences

    fun changePreferences(context: Context, next: PlaybackPreferences) {
        sessions.changePreferences(context, next)
    }

    fun changeQuality(value: VideoQuality?) {
        if (closed || busy || value == quality) return
        sessions.quality = value
        switchTo(source.selection, null)
    }

    private fun convertVideo() {
        if (source.mode != VIDEO_TRANSCODE) switchTo(source.selection, VIDEO_TRANSCODE_REQUEST)
    }

    private fun reconnect(): Boolean {
        val now = SystemClock.elapsedRealtime()
        while (reconnects.isNotEmpty() && now - reconnects.first() > RECONNECT_WINDOW_MS)
            reconnects.removeFirst()
        if (busy || reconnects.size >= RECONNECT_ATTEMPTS) return false
        reconnects.addLast(now)
        val operation = generation
        main.postDelayed(
            { if (!closed && generation == operation) player.prepare() },
            RECONNECT_DELAY_MS,
        )
        return true
    }

    private fun watchStall() {
        val stalled =
            !busy &&
                player.playWhenReady &&
                player.playbackState == Player.STATE_BUFFERING &&
                !player.isLoading &&
                player.bufferedPosition - player.currentPosition > STALL_BUFFER_MS
        stalledChecks = if (stalled) stalledChecks + 1 else 0
        if (stalledChecks >= STALL_CHECKS) {
            stalledChecks = 0
            convertVideo()
        }
    }

    private fun switchTo(
        selection: VideoSelection,
        conversion: String?,
        resume: VideoPosition = position(),
        choice: JSONObject? = null,
    ) {
        if (closed || busy) return
        val file = source.versions.single { it.fileId == selection.fileId }
        file.validate(selection)
        val previous = source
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
                if (choice != null) sessions.rememberChoice(previous, choice)
                val next =
                    sessions.prepare(
                        previous.itemId,
                        selection,
                        resume.position,
                        file.fingerprint,
                        conversion,
                    )
                if (next.protectedContent != previous.protectedContent) {
                    sessions.revoke(next)
                    throw PlaybackApiError("playback_unavailable")
                }
                sessions.revoke(previous)
                main.post {
                    if (closed || generation != operation) return@post
                    install(next, resume)
                    busy = false
                    controls.refresh()
                    settleSeek()
                    changed?.invoke()
                }
            } catch (error: Exception) {
                main.post {
                    if (closed || generation != operation) return@post
                    busy = false
                    failure =
                        if (conversion == null) VideoFailure.TRACKS else VideoFailure.PLAYBACK
                    errorCode =
                        if (error is PlaybackApiError) error.code else "video_selection_failed"
                    android.util.Log.w("FoxytailMedia", "Track change failed: $errorCode", error)
                    if (previous.revoked) player.clearMediaItems()
                    else if (seekCompletion != null) player.playWhenReady = resume.playing
                    controls.refresh()
                    settleSeek()
                    if (
                        conversion != null ||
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
        val stats = telemetry.report()
        val watchedHere = abs(snapshot.position - lastPosition.position) >= WATCHED_SECONDS
        lastPosition = snapshot
        reporting = true
        val renew = ++reportsSinceRenewal >= 18
        if (renew) reportsSinceRenewal = 0
        work.execute {
            try {
                sessions.api.verify()
                sessions.progress(current, snapshot, stats, watchedHere)
                if (renew) sessions.renew(current)
            } catch (error: Exception) {
                if (error !is PlaybackApiError || error.code in PlaybackApiError.transientProgress) {
                    android.util.Log.w("FoxytailMedia", "Playback progress save failed", error)
                    return@execute
                }
                main.post {
                    if (closed) return@post
                    errorCode = error.code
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
        val missing =
            listOfNotNull(captionOverride(tracks), subtitleOverride(tracks), audioOverride(tracks))
                .filter { player.trackSelectionParameters.overrides[it.mediaTrackGroup] != it }
        if (missing.isEmpty()) return
        player.trackSelectionParameters =
            player.trackSelectionParameters
                .buildUpon()
                .apply { missing.forEach { setOverrideForType(it) } }
                .build()
    }

    private fun captionOverride(tracks: Tracks): TrackSelectionOverride? {
        val caption =
            if (loadedSubtitle != null) LocalSubtitle.ID else "foxytail-caption-${source.sessionId}"
        for (group in tracks.groups) {
            if (group.type != C.TRACK_TYPE_TEXT) continue
            val index =
                (0 until group.length).firstOrNull { group.getTrackFormat(it).id == caption }
                    ?: continue
            return TrackSelectionOverride(group.mediaTrackGroup, index)
        }
        return null
    }

    private fun audioOverride(tracks: Tracks): TrackSelectionOverride? =
        if (source.mode != DIRECT) null
        else
            embeddedOverride(
                tracks,
                C.TRACK_TYPE_AUDIO,
                source.tracks.audio,
                source.selection.audio,
            )

    private fun subtitleOverride(tracks: Tracks): TrackSelectionOverride? =
        if (!source.subtitleEmbedded) null
        else
            embeddedOverride(
                tracks,
                C.TRACK_TYPE_TEXT,
                source.tracks.subtitles.filter { it.index != null },
                source.selection.subtitle,
            )

    private fun embeddedOverride(
        tracks: Tracks,
        type: Int,
        listed: List<VideoTrack>,
        index: Int?,
    ): TrackSelectionOverride? {
        val ordinal = listed.indexOfFirst { it.index == index }
        val groups = tracks.groups.filter { it.type == type }
        if (ordinal < 0 || groups.size != listed.size) return null
        return groups[ordinal]
            .takeIf { it.isSupported }
            ?.let { TrackSelectionOverride(it.mediaTrackGroup, 0) }
    }

    override fun onPlaybackStateChanged(state: Int) {
        if (state != Player.STATE_ENDED) {
            asksToContinue = false
            return
        }
        val upcoming = sessions.queue?.state?.let { it.position + 1 < it.total } == true
        if (!queued || !preferences.autoplayNext) reportProgress()
        else if (upcoming && watching.episodeEnded()) {
            asksToContinue = true
            reportProgress()
            changed?.invoke()
        } else advance(1, true)
    }

    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
        if (!playWhenReady) reportProgress()
    }

    @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    override fun onPlayerError(error: PlaybackException) {
        if (closed) return
        val audioFailure =
            error.errorCode / 1000 == AUDIO_TRACK_ERRORS ||
                error is ExoPlaybackException &&
                    error.type == ExoPlaybackException.TYPE_RENDERER &&
                    MimeTypes.isAudio(error.rendererFormat?.sampleMimeType)
        if (audioFailure && !source.audioConverted) {
            switchTo(source.selection, AUDIO_CONVERSION_REQUEST)
            return
        }
        if (error.errorCode / 1000 == DECODING_ERRORS && source.mode != VIDEO_TRANSCODE) {
            convertVideo()
            return
        }
        if (error.errorCode / 1000 == IO_ERRORS && reconnect()) return
        errorCode = error.errorCodeName
        PlayerStore.stopVideo(this)
        changed?.invoke()
    }

    fun snapshot(): JSONObject =
        playbackSnapshot(source.sessionId, controls)
            .put("active", !closed)
            .put("playback_id", id)
            .put("busy", busy)

    fun close(): CompletableFuture<Void> {
        if (closed) return completion
        val current = source
        val snapshot = position()
        val stats = telemetry.report()
        telemetry.release()
        closed = true
        generation++
        sessions.halt()
        main.removeCallbacks(report)
        main.removeCallbacks(stallWatch)
        sleepTimer.clear()
        player.removeListener(this)
        controls.refresh()
        seekCompletion?.set(null)
        seekCompletion = null
        work.execute {
            try {
                sessions.progress(current, snapshot, stats)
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

    private companion object {
        const val WATCHED_SECONDS = 0.5
        const val DIRECT = "direct"
        const val VIDEO_TRANSCODE = "video-transcode"
        const val VIDEO_TRANSCODE_REQUEST = "video"
        const val AUDIO_CONVERSION_REQUEST = "audio"
        const val DECODING_ERRORS = 4
        const val AUDIO_TRACK_ERRORS = 5
        const val IO_ERRORS = 2
        const val RECONNECT_ATTEMPTS = 3
        const val RECONNECT_WINDOW_MS = 120_000L
        const val RECONNECT_DELAY_MS = 2000L
        const val STALL_CHECK_MS = 2000L
        const val STALL_CHECKS = 3
        const val STALL_BUFFER_MS = 5000L
        const val SEEK_START_TOLERANCE_MS = 1000L

        fun millis(seconds: Double) = (seconds * 1000).toLong()
    }
}
