package net.foxytail.media

import android.content.Intent
import android.net.Uri
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import java.util.concurrent.Executors

internal class DocumentPicker(private val context: ReactApplicationContext) {
    private enum class Kind(val types: Array<String>) {
        Text(arrayOf("text/*", "application/octet-stream")),
        Image(arrayOf("image/jpeg", "image/png", "image/webp")),
    }

    private class Selection(val kind: Kind, val promise: Promise)

    private val reader = Executors.newSingleThreadExecutor()
    private var pending: Selection? = null
    private var closed = false

    fun available(): Boolean =
        Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*")
            .resolveActivity(context.packageManager) != null

    fun chooseText(promise: Promise) = choose(Kind.Text, promise)

    fun chooseImage(promise: Promise) = choose(Kind.Image, promise)

    private fun choose(kind: Kind, promise: Promise) = context.runOnUiQueueThread {
        if (closed || pending != null) {
            promise.reject("document_picker_busy", "A file is already being chosen")
            return@runOnUiQueueThread
        }
        val activity = context.currentActivity as? MainActivity
        if (activity == null || !available()) {
            promise.reject("document_picker_unavailable", "Files can't be opened on this device")
            return@runOnUiQueueThread
        }
        val selection = Selection(kind, promise)
        pending = selection
        try {
            activity.chooseDocument(kind.types)
        } catch (_: Exception) {
            pending = null
            promise.reject("document_picker_unavailable", "Files can't be opened on this device")
        }
    }

    fun selected(uri: Uri?) = context.runOnUiQueueThread {
        val selection = pending ?: return@runOnUiQueueThread
        pending = null
        when {
            uri == null -> selection.promise.resolve(null)
            uri.scheme != "content" || uri.authority.isNullOrBlank() ->
                selection.promise.reject("invalid_document", "Choose a file from a document provider")
            selection.kind == Kind.Image -> selection.promise.resolve(uri.toString())
            else -> reader.execute { read(uri, selection.promise) }
        }
    }

    private fun read(uri: Uri, promise: Promise) {
        try {
            val input = requireNotNull(context.contentResolver.openInputStream(uri))
            promise.resolve(input.use(TextDocument::read))
        } catch (_: Exception) {
            promise.reject("invalid_document", "Choose a UTF-8 text file no larger than 64 KiB")
        }
    }

    fun close() = context.runOnUiQueueThread {
        closed = true
        pending?.promise?.reject("document_picker_closed", "File selection was closed")
        pending = null
        reader.shutdownNow()
    }
}
