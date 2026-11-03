package net.foxytail.media

import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.util.Log
import java.io.IOException
import java.nio.channels.Channels
import java.nio.channels.ClosedChannelException

internal object NzbInput {
    fun read(document: ParcelFileDescriptor, cancellation: CancellationSignal): String {
        ParcelFileDescriptor.AutoCloseInputStream(document).use { file ->
            val channel = file.channel
            cancellation.setOnCancelListener {
                try { channel.close() }
                catch (_: IOException) { Log.w("Foxytail", "NZB document cancellation failed") }
            }
            try {
                cancellation.throwIfCanceled()
                return NzbDocument.read(Channels.newInputStream(channel))
            } catch (error: ClosedChannelException) {
                cancellation.throwIfCanceled()
                throw error
            } finally { cancellation.setOnCancelListener(null) }
        }
    }
}
