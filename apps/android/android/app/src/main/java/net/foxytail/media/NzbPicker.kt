package net.foxytail.media

import android.net.Uri
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.util.Log
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import org.json.JSONObject

internal class NzbPicker(private val context: ReactApplicationContext) {
    private class Selection(val promise: Promise) {
        val finished = AtomicBoolean()
        val cancellation = CancellationSignal()
        val descriptor = AtomicReference<ParcelFileDescriptor?>()
    }

    private val reader = Executors.newSingleThreadExecutor()
    private val deadlines = Executors.newSingleThreadScheduledExecutor()
    private var pending: Selection? = null
    private val reading = AtomicBoolean()
    private var closed = false

    fun choose(promise: Promise) = context.runOnUiQueueThread {
        if (closed || pending != null || reading.get()) {
            promise.reject("nzb_picker_busy", "NZB selection is already running")
            return@runOnUiQueueThread
        }
        val activity = context.currentActivity as? MainActivity
        if (activity == null) {
            promise.reject("nzb_picker_unavailable", "Open the app to choose an NZB")
            return@runOnUiQueueThread
        }
        val selection = Selection(promise)
        pending = selection
        try {
            activity.chooseNzb()
        } catch (_: Exception) {
            pending = null
            selection.finished.set(true)
            promise.reject("nzb_picker_unavailable", "No document provider could open the NZB chooser")
        }
    }

    fun selected(uri: Uri?) {
        val selection = pending ?: return
        if (uri == null) {
            finish(selection) { selection.promise.resolve(null) }
            return
        }
        if (uri.scheme != "content" || uri.authority.isNullOrBlank()) {
            finish(selection) { selection.promise.reject("invalid_nzb_document", "Choose an NZB from a document provider") }
            return
        }
        reading.set(true)
        val timeout = deadlines.schedule({
            finish(selection) { selection.promise.reject("nzb_read_failed", "The NZB document could not be read") }
            cancel(selection)
        }, 20, TimeUnit.SECONDS)
        reader.execute {
            try {
                val descriptor = requireNotNull(context.contentResolver.openFileDescriptor(uri, "r", selection.cancellation))
                selection.descriptor.set(descriptor)
                if (selection.finished.get()) { cancel(selection); return@execute }
                val nzb = NzbInput.read(descriptor, selection.cancellation)
                val name = context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null, selection.cancellation)?.use { cursor ->
                    if (cursor.moveToFirst()) cursor.getString(0)?.take(200).orEmpty() else ""
                }.orEmpty()
                val result = JSONObject().put("name", name).put("nzb", nzb).toString()
                finish(selection) { selection.promise.resolve(result) }
            } catch (_: Exception) {
                finish(selection) { selection.promise.reject("invalid_nzb_document", "Choose a UTF-8 NZB no larger than 512 KiB") }
            } finally {
                timeout.cancel(false)
                closeDescriptor(selection)
                reading.set(false)
            }
        }
    }

    private fun finish(selection: Selection, result: () -> Unit) {
        if (!selection.finished.compareAndSet(false, true)) return
        context.runOnUiQueueThread {
            if (pending === selection) pending = null
            result()
        }
    }

    private fun cancel(selection: Selection) {
        try {
            selection.cancellation.cancel()
        } catch (_: Exception) { Log.w("Foxytail", "NZB document cancellation failed") }
        finally { closeDescriptor(selection) }
    }

    private fun closeDescriptor(selection: Selection) {
        try { selection.descriptor.getAndSet(null)?.close() }
        catch (_: Exception) { Log.w("Foxytail", "NZB document cleanup failed") }
    }

    fun close() = context.runOnUiQueueThread {
        closed = true
        pending?.let { selection ->
            finish(selection) { selection.promise.reject("nzb_picker_closed", "NZB selection was closed") }
            deadlines.execute { cancel(selection) }
        }
        reader.shutdownNow()
        deadlines.shutdown()
    }
}
