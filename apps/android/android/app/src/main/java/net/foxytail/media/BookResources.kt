package net.foxytail.media

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

internal class BookResources(private val context: Context, private val http: OkHttpClient) {
    private val directory: File
        get() = File(context.cacheDir, "books").also { it.mkdirs() }

    private fun name(value: String): String =
        MessageDigest.getInstance("SHA-256").digest(value.toByteArray()).joinToString("") { "%02x".format(it) }

    fun download(path: String, version: String, origin: String, authorization: String): File {
        require(path.startsWith("/api/v1/books/") && version.length <= 200)
        val uri = apiAddress("${origin.removeSuffix("/")}$path", origin)
        val target = File(directory, name("$origin|${uri.encodedPath}|${uri.encodedQuery}|$version"))
        if (target.isFile && target.length() > 0) return target
        val partial = File(directory, "${target.name}.partial")
        val request =
            Request.Builder()
                .url(uri)
                .header("Authorization", authorization)
                .tag(DeviceCredentialSession::class.java, DeviceCredentialSessions.current(origin, authorization))
                .build()
        http.newBuilder().callTimeout(5, TimeUnit.MINUTES).build().newCall(request).execute().use { response ->
            require(response.isSuccessful) { "book_resource_unavailable" }
            val body = response.body ?: error("book_resource_unavailable")
            require(body.contentLength() <= LIMIT)
            partial.outputStream().use { output ->
                val copied = body.byteStream().copyTo(output)
                require(copied in 1..LIMIT)
            }
        }
        require(partial.renameTo(target))
        trim()
        return target
    }

    fun pdfPage(path: String, page: Int, width: Int): String {
        val source = File(path).canonicalFile
        require(source.parentFile == directory.canonicalFile && source.isFile)
        require(width in 200..4096)
        val output = File(directory, "${source.name}-$page-$width.jpg")
        ParcelFileDescriptor.open(source, ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
            PdfRenderer(descriptor).use { renderer ->
                require(page in 0 until renderer.pageCount)
                if (!output.isFile) {
                    renderer.openPage(page).use { current ->
                        val height = (width.toLong() * current.height / current.width).toInt().coerceIn(1, 8192)
                        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                        bitmap.eraseColor(Color.WHITE)
                        current.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                        output.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 88, it) }
                        bitmap.recycle()
                    }
                }
                return JSONObject()
                    .put("uri", "file://${output.absolutePath}")
                    .put("pages", renderer.pageCount)
                    .toString()
            }
        }
    }

    private fun trim() {
        val files = directory.listFiles()?.filter { it.isFile }?.sortedBy { it.lastModified() } ?: return
        var total = files.sumOf { it.length() }
        for (file in files) {
            if (total <= BUDGET) break
            total -= file.length()
            file.delete()
        }
    }

    private companion object {
        const val LIMIT = 512L * 1024 * 1024
        const val BUDGET = 1024L * 1024 * 1024
    }
}
