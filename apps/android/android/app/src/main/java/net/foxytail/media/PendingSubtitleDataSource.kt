package net.foxytail.media

import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import java.io.InterruptedIOException

@OptIn(UnstableApi::class)
internal class PendingSubtitleDataSource(
    private val upstream: DataSource,
    private val retryMillis: Long = 500,
) : DataSource by upstream {
    private var unopened: DataSpec? = null

    override fun open(dataSpec: DataSpec): Long {
        unopened = dataSpec
        return C.LENGTH_UNSET.toLong()
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        unopened?.let {
            openWhenPrepared(it)
            unopened = null
        }
        return upstream.read(buffer, offset, length)
    }

    override fun getUri(): Uri? = unopened?.uri ?: upstream.uri

    override fun getResponseHeaders(): Map<String, List<String>> = upstream.responseHeaders

    override fun close() {
        unopened = null
        upstream.close()
    }

    private fun openWhenPrepared(dataSpec: DataSpec) {
        while (true) {
            try {
                upstream.open(dataSpec)
                return
            } catch (error: HttpDataSource.InvalidResponseCodeException) {
                if (error.responseCode != 503) throw error
                upstream.close()
            }
            try {
                Thread.sleep(retryMillis)
            } catch (_: InterruptedException) {
                throw InterruptedIOException()
            }
        }
    }
}
