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
    private class Output(val target: AmbientTarget, val mixer: AmbientMixer, val ddp: DdpOutput, val power: WledPower)
    private class Highlight(val controller: String, val start: Int, val count: Int, val until: Long)

    private val thread = HandlerThread("ambient").also { it.start() }
    private val handler = Handler(thread.looper)
    private val bounds = ContentBounds()
    private val tick = Runnable { tick() }
    private var socket: DatagramSocket? = null
    private var config: AmbientConfig? = null
    private var outputs: List<Output> = emptyList()
    private var highlight: Highlight? = null
    private var frame: AmbientFrame? = null
    private var renderedAt = 0L
    private var lastSent = 0L
    private var lastActive = 0L
    private var idle = false

    fun update(next: AmbientConfig) {
        handler.post {
            if (socket == null) socket = DatagramSocket()
            config = next
            val previous = outputs.associateBy { it.target.host }
            previous.filterKeys { host -> next.targets.none { it.host == host } }.values.forEach { it.power.release() }
            outputs =
                next.targets.map { target ->
                    val kept = previous[target.host]
                    val mixer =
                        kept?.mixer?.takeIf { kept.target.rgbw == target.rgbw && kept.target.zones.contentEquals(target.zones) }
                    Output(target, mixer ?: AmbientMixer(target), kept?.ddp ?: DdpOutput(target.host), kept?.power ?: WledPower(target.host))
                }
            outputs.forEach { it.mixer.aim(frame, bounds) }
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
            outputs.forEach { it.power.release() }
            outputs = emptyList()
            config = null
            socket?.close()
            socket = null
            thread.quitSafely()
        }
    }

    private fun tick() {
        val current = config ?: return
        val started = SystemClock.elapsedRealtime()
        if (current.screen) receive(current, ScreenFrames.latest())
        else
            AppFrames.request(handler) { captured ->
                if (config !== current) return@request
                receive(current, captured)
                render(current, SystemClock.elapsedRealtime())
            }
        if (started - renderedAt >= FRAME_MS) render(current, started)
        handler.postDelayed(tick, if (idle) IDLE_MS else (FRAME_MS - (SystemClock.elapsedRealtime() - started)).coerceAtLeast(1))
    }

    private fun receive(current: AmbientConfig, captured: AmbientFrame?) {
        if (captured != null && captured === frame) return
        frame = captured
        if (!current.blackBars) bounds.reset() else if (captured != null) bounds.update(captured, SystemClock.elapsedRealtime())
        outputs.forEach { it.mixer.aim(captured, bounds) }
    }

    private fun render(current: AmbientConfig, now: Long) {
        val out = socket ?: return
        val seconds = ((now - renderedAt).coerceIn(0, MAX_STEP_MS)) / 1000f
        renderedAt = now
        val marked = highlight?.takeIf { now < it.until }
        val colors =
            outputs.map { output ->
                if (marked?.controller == output.target.id) output.mixer.highlight(marked.start, marked.count)
                else output.mixer.step(seconds, current)
            }
        idle = frame == null && marked == null && outputs.all { it.mixer.dark }
        if (!idle) lastActive = now
        val released = idle && now - lastActive >= RELEASE_MS
        if (released) outputs.forEach { it.power.release() }
        else if (!idle || now - lastSent >= KEEPALIVE_MS) {
            outputs.forEachIndexed { index, output ->
                output.power.hold()
                output.ddp.send(out, colors[index], output.target.rgbw)
            }
            lastSent = now
        }
    }

    private companion object {
        const val FRAME_MS = 33L
        const val MAX_STEP_MS = 100L
        const val IDLE_MS = 250L
        const val KEEPALIVE_MS = 1000L
        const val RELEASE_MS = 3000L
        const val HIGHLIGHT_MS = 30_000L
    }
}
