package net.foxytail.media

import android.content.Context
import androidx.media3.common.C
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import java.util.concurrent.CompletableFuture
import okhttp3.OkHttpClient

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
object PlayerStore {
    var player: ExoPlayer? = null
        private set

    internal var music: MusicController? = null
        private set

    internal var video: VideoController? = null
        private set

    var sensitive = false
        private set

    var foreground = false
    var sessionId: String? = null
        private set

    private var sensitiveExit: (() -> Unit)? = null
    private var stopping = CompletableFuture.completedFuture<Void>(null)

    private fun create(context: Context, http: OkHttpClient): ExoPlayer {
        val renderers =
            DefaultRenderersFactory(context)
                .setEnableDecoderFallback(false)
                .setMediaCodecSelector { mime, secure, tunneling ->
                    val codecs = MediaCodecSelector.DEFAULT.getDecoderInfos(mime, secure, tunneling)
                    if (mime.startsWith("video/")) codecs.filter { it.hardwareAccelerated }
                    else codecs
                }
        return ExoPlayer.Builder(context, renderers)
            .setMediaSourceFactory(DefaultMediaSourceFactory(OkHttpDataSource.Factory(http)))
            .build()
            .apply {
                setAudioAttributes(androidx.media3.common.AudioAttributes.DEFAULT, true)
                setHandleAudioBecomingNoisy(true)
            }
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
        val next = create(context, sessions.http)
        player = next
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
        val next = create(context, sessions.http).apply { setWakeMode(C.WAKE_MODE_LOCAL) }
        player = next
        foreground = false
        music = MusicController(next, api, sessions, queue, first, resume) { sessionId = it }
    }

    fun stop(): CompletableFuture<Void> {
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
        return if (video?.id == id || music?.id == id) stop()
        else CompletableFuture.completedFuture(null)
    }
}
