package net.foxytail.media

import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import org.json.JSONObject

internal class MusicNowPlaying(val itemId: String, val queue: MusicQueueState)

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class MusicController(
    val player: ExoPlayer,
    private val api: PlaybackApi,
    private val sessions: MusicSessions,
    initialQueue: MusicQueueState,
    first: MusicTrack,
    resume: Boolean,
    private val changedSession: (String) -> Unit,
) : Player.Listener {
    val id = UUID.randomUUID().toString()
    val apiOrigin = api.origin
    private val main = Handler(Looper.getMainLooper())
    private val work = Executors.newSingleThreadScheduledExecutor()
    private val requests = PlaybackRequestScope()
    private val preparation = MusicPreparation(sessions)
    private val completion = CompletableFuture<Void>()
    private val tracks = LinkedHashMap<String, MusicTrack>()
    @Volatile private var queue = initialQueue
    @Volatile private var closed = false
    @Volatile
    var failed = false
        private set

    @Volatile private var errorCode: String? = null
    private var windowGeneration = 0L
    private var navigating = false
    private var navigationPlaying = false
    val controls = MusicControls(player, { queue }, ::jump) { navigationPlaying = it }
    private val sleepTimer = SleepTimer {
        player.pause()
        report()
    }
    private val renewal =
        object : Runnable {
            override fun run() {
                if (closed || failed) return
                renewTickets()
                main.postDelayed(this, TimeUnit.MINUTES.toMillis(3))
            }
        }

    init {
        tracks[first.sessionId] = first
        player.addListener(this)
        player.setMediaItem(first.item, if (resume) (first.resumePosition * 1000).toLong() else 0L)
        repeatMode()
        player.prepare()
        player.playWhenReady = true
        changedSession(first.sessionId)
        fill()
        work.scheduleWithFixedDelay({ main.post { report() } }, 10, 10, TimeUnit.SECONDS)
        main.postDelayed(renewal, TimeUnit.MINUTES.toMillis(3))
    }

    fun snapshot(): JSONObject = playerSnapshot().put("queue", queue.json())

    fun playerSnapshot(): JSONObject {
        val remaining = sleepTimer.remainingMillis()
        return JSONObject()
            .put("active", !closed && !failed && player.mediaItemCount > 0)
            .put("playback_id", id)
            .put("error_code", errorCode ?: JSONObject.NULL)
            .put("sleep_minutes", sleepTimer.minutes)
            .put("sleep_remaining_ms", remaining)
            .apply {
                val current = player.currentMediaItem?.mediaId?.let(tracks::get)
                if (current != null) {
                    put("playback", playbackSnapshot(current.sessionId, player))
                    put("item_id", current.itemId)
                    put("file_id", current.fileId)
                    put("source_fingerprint", current.sourceFingerprint)
                }
            }
    }

    fun nowPlaying(): MusicNowPlaying? {
        val current = player.currentMediaItem?.mediaId?.let(tracks::get) ?: return null
        return if (closed || failed) null else MusicNowPlaying(current.itemId, queue)
    }

    fun control(command: String): Boolean {
        when (command) {
            "toggle" -> if (controls.playWhenReady) controls.pause() else controls.play()
            "next" -> controls.seekToNext()
            "previous" -> controls.seekToPrevious()
            else -> return false
        }
        return true
    }

    fun setSleepTimer(minutes: Int) {
        check(!closed && !failed && player.mediaItemCount > 0)
        sleepTimer.setMinutes(minutes)
    }

    override fun onIsPlayingChanged(isPlaying: Boolean) {
        if (isPlaying) sleepTimer.check()
    }

    private fun submit(action: () -> Unit) {
        if (closed || failed) return
        work.execute {
            if (!closed && !failed)
                try {
                    action()
                } catch (error: Exception) {
                    fail(error)
                }
        }
    }

    private fun fail(error: Exception) {
        if (closed || failed) return
        failed = true
        errorCode =
            musicError(error).let {
                if (it == PlaybackApiError.QUEUE_CHANGED) "music_taken_over" else it
            }
        main.post {
            if (!closed) {
                sleepTimer.clear()
                player.pause()
                close()
                player.clearMediaItems()
            }
        }
    }

    private fun repeatMode() {
        player.repeatMode =
            if (queue.repeat == "one" || queue.repeat == "all" && queue.items.size == 1)
                Player.REPEAT_MODE_ONE
            else Player.REPEAT_MODE_OFF
    }

    private fun report() {
        if (closed || player.mediaItemCount == 0) return
        val track = tracks[player.currentMediaItem?.mediaId] ?: return
        val duration =
            player.duration.takeIf { it != C.TIME_UNSET && it > 0 }?.toDouble()?.div(1000) ?: return
        track.duration = duration
        save(track, player.currentPosition.toDouble() / 1000, duration)
    }

    private fun save(track: MusicTrack, position: Double, duration: Double) =
        submit {
            try {
                api.verify(requests)
                sessions.progress(track, position, duration, requests)
            } catch (error: PlaybackApiError) {
                if (error.code !in PlaybackApiError.transientProgress) throw error
                android.util.Log.w("FoxytailMedia", "Music progress save failed: ${error.code}")
            } catch (error: java.io.IOException) {
                android.util.Log.w("FoxytailMedia", "Music progress save failed", error)
            }
        }

    private fun fill() {
        if (
            closed ||
                failed ||
                navigating ||
                preparation.pending ||
                errorCode != null ||
                player.mediaItemCount == 0 ||
                player.mediaItemCount - player.currentMediaItemIndex >= 3
        )
            return
        val last =
            player.getMediaItemAt(player.mediaItemCount - 1).mediaId.let(tracks::get) ?: return
        val expected = queue
        val generation = windowGeneration
        val next = expected.next(last.position) ?: return
        if (expected.items.size == 1 && expected.repeat == "all") return
        preparation.prepare(expected, next) { result ->
            if (closed || failed) return@prepare
            val track = result.getOrElse {
                if (generation == windowGeneration) errorCode = musicError(it)
                return@prepare
            }
            if (
                generation != windowGeneration ||
                    queue.items != expected.items ||
                    !tracks.containsKey(last.sessionId)
            ) {
                preparation.retire(track.sessionId)
                fill()
                return@prepare
            }
            tracks[track.sessionId] = track
            val waiting = player.playbackState == Player.STATE_ENDED
            player.addMediaItem(track.item)
            if (waiting && player.hasNextMediaItem()) player.seekToNextMediaItem()
            fill()
        }
    }

    private fun musicError(error: Throwable): String =
        if (error is PlaybackApiError) error.code else "music_playback_failed"

    fun renewTickets() {
        submit {
            val failures = sessions.renew(requests)
            main.post { if (!closed && !failed) discardExpired(failures) }
        }
    }

    private fun discardExpired(failures: List<MusicRenewalFailure>) {
        if (failures.isEmpty()) return
        val current = player.currentMediaItem?.mediaId
        failures
            .firstOrNull { it.sessionId == current }
            ?.let {
                fail(it.error)
                return
            }
        val expired = failures.map { it.sessionId }.toSet()
        val future =
            (player.currentMediaItemIndex + 1 until player.mediaItemCount).firstOrNull {
                player.getMediaItemAt(it).mediaId in expired
            }
        val remove =
            (0 until player.mediaItemCount).filter {
                player.getMediaItemAt(it).mediaId in expired || future != null && it >= future
            }
        if (future != null) {
            errorCode =
                musicError(
                    failures.first { it.sessionId == player.getMediaItemAt(future).mediaId }.error
                )
            if (!navigating) preparation.cancel()
        }
        for (index in remove.asReversed()) {
            val id = player.getMediaItemAt(index).mediaId
            player.removeMediaItem(index)
            tracks.remove(id)
            submit { preparation.retire(id) }
        }
    }

    override fun onPlaybackStateChanged(state: Int) {
        if (state == Player.STATE_READY || state == Player.STATE_ENDED) report()
        if (state == Player.STATE_ENDED) fill()
    }

    override fun onPlayerError(error: PlaybackException) {
        fail(PlaybackApiError("music_playback_failed"))
    }

    override fun onPositionDiscontinuity(
        oldPosition: Player.PositionInfo,
        newPosition: Player.PositionInfo,
        reason: Int,
    ) {
        if (
            closed ||
                reason !in
                    listOf(
                        Player.DISCONTINUITY_REASON_AUTO_TRANSITION,
                        Player.DISCONTINUITY_REASON_SEEK,
                    )
        )
            return
        val previous = oldPosition.mediaItem?.mediaId?.let(tracks::get) ?: return
        save(previous, oldPosition.positionMs.toDouble() / 1000, previous.duration)
    }

    override fun onMediaItemTransition(item: MediaItem?, reason: Int) {
        if (closed) return
        val track = item?.mediaId?.let(tracks::get) ?: return
        changedSession(track.sessionId)
        submit {
            api.verify(requests)
            track.revision =
                api.request("/api/v1/items/${track.itemId}", scope = requests).getLong("revision")
            if (track.position == queue.position) return@submit
            val result =
                api.request(
                    "/api/v1/music-queues/navigate",
                    "POST",
                    JSONObject()
                        .put("revision", queue.revision)
                        .put(
                            "action",
                            JSONObject().put("type", "select").put("position", track.position),
                        ),
                    requests,
                )
            queue = MusicQueueState.parse(result.getJSONObject("queue"))
            main.post { if (!closed) controls.refresh() }
        }
        main.post {
            if (closed || failed) return@post
            while (player.currentMediaItemIndex > 1) {
                val old = player.getMediaItemAt(0).mediaId
                player.removeMediaItem(0)
                tracks.remove(old)
                submit { preparation.retire(old) }
            }
            fill()
        }
    }

    private fun jump(direction: Int) {
        if (closed || failed) return
        report()
        if (!navigating) navigationPlaying = player.playWhenReady
        val pauseGeneration = sleepTimer.pauseGeneration
        navigating = true
        errorCode = null
        player.pause()
        val generation = ++windowGeneration
        preparation.cancel()
        submit {
            api.verify(requests)
            val result =
                api.request(
                    "/api/v1/music-queues/navigate",
                    "POST",
                    JSONObject()
                        .put("revision", queue.revision)
                        .put(
                            "action",
                            JSONObject()
                                .put("type", "advance")
                                .put("direction", direction)
                                .put("ended", false),
                        ),
                    requests,
                )
            val next = MusicQueueState.parse(result.getJSONObject("queue"))
            queue = next
            main.post {
                if (closed || failed || generation != windowGeneration) return@post
                controls.refresh()
                if (next.items.isEmpty()) {
                    navigating = false
                    fail(PlaybackApiError(PlaybackApiError.QUEUE_CHANGED))
                    return@post
                }
                val adjacent = player.currentMediaItemIndex + direction
                val prepared =
                    (0 until player.mediaItemCount)
                        .sortedBy { kotlin.math.abs(it - adjacent) }
                        .firstOrNull { index ->
                            val candidate = tracks[player.getMediaItemAt(index).mediaId]
                            candidate?.position == next.position &&
                                candidate.itemId == next.items[next.position]
                        }
                if (prepared != null) {
                    navigating = false
                    errorCode = null
                    repeatMode()
                    player.seekTo(prepared, 0)
                    sleepTimer.check()
                    player.playWhenReady =
                        navigationPlaying && sleepTimer.pauseGeneration == pauseGeneration
                    fill()
                    return@post
                }
                preparation.prepare(next, next.position) { preparedTrack ->
                    if (closed || failed || generation != windowGeneration) return@prepare
                    navigating = false
                    val first = preparedTrack.getOrElse {
                        errorCode = musicError(it)
                        return@prepare
                    }
                    val old = tracks.keys.toList()
                    errorCode = null
                    tracks.clear()
                    tracks[first.sessionId] = first
                    player.setMediaItem(first.item)
                    old.forEach { submit { preparation.retire(it) } }
                    repeatMode()
                    player.prepare()
                    sleepTimer.check()
                    player.playWhenReady =
                        navigationPlaying && sleepTimer.pauseGeneration == pauseGeneration
                    fill()
                }
            }
        }
    }

    fun sync(done: (String?) -> Unit) {
        if (closed) {
            done("music_stopped")
            return
        }
        val generation = windowGeneration
        work.execute {
            try {
                api.verify(requests)
                val next =
                    MusicQueueState.parse(api.request("/api/v1/music-queues/current", scope = requests))
                val applied = CompletableFuture<Void>()
                main.post {
                    try {
                        if (closed || generation != windowGeneration) {
                            done(if (closed) "music_stopped" else "queue_changed")
                            return@post
                        }
                        val current = player.currentMediaItem?.mediaId?.let(tracks::get)
                        if (
                            current == null || next.items.getOrNull(next.position) != current.itemId
                        ) {
                            done("queue_changed")
                            return@post
                        }
                        windowGeneration++
                        preparation.cancel()
                        navigating = false
                        errorCode = null
                        queue = next
                        current.position = next.position
                        val remove = tracks.keys.filter { it != current.sessionId }
                        if (player.currentMediaItemIndex > 0)
                            player.removeMediaItems(0, player.currentMediaItemIndex)
                        if (player.mediaItemCount > 1)
                            player.removeMediaItems(1, player.mediaItemCount)
                        remove.forEach {
                            tracks.remove(it)
                            submit { preparation.retire(it) }
                        }
                        repeatMode()
                        controls.refresh()
                        fill()
                        done(null)
                    } finally {
                        applied.complete(null)
                    }
                }
                applied.join()
            } catch (error: Exception) {
                main.post {
                    if (!closed && generation == windowGeneration) fail(error)
                    done(if (error is PlaybackApiError) error.code else "music_request_failed")
                }
            }
        }
    }

    fun close(): CompletableFuture<Void> {
        if (closed) return completion
        val track = player.currentMediaItem?.mediaId?.let(tracks::get)
        val position = player.currentPosition.toDouble() / 1000
        val duration =
            player.duration.takeIf { it != C.TIME_UNSET && it > 0 }?.toDouble()?.div(1000)
                ?: track?.duration?.takeIf { it.isFinite() && it > 0 }
        closed = true
        windowGeneration++
        sleepTimer.clear()
        player.removeListener(this)
        main.removeCallbacks(renewal)
        requests.cancel()
        sessions.halt()
        val prepared = preparation.close()
        val cleanup = PlaybackRequestScope()
        val deadline = Runnable {
            cleanup.cancel()
            completion.completeExceptionally(PlaybackApiError("music_cleanup_timeout"))
        }
        main.postDelayed(deadline, 10000)
        work.execute {
            var failure: Throwable? = null
            try {
                prepared.join()
                if (track != null && duration != null)
                    sessions.finishProgress(track, position, duration, cleanup)
            } catch (error: Exception) {
                failure = error
            }
            try {
                if (!sessions.close(cleanup)) throw PlaybackApiError("music_cleanup_failed")
            } catch (error: Exception) {
                if (failure == null) failure = error else failure.addSuppressed(error)
            }
            if (failure == null) completion.complete(null)
            else {
                android.util.Log.w("FoxytailMedia", "Music cleanup failed", failure)
                completion.completeExceptionally(failure)
            }
            main.removeCallbacks(deadline)
        }
        work.shutdown()
        tracks.clear()
        return completion
    }
}
