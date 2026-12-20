package net.foxytail.media

import android.app.Application
import androidx.media3.common.Player
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class MusicQueueConcurrencyTest {
    @Test
    fun rapidSkipsAtTheBoundaryInstallTheLastValidQueueTarget() {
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
                fixture.await("Initial window did not fill") { fixture.player.mediaItemCount == 3 }
                repeat(4) { controller.controls.seekToNext() }
                fixture.await("Navigation did not begin") { barrier.entered.count == 0L }
                barrier.released.countDown()
                fixture.await("The boundary left playback on an earlier item") {
                    fixture.sessionItems[fixture.player.currentMediaItem?.mediaId] ==
                        fixture.items.last()
                }
                assertEquals(4, navigations)
                assertEquals(3, controller.snapshot().getJSONObject("queue").getInt("position"))
                assertTrue(fixture.player.playWhenReady)
            } finally {
                barrier.released.countDown()
            }
        }
    }

    @Test
    fun aTransitionCannotSelectAnOldPositionBeforeAReorderIsApplied() {
        MusicControllerFixture().use { fixture ->
            val controller = fixture.start()
            fixture.await("Initial window did not fill") { fixture.player.mediaItemCount == 3 }
            val item = requireNotNull(fixture.player.currentMediaItem)
            val current = fixture.items.first()
            fixture.queue =
                fixture.queue.copy(
                    items = listOf(fixture.items[1], current, fixture.items[2], fixture.items[3]),
                    position = 1,
                    revision = 10,
                )
            val read = MusicRequestBarrier()
            val transition = CountDownLatch(1)
            val applied = CountDownLatch(1)
            fixture.beforeApi = { chain ->
                when (chain.request().url.encodedPath) {
                    "/api/v1/music-queues/current" -> read.block(chain)
                    "/api/v1/items/$current" -> {
                        if (read.entered.count == 0L) {
                            transition.countDown()
                            assertEquals(
                                "Transition ran before the reorder was applied",
                                0L,
                                applied.count,
                            )
                        }
                    }
                }
            }
            try {
                controller.sync { error ->
                    assertNull(error)
                    applied.countDown()
                }
                assertTrue(read.entered.await(5, TimeUnit.SECONDS))
                controller.onMediaItemTransition(item, Player.MEDIA_ITEM_TRANSITION_REASON_SEEK)
                read.released.countDown()
                assertFalse(
                    "A transition overtook pending queue application",
                    transition.await(250, TimeUnit.MILLISECONDS),
                )
                fixture.await("Reorder and transition did not complete") {
                    applied.count == 0L && transition.count == 0L
                }
                assertEquals(current, fixture.queue.items[fixture.queue.position])
                assertEquals(1, fixture.queue.position)
                fixture.await("Reordered window did not finish preparation") {
                    fixture.player.mediaItemCount == 3
                }
            } finally {
                read.released.countDown()
            }
        }
    }
}
