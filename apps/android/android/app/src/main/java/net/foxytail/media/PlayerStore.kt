package net.foxytail.media

import android.app.ActivityManager
import android.content.Context
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.ui.AspectRatioFrameLayout
import java.util.concurrent.CompletableFuture
import okhttp3.OkHttpClient

internal const val SEEK_STEP_MS = 10_000L

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
object PlayerStore {
    var player: ExoPlayer? = null
        private set

    internal var music: MusicController? = null
        private set

    internal var video: VideoController? = null
        private set

    internal var offline: OfflineController? = null
        private set

    internal var sound: PlayerSound? = null
        private set

    internal var picture: PlayerPicture? = null
        private set

    var sensitive = false
        private set

    var foreground = false
    internal var resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
    private var videoSpeed = 1f
    var sessionId: String? = null
        private set

    private var sensitiveExit: (() -> Unit)? = null
    private var stopping = CompletableFuture.completedFuture<Void>(null)

    private fun create(
        context: Context,
        http: OkHttpClient,
        audio: AudioAttributes,
        buffer: PlaybackPreferences? = null,
    ): ExoPlayer =
        create(
            context,
            DefaultMediaSourceFactory(DefaultDataSource.Factory(context, OkHttpDataSource.Factory(http))),
            audio,
            buffer,
        )

    private fun create(
        context: Context,
        sources: MediaSource.Factory,
        audio: AudioAttributes,
        buffer: PlaybackPreferences? = null,
    ): ExoPlayer {
        val renderers =
            DefaultRenderersFactory(context)
                .setEnableDecoderFallback(false)
                .setMediaCodecSelector { mime, secure, tunneling ->
                    val codecs = MediaCodecSelector.DEFAULT.getDecoderInfos(mime, secure, tunneling)
                    if (mime.startsWith("video/")) codecs.filter { it.hardwareAccelerated }
                    else codecs
                }
        return ExoPlayer.Builder(context, renderers)
            .setMediaSourceFactory(sources)
            .setLoadControl(loadControl(context, buffer))
            .setSeekBackIncrementMs(SEEK_STEP_MS)
            .setSeekForwardIncrementMs(SEEK_STEP_MS)
            .build()
            .apply {
                setAudioAttributes(audio, true)
                setHandleAudioBecomingNoisy(true)
            }
    }

    private fun loadControl(context: Context, buffer: PlaybackPreferences?): DefaultLoadControl {
        val heapBytes =
            context.getSystemService(ActivityManager::class.java).memoryClass * 1024 * 1024
        val defaultBytes =
            DefaultLoadControl.DEFAULT_VIDEO_BUFFER_SIZE +
                DefaultLoadControl.DEFAULT_AUDIO_BUFFER_SIZE +
                DefaultLoadControl.DEFAULT_TEXT_BUFFER_SIZE
        val builder =
            DefaultLoadControl.Builder().setTargetBufferBytes(minOf(defaultBytes, heapBytes / 3))
        if (buffer != null) {
            val aheadMs = buffer.bufferAhead * 1000
            builder
                .setBufferDurationsMs(
                    aheadMs,
                    aheadMs,
                    DefaultLoadControl.DEFAULT_BUFFER_FOR_PLAYBACK_MS,
                    DefaultLoadControl.DEFAULT_BUFFER_FOR_PLAYBACK_AFTER_REBUFFER_MS,
                )
                .setBackBuffer(buffer.bufferBehind * 1000, false)
        }
        return builder.build()
    }

    internal fun changeSpeed(speed: Float) {
        videoSpeed = speed
        player?.setPlaybackSpeed(speed)
    }

    internal fun loadVideo(
        context: Context,
        sessions: VideoSessions,
        first: VideoSource,
        onSensitiveExit: () -> Unit,
    ) {
        require(!first.protectedContent || ProtectedScope.unlocked)
        stop()
        sensitive = first.protectedContent
        sensitiveExit = if (sensitive) onSensitiveExit else null
        foreground = true
        val next =
            create(context, sessions.http, movieAudio, sessions.preferences).apply {
                setPlaybackSpeed(videoSpeed)
            }
        player = next
        sound = PlayerSound(context, next)
        picture = PlayerPicture(context, next)
        video = VideoController(next, sessions, first) { sessionId = it }
    }

    internal fun loadMusic(
        context: Context,
        api: PlaybackApi,
        sessions: MusicSessions,
        queue: MusicQueueState,
        first: MusicTrack,
        resume: Boolean,
    ) {
        stop()
        val next = create(context, sessions.http, musicAudio).apply { setWakeMode(C.WAKE_MODE_LOCAL) }
        player = next
        foreground = false
        music = MusicController(next, api, sessions, queue, first, resume) { sessionId = it }
    }

    internal fun loadOffline(context: Context, items: List<OfflinePlayable>, start: Int) {
        stop()
        val downloads = OfflineDownloads.get(context)
        val next =
            create(
                context,
                DefaultMediaSourceFactory(DefaultDataSource.Factory(context, downloads.source)),
                if (items[start].music) musicAudio else movieAudio,
            ).apply {
                if (items[start].music) setWakeMode(C.WAKE_MODE_LOCAL)
                else {
                    picture = PlayerPicture(context, this)
                    setPlaybackSpeed(videoSpeed)
                }
                setMediaItems(items.map { it.mediaItem }, start, items[start].startMs)
                prepare()
                playWhenReady = true
            }
        player = next
        foreground = !items[start].music
        if (!items[start].music) sound = PlayerSound(context, next)
        offline = OfflineController(downloads, next)
        sessionId = offline?.id
    }

    fun stop(): CompletableFuture<Void> {
        offline?.close()
        offline = null
        val onExit = sensitiveExit
        sensitiveExit = null
        val musicCompletion = music?.close()
        music = null
        val previousVideo = video
        video = null
        val pending = stopping.takeUnless { it.isDone }
        val completion =
            CompletableFuture.allOf(
                *listOfNotNull(pending, previousVideo?.close(), musicCompletion).toTypedArray()
            )
        stopping = completion
        sound?.release()
        sound = null
        picture = null
        player?.stop()
        player?.clearMediaItems()
        player?.release()
        player = null
        sensitive = false
        foreground = false
        sessionId = null
        onExit?.invoke()
        return completion
    }

    internal fun stopVideo(controller: VideoController) {
        if (video === controller) stop()
    }

    internal fun stopPlayback(id: String): CompletableFuture<Void> {
        return if (video?.id == id || music?.id == id || offline?.id == id) stop()
        else CompletableFuture.completedFuture(null)
    }
}
