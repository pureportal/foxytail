package net.foxytail.media.ambient

import android.content.Context
import android.os.Handler
import android.os.HandlerThread
import android.os.Process
import android.os.SystemClock
import java.net.DatagramSocket

internal class AmbientSession(context: Context) {
    private class Paint(val controller: String, val runs: List<AmbientRunOfLeds>, val until: Long)
    private class Waiting(val frame: AmbientFrame, val due: Long)

    private val thread = HandlerThread("ambient", Process.THREAD_PRIORITY_URGENT_DISPLAY).also { it.start() }
    private val handler = Handler(thread.looper)
    private val consumer = FrameConsumer(handler, ::receive)
    private val wifi = FastWifi(context)
    private val bounds = ContentBounds()
    private val render = Runnable { render() }
    private var socket: DatagramSocket? = null
    private var config: AmbientConfig? = null
    private var source: FrameSource? = null
    private var outputs: List<AmbientOutput> = emptyList()
    private var paint: Paint? = null
    private var frame: AmbientFrame? = null
    private val waiting = ArrayDeque<Waiting>()
    private var litAt = 0L

    fun update(next: AmbientConfig) {
        handler.post {
            if (socket == null) socket = DatagramSocket().apply { trafficClass = VIDEO_TRAFFIC }
            config = next
            val previous = outputs.associateBy { it.target.host }
            (previous.keys - next.targets.map { it.host }.toSet()).forEach { previous.getValue(it).power.release() }
            outputs = next.targets.map { AmbientOutput(it, previous[it.host]) }
            watch(if (!next.enabled) null else if (next.screen) ScreenFrames else AppFrames)
            aim(next)
            schedule()
        }
    }

    fun paint(controller: String, runs: List<AmbientRunOfLeds>) {
        handler.post {
            paint = if (runs.isEmpty()) null else Paint(controller, runs, SystemClock.uptimeMillis() + PAINT_MS)
            schedule()
        }
    }

    fun close() {
        handler.post {
            handler.removeCallbacksAndMessages(null)
            source?.stop()
            outputs.forEach { it.power.release() }
            wifi.release()
            socket?.close()
            thread.quitSafely()
        }
    }

    private fun watch(next: FrameSource?) {
        if (next === source) return
        source?.stop()
        source = next
        frame = null
        next?.start(consumer)
    }

    private fun receive(captured: AmbientFrame?) {
        val current = config?.takeIf { source != null } ?: return
        frame = captured
        val due = aim(current)
        waiting.removeAll { captured == null || it.due > due }
        if (captured != null) waiting.addLast(Waiting(captured, due))
        schedule()
    }

    private fun aim(current: AmbientConfig): Long {
        val captured = frame
        val now = SystemClock.uptimeMillis()
        if (!current.blackBars) bounds.reset() else if (captured != null) bounds.update(captured, now)
        val shown = if (captured == null) 0 else (captured.shownAt - System.nanoTime()) / NANOSECONDS
        var latest = now
        for (output in outputs) {
            val lead = (shown - TRAVEL_MS - output.refresh).coerceIn(0, MAX_EARLY_MS)
            val due = if (captured == null) now else now + lead + current.delay
            output.aim(captured, bounds, now, due)
            latest = maxOf(latest, due)
        }
        return latest
    }

    private fun schedule() {
        val due = outputs.minOfOrNull { it.due } ?: return
        handler.removeCallbacks(render)
        handler.postAtTime(render, maxOf(due, SystemClock.uptimeMillis()))
    }

    private fun render() {
        val current = config ?: return
        val out = socket ?: return
        val now = SystemClock.uptimeMillis()
        val painting = paint?.takeIf { now < it.until }
        paint = painting
        val lit = frame != null || painting != null || outputs.any { !it.mixer.dark }
        if (lit) litAt = now
        else if (now - litAt >= RELEASE_MS) {
            outputs.forEach { it.power.release() }
            wifi.release()
            return
        }
        wifi.hold()
        send(out, now, current, painting)
        if (outputs.all { it.resting }) handler.postDelayed(render, AmbientOutput.KEEPALIVE_MS) else schedule()
    }

    private fun send(out: DatagramSocket, now: Long, current: AmbientConfig, painting: Paint?) {
        for (output in outputs) {
            if (output.due > now) continue
            val runs = painting?.let { if (it.controller == output.target.id) it.runs else emptyList() }
            val sent = output.render(out, now, current, runs)
            if (!AmbientMonitor.watching) continue
            if (output === outputs.first()) AmbientMonitor.seen(output.mixer.level)
            if (sent) AmbientMonitor.sent(output.target.id, output.mixer, System.nanoTime())
        }
        val sentAt = System.nanoTime() - current.delay * NANOSECONDS
        while (waiting.isNotEmpty() && outputs.all { it.renderedAt >= waiting.first().due }) {
            val picture = waiting.removeFirst().frame
            if (AmbientMonitor.watching) AmbientMonitor.timed(picture, sentAt)
        }
    }

    private companion object {
        const val VIDEO_TRAFFIC = 0xB8
        const val NANOSECONDS = 1_000_000L
        const val TRAVEL_MS = 5L
        const val MAX_EARLY_MS = 100L
        const val RELEASE_MS = 3000L
        const val PAINT_MS = 30_000L
    }
}
