package net.foxytail.media

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

internal class SpeechLimits(
    val maxSeconds: Double,
    val minimumSeconds: Double,
    val silenceSeconds: Double,
    val quietStartSeconds: Double,
    val voiceLevel: Double,
)

internal class SpeechRecording private constructor(
    private val audio: AudioRecord,
    private val limits: SpeechLimits,
    private val level: (Double) -> Unit,
    private val ended: () -> Unit,
) {
    companion object {
        private const val RATE = 16_000
        private const val FRAME = RATE / 20
        private const val FULL_LEVEL = 0.2

        @SuppressLint("MissingPermission")
        fun start(limits: SpeechLimits, level: (Double) -> Unit, ended: () -> Unit): SpeechRecording {
            val minimum = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            check(minimum > 0) { "Speech recording is not supported" }
            val audio = AudioRecord(
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                max(minimum, FRAME * 8),
            )
            try {
                check(audio.state == AudioRecord.STATE_INITIALIZED) { "Microphone is unavailable" }
                audio.startRecording()
                check(audio.recordingState == AudioRecord.RECORDSTATE_RECORDING) { "Microphone is busy" }
            } catch (error: Exception) {
                audio.release()
                throw error
            }
            return SpeechRecording(audio, limits, level, ended).also { it.reader.start() }
        }
    }

    private val pcm = ByteArrayOutputStream()
    @Volatile private var running = true
    private val reader = Thread({ read() }, "foxytail-speech")

    private fun read() {
        val frame = ShortArray(FRAME)
        val bytes = ByteBuffer.allocate(FRAME * 2).order(ByteOrder.LITTLE_ENDIAN)
        val maxSamples = (limits.maxSeconds * RATE).toInt()
        var total = 0
        var lastVoice = 0
        var heard = false
        var signalled = false
        while (running && total < maxSamples) {
            val count = audio.read(frame, 0, FRAME)
            if (count < 0) break
            if (count == 0) continue
            bytes.clear()
            var energy = 0.0
            for (index in 0 until count) {
                bytes.putShort(frame[index])
                val sample = frame[index] / 32768.0
                energy += sample * sample
            }
            pcm.write(bytes.array(), 0, count * 2)
            total += count
            val rms = sqrt(energy / count)
            level(min(1.0, rms / FULL_LEVEL))
            if (rms >= limits.voiceLevel) {
                heard = true
                lastVoice = total
            }
            val silent = heard && total - lastVoice >= limits.silenceSeconds * RATE
            val quiet = !heard && total >= limits.quietStartSeconds * RATE
            if (!signalled && (silent || quiet)) {
                signalled = true
                ended()
            }
        }
        level(0.0)
        if (running && !signalled) ended()
    }

    private fun close() {
        running = false
        reader.join()
        audio.stop()
        audio.release()
    }

    fun finish(target: File) {
        close()
        val minimum = (limits.minimumSeconds * RATE).toInt() * 2
        val samples = pcm.toByteArray().let { if (it.size < minimum) it.copyOf(minimum) else it }
        val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
            .put("RIFF".toByteArray(Charsets.US_ASCII))
            .putInt(36 + samples.size)
            .put("WAVEfmt ".toByteArray(Charsets.US_ASCII))
            .putInt(16)
            .putShort(1)
            .putShort(1)
            .putInt(RATE)
            .putInt(RATE * 2)
            .putShort(2)
            .putShort(16)
            .put("data".toByteArray(Charsets.US_ASCII))
            .putInt(samples.size)
        target.outputStream().use { output ->
            output.write(header.array())
            output.write(samples)
        }
    }

    fun cancel() = close()
}
