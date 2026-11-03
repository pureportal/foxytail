package net.foxytail.media

import android.app.Application
import android.os.Looper
import java.time.Duration
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class MusicShutdownBudgetTest {
    @Test
    fun theOverallBudgetCancelsBlockedCleanupAndReportsFailure() {
        val fixture = MusicControllerFixture()
        val barrier = MusicRequestBarrier()
        try {
            val controller = fixture.start()
            fixture.await("Initial window did not fill") { fixture.player.mediaItemCount == 3 }
            fixture.beforeApi = { chain ->
                if (chain.request().method == "DELETE") barrier.block(chain)
            }
            val stopped = controller.close()
            fixture.await("Cleanup did not reach the server") { barrier.entered.count == 0L }
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(10))
            fixture.await("Cleanup budget did not cancel the blocked request") {
                barrier.cancelled.count == 0L
            }
            val error =
                assertThrows(ExecutionException::class.java) { stopped.get(1, TimeUnit.SECONDS) }
            assertEquals("music_cleanup_timeout", (error.cause as PlaybackApiError).code)
        } finally {
            barrier.released.countDown()
            fixture.beforeApi = {}
            fixture.sessions.close()
            fixture.player.release()
        }
    }

    @Test
    fun stoppingCancelsAnAlreadyBlockedRetirementBeforeFinalCleanup() {
        MusicControllerFixture().use { fixture ->
            val barrier = MusicRequestBarrier()
            val blocked = AtomicBoolean()
            val executor = Executors.newSingleThreadExecutor()
            try {
                val controller = fixture.start()
                fixture.await("Initial window did not fill") { fixture.player.mediaItemCount == 3 }
                val retired = fixture.player.getMediaItemAt(2).mediaId
                fixture.beforeApi = { chain ->
                    if (
                        chain.request().method == "DELETE" &&
                            chain.request().url.pathSegments.last() == retired &&
                            blocked.compareAndSet(false, true)
                    )
                        barrier.block(chain)
                }
                val retirement = executor.submit<Boolean> { fixture.sessions.cancel(retired) }
                fixture.await("Retirement did not reach the server") { barrier.entered.count == 0L }
                val stopped = controller.close()
                fixture.await("Shutdown waited for a retired request") { stopped.isDone }
                stopped.get(1, TimeUnit.SECONDS)
                assertFalse(retirement.get(1, TimeUnit.SECONDS))
                assertEquals(0L, barrier.cancelled.count)
                assertTrue(fixture.sessionItems.isEmpty())
            } finally {
                barrier.released.countDown()
                executor.shutdownNow()
            }
        }
    }
}
