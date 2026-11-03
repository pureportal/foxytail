package net.foxytail.media

import android.content.pm.PackageManager
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import java.util.UUID

internal class ServerCodePicker(private val context: ReactApplicationContext) {
    companion object {
        const val SELECTION = "foxytail.qr.selection"
        const val VALUE = "foxytail.qr.value"
        const val ACTIVITY = "net.foxytail.media.ServerScannerActivity"
    }

    private data class Selection(val id: String, val promise: Promise)
    private var pending: Selection? = null
    private var closed = false

    fun available(): Boolean = BuildConfig.FLAVOR == "phone" && context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA)

    fun choose(promise: Promise) = context.runOnUiQueueThread {
        if (closed || pending != null) {
            promise.reject("qr_scanner_busy", "QR scanning is already running")
            return@runOnUiQueueThread
        }
        val activity = context.currentActivity as? MainActivity
        if (!available() || activity == null) {
            promise.reject("qr_scanner_unavailable", "A back camera is required to scan a code")
            return@runOnUiQueueThread
        }
        val selection = Selection(UUID.randomUUID().toString(), promise)
        pending = selection
        try {
            activity.scanServerCode(selection.id)
        } catch (_: Exception) {
            pending = null
            promise.reject("qr_scanner_unavailable", "The camera could not be opened. Try again.")
        }
    }

    fun selected(selectionId: String?, value: String?) {
        val selection = pending ?: return
        if (selection.id != selectionId) return
        pending = null
        if (value == null) selection.promise.resolve(null)
        else if (value.length !in 1..2048) selection.promise.reject("invalid_server_code", "Scan a QR code containing an HTTPS server address")
        else selection.promise.resolve(value)
    }

    fun close() = context.runOnUiQueueThread {
        closed = true
        pending?.promise?.reject("qr_scanner_closed", "QR scanning was closed")
        pending = null
    }
}
