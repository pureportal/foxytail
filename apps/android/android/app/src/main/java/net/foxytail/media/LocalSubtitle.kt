package net.foxytail.media

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import java.io.File
import java.io.IOException
import java.util.UUID

internal class LocalSubtitle(
    val itemId: String,
    val name: String,
    private val file: File,
    val mimeType: String,
) {
    fun read() = file.readBytes()

    val configuration: MediaItem.SubtitleConfiguration =
        MediaItem.SubtitleConfiguration.Builder(Uri.fromFile(file))
            .setMimeType(mimeType)
            .setId(ID)
            .setLabel(name)
            .setSelectionFlags(C.SELECTION_FLAG_DEFAULT)
            .build()

    companion object {
        const val ID = "foxytail-local-caption"
        private const val MAX_BYTES = 10L * 1024 * 1024
        private val mimeTypes =
            mapOf(
                "srt" to MimeTypes.APPLICATION_SUBRIP,
                "vtt" to MimeTypes.TEXT_VTT,
                "ass" to MimeTypes.TEXT_SSA,
                "ssa" to MimeTypes.TEXT_SSA,
            )

        fun copy(context: Context, uri: Uri, itemId: String): LocalSubtitle {
            val name =
                context.contentResolver
                    .query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                    .use { cursor ->
                        if (cursor == null || !cursor.moveToFirst()) null else cursor.getString(0)
                    }
                    ?: throw IOException("Subtitle file name is unavailable")
            val extension = name.substringAfterLast('.', "").lowercase()
            val mimeType = mimeTypes[extension] ?: throw IOException("Unsupported subtitle file")
            val directory = File(context.cacheDir, "subtitles").apply { mkdirs() }
            directory.listFiles()?.forEach { it.delete() }
            val file = File(directory, "${UUID.randomUUID()}.$extension")
            val input =
                context.contentResolver.openInputStream(uri)
                    ?: throw IOException("Subtitle file is unavailable")
            input.use { source ->
                file.outputStream().use { target ->
                    val buffer = ByteArray(8192)
                    var total = 0L
                    while (true) {
                        val read = source.read(buffer)
                        if (read < 0) break
                        total += read
                        if (total > MAX_BYTES) throw IOException("Subtitle file is too large")
                        target.write(buffer, 0, read)
                    }
                }
            }
            return LocalSubtitle(itemId, name, file, mimeType)
        }
    }
}
