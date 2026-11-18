package net.foxytail.media.ambient

import android.content.Context
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import java.net.DatagramSocket

internal object AmbientEngine {
    private var run: AmbientRun? = null
    private var prompted = false

    @Synchronized
    fun apply(context: Context, next: AmbientConfig?) {
        if (next?.active != true || !next.screen) ScreenCaptureService.stop(context)
        if (next?.active != true) {
            run?.close()
            run = null
            return
        }
        (run ?: AmbientRun().also { run = it }).update(next)
    }

    @Synchronized
    fun highlight(controller: String, start: Int, count: Int) {
        run?.highlight(controller, start, count)
    }

    fun resumeScreenCapture(context: Context) {
        val stored = AmbientStore.config(context) ?: return
        if (prompted || !stored.active || !stored.screen || ScreenFrames.capturing) return
        prompted = true
        ScreenConsentActivity.open(context) {}
    }
}

private class AmbientRun {
    private class Output(val target: AmbientTarget, val mixer: AmbientMixer, val ddp: DdpOutput)
    private class Highlight(val controller: String, val start: Int, val count: Int, val until: Long)

    private val thread = HandlerThread("ambient").also { it.start() }
    private val handler = Handler(thread.looper)
    private val bounds = ContentBounds()
    private val tick = Runnable { capture() }
    private var socket: DatagramSocket? = null
    private var config: AmbientConfig? = null
    private var outputs: List<Output> = emptyList()
    private var highlight: Highlight? = null
    private var lastSent = 0L

    fun update(next: AmbientConfig) {
        handler.post {
            if (socket == null) socket = DatagramSocket()
            config = next
            outputs = next.targets.map { Output(it, AmbientMixer(it), DdpOutput(it.host)) }
            bounds.reset()
            handler.removeCallbacks(tick)
            handler.post(tick)
        }
    }

    fun highlight(controller: String, start: Int, count: Int) {
        handler.post {
            highlight =
                if (count > 0) Highlight(controller, start, count, SystemClock.elapsedRealtime() + HIGHLIGHT_MS)
                else null
        }
    }

    fun close() {
        handler.removeCallbacksAndMessages(null)
        handler.post {
            config = null
            socket?.close()
            socket = null
            thread.quitSafely()
        }
    }

    private fun capture() {
        val current = config ?: return
        val started = SystemClock.elapsedRealtime()
        if (current.screen) render(current, ScreenFrames.latest(), started)
        else if (!AppFrames.request(handler) { frame -> if (config === current) render(current, frame, started) })
            handler.postDelayed(tick, FRAME_MS)
    }

    private fun render(current: AmbientConfig, frame: AmbientFrame?, started: Long) {
        val out = socket ?: return
        if (!current.blackBars) bounds.reset() else if (frame != null) bounds.update(frame)
        val now = SystemClock.elapsedRealtime()
        val marked = highlight?.takeIf { now < it.until }
        val colors =
            outputs.map { output ->
                if (marked?.controller == output.target.id) output.mixer.highlight(marked.start, marked.count)
                else output.mixer.mix(frame, bounds, current)
            }
        val idle = frame == null && marked == null && outputs.all { it.mixer.dark }
        if (!idle || now - lastSent >= KEEPALIVE_MS) {
            outputs.forEachIndexed { index, output -> output.ddp.send(out, colors[index], output.target.rgbw) }
            lastSent = now
        }
        val elapsed = SystemClock.elapsedRealtime() - started
        handler.postDelayed(tick, if (idle) IDLE_MS else (FRAME_MS - elapsed).coerceAtLeast(1))
    }

    private companion object {
        const val FRAME_MS = 33L
        const val IDLE_MS = 250L
        const val KEEPALIVE_MS = 1000L
        const val HIGHLIGHT_MS = 30_000L
    }
}
