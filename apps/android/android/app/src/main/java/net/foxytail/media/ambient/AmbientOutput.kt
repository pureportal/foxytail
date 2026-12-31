package net.foxytail.media.ambient

import java.net.DatagramSocket

internal class AmbientOutput(val target: AmbientTarget, previous: AmbientOutput?) {
    val mixer: AmbientMixer = previous?.takeIf { it.target.sameLayout(target) }?.mixer ?: AmbientMixer(target)
    val power: WledPower = previous?.power ?: WledPower(target.host)
    val refresh = target.ledCount * LED_MICROSECONDS / 1000
    private val ddp: DdpOutput = previous?.ddp ?: DdpOutput(target.host)
    private val pace = SendPace(refresh)
    private var sent = ByteArray(0)
    private var sentAt = 0L
    private var repeats = REPEATS
    var renderedAt = 0L
        private set
    var due = 0L
        private set

    val resting get() = repeats == 0 && mixer.settled

    fun aim(frame: AmbientFrame?, bounds: ContentBounds, now: Long, picture: Long) {
        mixer.aim(frame, bounds, now, picture)
        if (frame != null) pace.addPicture(picture)
        val held = mixer.nextDue
        due = if (held == null) pace.soonest(renderedAt) else pace.next(renderedAt, held)
    }

    fun render(socket: DatagramSocket, now: Long, config: AmbientConfig, paint: List<AmbientRunOfLeds>?): Boolean {
        val seconds = (now - renderedAt).coerceIn(0, MAX_STEP_MS) / 1000f
        renderedAt = now
        val colors = if (paint != null) mixer.paint(paint) else mixer.step(now, seconds, config)
        due = pace.next(now, mixer.nextDue)
        if (colors.contentEquals(sent)) {
            if (repeats == 0 && now - sentAt < KEEPALIVE_MS) return false
            repeats = (repeats - 1).coerceAtLeast(0)
        } else {
            if (sent.size == colors.size) colors.copyInto(sent) else sent = colors.copyOf()
            repeats = REPEATS
        }
        power.hold()
        ddp.send(socket, sent, target.rgbw)
        sentAt = now
        return true
    }

    companion object {
        const val KEEPALIVE_MS = 500L
        private const val LED_MICROSECONDS = 35L
        private const val MAX_STEP_MS = 40L
        private const val REPEATS = 3
    }
}
