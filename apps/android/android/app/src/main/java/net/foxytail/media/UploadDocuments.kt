package net.foxytail.media

import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import java.io.FileInputStream
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import okhttp3.MediaType
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody
import okio.BufferedSink
import okio.source
import org.json.JSONArray
import org.json.JSONObject

internal class UploadDocuments(private val context: ReactApplicationContext) {
    private val reader = Executors.newSingleThreadExecutor()
    private val picked = ConcurrentHashMap<String, Long>()
    private var pending: Promise? = null
    private var closed = false

    fun choose(kind: String, promise: Promise) = context.runOnUiQueueThread {
        val types =
            when (kind) {
                "video" -> arrayOf("video/*", "application/octet-stream")
                "book" -> arrayOf("*/*")
                else -> {
                    promise.reject("invalid_upload_kind", "Choose what you are uploading")
                    return@runOnUiQueueThread
                }
            }
        if (closed || pending != null) {
            promise.reject("document_picker_busy", "Files are already being chosen")
            return@runOnUiQueueThread
        }
        val activity = context.currentActivity as? MainActivity
        if (activity == null) {
            promise.reject("document_picker_unavailable", "Files can't be opened on this device")
            return@runOnUiQueueThread
        }
        pending = promise
        try {
            activity.chooseUploads(types)
        } catch (_: Exception) {
            pending = null
            promise.reject("document_picker_unavailable", "Files can't be opened on this device")
        }
    }

    fun selected(uris: List<Uri>) = context.runOnUiQueueThread {
        val promise = pending ?: return@runOnUiQueueThread
        pending = null
        if (uris.isEmpty()) {
            promise.resolve(null)
            return@runOnUiQueueThread
        }
        reader.execute {
            try {
                val files = JSONArray()
                uris.forEach { uri ->
                    require(uri.scheme == "content" && !uri.authority.isNullOrBlank())
                    val file = describe(uri)
                    picked[uri.toString()] = file.getLong("size")
                    files.put(file)
                }
                promise.resolve(files.toString())
            } catch (_: Exception) {
                promise.reject("invalid_document", "These files can't be read. Choose them again.")
            }
        }
    }

    private fun describe(uri: Uri): JSONObject {
        val columns =
            arrayOf(
                OpenableColumns.DISPLAY_NAME,
                OpenableColumns.SIZE,
                DocumentsContract.Document.COLUMN_LAST_MODIFIED,
            )
        context.contentResolver.query(uri, columns, null, null, null).use { cursor ->
            require(cursor != null && cursor.moveToFirst())
            val name = cursor.getString(0)
            require(!name.isNullOrBlank() && !cursor.isNull(1))
            val size = cursor.getLong(1)
            require(size > 0)
            val modified = if (cursor.isNull(2)) 0L else cursor.getLong(2)
            return JSONObject()
                .put("uri", uri.toString())
                .put("name", name)
                .put("size", size)
                .put("modified", modified)
        }
    }

    fun body(document: JSONObject): RequestBody {
        val uri = document.getString("uri")
        val offset = document.getLong("offset")
        val length = document.getLong("size")
        val size = requireNotNull(picked[uri])
        require(offset >= 0 && length > 0 && offset + length <= size)
        return object : RequestBody() {
            override fun contentType(): MediaType = "application/octet-stream".toMediaType()

            override fun contentLength() = length

            override fun writeTo(sink: BufferedSink) {
                val descriptor =
                    context.contentResolver.openFileDescriptor(Uri.parse(uri), "r")
                        ?: throw IOException("Upload file is unavailable")
                descriptor.use {
                    FileInputStream(it.fileDescriptor).use { input ->
                        input.channel.position(offset)
                        sink.write(input.source(), length)
                    }
                }
            }
        }
    }

    fun close() = context.runOnUiQueueThread {
        closed = true
        pending?.reject("document_picker_closed", "File selection was closed")
        pending = null
        picked.clear()
        reader.shutdownNow()
    }
}
