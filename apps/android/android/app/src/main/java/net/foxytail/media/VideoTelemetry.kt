package net.foxytail.media

import android.os.Process
import android.os.SystemClock
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import org.json.JSONObject

@androidx.annotation.OptIn(UnstableApi::class)
internal class VideoTelemetry(
    private val player: ExoPlayer,
    private val budget: BufferBudget,
    private val bufferLimited: () -> Unit,
) : AnalyticsListener {
    private var startedAt = SystemClock.elapsedRealtime()
    private var startupMs: Long? = null
    private var startupReported = false
    private var stalls = 0
    private var stallMs = 0L
    private var bufferLimitedStalls = 0
    private var stallStartedAt: Long? = null
    private var readyOnce = false
    private var dropped = 0L
    private var renderedBefore = 0L
    private var bandwidth: Long? = null
    private var decoder: String? = null
    private var size: VideoSize = VideoSize.UNKNOWN
    private var cpuAt = Process.getElapsedCpuTime()
    private var wallAt = SystemClock.elapsedRealtime()

    init {
        player.addAnalyticsListener(this)
    }

    fun restart() {
        startedAt = SystemClock.elapsedRealtime()
        startupMs = null
        startupReported = false
        readyOnce = false
        stallStartedAt = null
        renderedBefore = 0
    }

    fun release() {
        player.removeAnalyticsListener(this)
    }

    override fun onRenderedFirstFrame(
        eventTime: AnalyticsListener.EventTime,
        output: Any,
        renderTimeMs: Long,
    ) {
        if (startupMs == null) startupMs = SystemClock.elapsedRealtime() - startedAt
    }

    override fun onPlaybackStateChanged(eventTime: AnalyticsListener.EventTime, state: Int) {
        val now = SystemClock.elapsedRealtime()
        when (state) {
            Player.STATE_READY -> {
                readyOnce = true
                stallStartedAt?.let { stallMs += now - it }
                stallStartedAt = null
            }
            Player.STATE_BUFFERING ->
                if (readyOnce && player.playWhenReady && stallStartedAt == null) {
                    stalls++
                    stallStartedAt = now
                    if (budget.exhausted()) {
                        bufferLimitedStalls++
                        bufferLimited()
                    }
                }
        }
    }

    override fun onPositionDiscontinuity(
        eventTime: AnalyticsListener.EventTime,
        oldPosition: Player.PositionInfo,
        newPosition: Player.PositionInfo,
        reason: Int,
    ) {
        if (reason == Player.DISCONTINUITY_REASON_SEEK) {
            if (stallStartedAt != null) stalls = (stalls - 1).coerceAtLeast(0)
            stallStartedAt = null
            readyOnce = false
        }
    }

    override fun onDroppedVideoFrames(
        eventTime: AnalyticsListener.EventTime,
        droppedFrames: Int,
        elapsedMs: Long,
    ) {
        dropped += droppedFrames
    }

    override fun onBandwidthEstimate(
        eventTime: AnalyticsListener.EventTime,
        totalLoadTimeMs: Int,
        totalBytesLoaded: Long,
        bitrateEstimate: Long,
    ) {
        bandwidth = bitrateEstimate
    }

    override fun onVideoDecoderInitialized(
        eventTime: AnalyticsListener.EventTime,
        decoderName: String,
        initializedTimestampMs: Long,
        initializationDurationMs: Long,
    ) {
        decoder = decoderName
    }

    override fun onVideoSizeChanged(eventTime: AnalyticsListener.EventTime, videoSize: VideoSize) {
        size = videoSize
    }

    fun report(): JSONObject {
        val now = SystemClock.elapsedRealtime()
        stallStartedAt?.let {
            stallMs += now - it
            stallStartedAt = now
        }
        val rendered = player.videoDecoderCounters?.renderedOutputBufferCount?.toLong() ?: 0
        val frames = (rendered - renderedBefore).coerceAtLeast(0) + dropped
        renderedBefore = rendered
        val cpu = Process.getElapsedCpuTime()
        val wall = now - wallAt
        val cores = Runtime.getRuntime().availableProcessors().coerceAtLeast(1)
        val report =
            JSONObject()
                .put("paused", !player.playWhenReady)
                .put("stalls", stalls)
                .put("stall_seconds", stallMs / 1000.0)
                .put("buffer_limited_stalls", bufferLimitedStalls)
                .put("frames", frames)
                .put("dropped_frames", dropped)
                .put(
                    "buffer_seconds",
                    ((player.bufferedPosition - player.currentPosition).coerceAtLeast(0)) / 1000.0,
                )
                .put("player", "exoplayer")
        bandwidth?.let { report.put("bandwidth", it.toDouble()) }
        player.videoFormat?.bitrate?.takeIf { it > 0 }?.let { report.put("bitrate", it.toDouble()) }
        if (size.width > 0 && size.height > 0)
            report.put("width", size.width).put("height", size.height)
        decoder?.let { report.put("decoder", decoderKind(it)) }
        if (!startupReported)
            startupMs?.let {
                report.put("startup_ms", it.toDouble())
                startupReported = true
            }
        if (wall > 0)
            report.put("cpu", ((cpu - cpuAt).toDouble() / wall / cores).coerceIn(0.0, 1.0))
        cpuAt = cpu
        wallAt = now
        stalls = 0
        bufferLimitedStalls = 0
        stallMs = 0
        dropped = 0
        return report
    }

    private fun decoderKind(name: String): String {
        val software = name.startsWith("OMX.google.") || name.startsWith("c2.android.")
        return if (software) "software" else "hardware"
    }
}
