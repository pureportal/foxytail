package net.foxytail.media

import android.os.CancellationSignal
import android.os.OperationCanceledException
import android.os.ParcelFileDescriptor
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.util.concurrent.Executors
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class NzbInputBoundaryTest {
    @Test(timeout = 5000)
    fun cancelledProviderPipesStopWithoutWaitingForMoreBytes() {
        val pipe = ParcelFileDescriptor.createPipe()
        val executor = Executors.newSingleThreadExecutor()
        val signal = CancellationSignal()
        val started = CountDownLatch(1)
        try {
            val task = executor.submit<Boolean> {
                started.countDown()
                try { NzbInput.read(pipe[0], signal); false }
                catch (_: OperationCanceledException) { true }
            }
            assertTrue(started.await(2, TimeUnit.SECONDS))
            Thread.sleep(150)
            assertFalse(task.isDone)
            signal.cancel()
            assertTrue(task.get(2, TimeUnit.SECONDS))
        } finally { pipe.forEach { it.close() }; executor.shutdownNow() }
    }

    @Test
    fun readsAnActualDocumentDescriptorWithItsUtf8Content() {
        val pipe = ParcelFileDescriptor.createPipe()
        val text = "<nzb>Grüße</nzb>"
        ParcelFileDescriptor.AutoCloseOutputStream(pipe[1]).use { it.write(text.toByteArray(Charsets.UTF_8)) }
        pipe[0].use { assertEquals(text, NzbInput.read(it, CancellationSignal())) }
    }
}
