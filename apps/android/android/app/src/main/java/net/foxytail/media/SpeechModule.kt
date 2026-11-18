package net.foxytail.media

import android.content.pm.PackageManager
import android.net.Uri
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule
import java.io.File
import java.util.concurrent.Executors

@ReactModule(name = SpeechModule.NAME)
class SpeechModule(private val context: ReactApplicationContext) : NativeSpeechSpec(context) {
    companion object {
        const val NAME = "FoxytailSpeech"
    }

    private val worker = Executors.newSingleThreadExecutor()
    private var recording: SpeechRecording? = null

    override fun available(promise: Promise) {
        promise.resolve(context.packageManager.hasSystemFeature(PackageManager.FEATURE_MICROPHONE))
    }

    override fun start(
        maxSeconds: Double,
        minimumSeconds: Double,
        silenceSeconds: Double,
        quietStartSeconds: Double,
        voiceLevel: Double,
        promise: Promise,
    ) = worker.execute {
        recording?.cancel()
        recording = null
        val limits = SpeechLimits(maxSeconds, minimumSeconds, silenceSeconds, quietStartSeconds, voiceLevel)
        try {
            recording = SpeechRecording.start(limits, ::emitLevel, ::emitEnded)
            promise.resolve(null)
        } catch (_: SecurityException) {
            promise.reject("microphone_denied", "Allow microphone access to use voice input.")
        } catch (_: Exception) {
            promise.reject("microphone_unavailable", "The microphone could not be started.")
        }
    }

    override fun stop(promise: Promise) = worker.execute {
        val current = recording
        recording = null
        if (current == null) {
            promise.reject("speech_not_recording", "Voice input was stopped. Try again.")
            return@execute
        }
        try {
            val file = File(context.cacheDir, "speech.wav")
            current.finish(file)
            promise.resolve(Uri.fromFile(file).toString())
        } catch (_: Exception) {
            promise.reject("speech_recording_failed", "The recording could not be saved. Try again.")
        }
    }

    override fun cancel(promise: Promise) = worker.execute {
        recording?.cancel()
        recording = null
        promise.resolve(null)
    }

    private fun emitLevel(level: Double) {
        if (context.hasActiveReactInstance()) context.emitDeviceEvent("foxytailSpeechLevel", level)
    }

    private fun emitEnded() {
        if (context.hasActiveReactInstance()) context.emitDeviceEvent("foxytailSpeechEnded")
    }

    override fun invalidate() {
        worker.execute {
            recording?.cancel()
            recording = null
        }
        worker.shutdown()
        super.invalidate()
    }
}
