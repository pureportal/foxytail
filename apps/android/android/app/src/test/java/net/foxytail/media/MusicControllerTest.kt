package net.foxytail.media

import android.app.Application
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class MusicControllerTest {
    @Test
    fun finalProgressFailureIsReportedAfterAllKnownSessionsAreCancelled() {
        val fixture = MusicControllerFixture()
        try {
            val controller = fixture.start()
            fixture.await("Initial player window was not prepared") {
                fixture.player.mediaItemCount == 3
            }
            fixture.beforeApi = { chain ->
                if (chain.request().url.encodedPath.endsWith("/progress"))
                    throw IOException("Fixture final progress outage")
            }
            val stopped = controller.close()
            fixture.await("Failed final progress prevented session cleanup") { stopped.isDone }
            assertThrows(ExecutionException::class.java) { stopped.get(1, TimeUnit.SECONDS) }
            assertTrue(fixture.sessionItems.isEmpty())
        } finally {
            fixture.beforeApi = {}
            fixture.sessions.close()
            fixture.player.release()
        }
    }

    @Test
    fun pausingDuringNavigationPreventsALateResultFromResumingPlayback() {
        MusicControllerFixture().use { fixture ->
            val barrier = MusicRequestBarrier()
            fixture.beforeApi = { chain ->
                if (chain.request().url.encodedPath == "/api/v1/music-queues/navigate")
                    barrier.block(chain)
            }
            try {
                val controller = fixture.start()
                fixture.await("Initial player window was not prepared") {
                    fixture.player.mediaItemCount == 3
                }
                val second = fixture.player.getMediaItemAt(1).mediaId
                controller.controls.seekToNext()
                fixture.await("Navigation did not begin") { barrier.entered.count == 0L }
                controller.controls.pause()
                barrier.released.countDown()
                fixture.await("Navigation did not finish") {
                    fixture.player.currentMediaItem?.mediaId == second
                }
                assertFalse(fixture.player.playWhenReady)
            } finally {
                barrier.released.countDown()
            }
        }
    }

    @Test
    fun failedUpcomingPreparationPreservesThePlayingTrackAndPauseControls() {
        MusicControllerFixture().use { fixture ->
            fixture.mediaStatus = { _, item -> if (item == fixture.items[1]) 404 else 200 }
            val controller = fixture.start()
            val initial = fixture.player.currentMediaItem?.mediaId
            fixture.await("Upcoming failure was not exposed") {
                !controller.playerSnapshot().isNull("error_code")
            }
            assertTrue(controller.playerSnapshot().getBoolean("active"))
            assertEquals(initial, fixture.player.currentMediaItem?.mediaId)
            assertEquals(1, fixture.player.mediaItemCount)
            assertEquals(1, fixture.createdItems.count { it == fixture.items[1] })
            controller.controls.pause()
            assertFalse(fixture.player.playWhenReady)
            controller.controls.play()
            assertTrue(fixture.player.playWhenReady)
        }
    }

    @Test
    fun skippingReusesPreparedNeighborsWhileUpcomingMediaIsBlocked() {
        MusicControllerFixture().use { fixture ->
            val barrier = MusicRequestBarrier()
            fixture.mediaStatus = { chain, item ->
                if (item == fixture.items[2]) barrier.block(chain)
                200
            }
            try {
                val controller = fixture.start()
                val first = fixture.player.currentMediaItem?.mediaId
                fixture.await("Second item was not buffered") {
                    fixture.player.mediaItemCount == 2 && barrier.entered.count == 0L
                }
                val second = fixture.player.getMediaItemAt(1).mediaId
                controller.controls.seekToNext()
                fixture.await("Skip waited for upcoming preparation") {
                    fixture.player.currentMediaItem?.mediaId == second
                }
                assertEquals(0L, barrier.cancelled.count)
                assertEquals(1, fixture.createdItems.count { it == fixture.items[1] })
                controller.controls.seekToPreviousMediaItem()
                fixture.await("Previous item was prepared again") {
                    fixture.player.currentMediaItem?.mediaId == first
                }
                assertEquals(1, fixture.createdItems.count { it == fixture.items[0] })
            } finally {
                barrier.released.countDown()
            }
        }
    }

    @Test
    fun aSaveWithoutAnAnswerKeepsTheMusicPlayingAndStillStopsCleanly() {
        MusicControllerFixture().use { fixture ->
            val lost = AtomicBoolean()
            fixture.responseBody = { route, text ->
                if (route.endsWith("/progress") && lost.compareAndSet(false, true))
                    throw IOException("Lost fixture response")
                text.toResponseBody()
            }
            val controller = fixture.start()
            fixture.await("Initial window did not fill") { fixture.player.mediaItemCount == 3 }
            fixture.player.seekTo(5000)
            fixture.await("Progress was not saved") { lost.get() }
            assertTrue(controller.playerSnapshot().getBoolean("active"))
            val stopped = controller.close()
            fixture.await("Shutdown did not finish") { stopped.isDone }
            stopped.get(1, TimeUnit.SECONDS)
        }
    }

    @Test
    fun stopCancelsPreparationBeforeAcknowledgingCleanupAndCannotInstallItsResult() {
        MusicControllerFixture().use { fixture ->
            val barrier = MusicRequestBarrier()
            fixture.beforeApi = { chain ->
                if (chain.request().url.encodedPath == "/api/v1/items/${fixture.items[1]}")
                    barrier.block(chain)
            }
            try {
                val controller = fixture.start()
                fixture.await("Preparation did not reach the API") { barrier.entered.count == 0L }
                val stopped = controller.close()
                fixture.await("Shutdown waited for an obsolete request") { stopped.isDone }
                stopped.get(1, TimeUnit.SECONDS)
                assertEquals(0L, barrier.cancelled.count)
                assertFalse(controller.playerSnapshot().getBoolean("active"))
                assertTrue(fixture.sessionItems.isEmpty())
                assertEquals(listOf(fixture.items[0]), fixture.createdItems.toList())
            } finally {
                barrier.released.countDown()
            }
        }
    }

    @Test
    fun rapidSkipsApplyEveryQueueAdvanceButOnlyInstallTheLatestResult() {
        MusicControllerFixture().use { fixture ->
            val barrier = MusicRequestBarrier()
            var navigations = 0
            fixture.beforeApi = { chain ->
                if (
                    chain.request().url.encodedPath == "/api/v1/music-queues/navigate" &&
                        ++navigations == 1
                )
                    barrier.block(chain)
            }
            try {
                val controller = fixture.start()
                fixture.await("Initial player window was not prepared") {
                    fixture.player.mediaItemCount == 3
                }
                val second = fixture.player.getMediaItemAt(1).mediaId
                val third = fixture.player.getMediaItemAt(2).mediaId
                controller.controls.seekToNext()
                fixture.await("First navigation did not begin") { barrier.entered.count == 0L }
                controller.controls.seekToNext()
                barrier.released.countDown()
                fixture.await("Latest navigation was not installed") {
                    fixture.player.currentMediaItem?.mediaId == third
                }
                assertEquals(2, navigations)
                assertEquals(2, fixture.queue.position)
                assertFalse(fixture.transitions.contains(second))
                assertTrue(fixture.player.playWhenReady)
            } finally {
                barrier.released.countDown()
            }
        }
    }

    @Test
    fun aQueueReloadCannotReplaceANewerNavigationWindow() {
        MusicControllerFixture().use { fixture ->
            val barrier = MusicRequestBarrier()
            fixture.beforeApi = { chain ->
                if (chain.request().url.encodedPath == "/api/v1/music-queues/current") barrier.block(chain)
            }
            try {
                val controller = fixture.start()
                fixture.await("Initial player window was not prepared") {
                    fixture.player.mediaItemCount == 3
                }
                val second = fixture.player.getMediaItemAt(1).mediaId
                var reloadError: String? = null
                val reloaded = CountDownLatch(1)
                controller.sync {
                    reloadError = it
                    reloaded.countDown()
                }
                fixture.await("Queue reload did not begin") { barrier.entered.count == 0L }
                controller.controls.seekToNext()
                barrier.released.countDown()
                fixture.await("Newer navigation was lost") {
                    reloaded.count == 0L && fixture.player.currentMediaItem?.mediaId == second
                }
                assertEquals("queue_changed", reloadError)
                assertEquals(1, fixture.createdItems.count { it == fixture.items[1] })
            } finally {
                barrier.released.countDown()
            }
        }
    }
}
