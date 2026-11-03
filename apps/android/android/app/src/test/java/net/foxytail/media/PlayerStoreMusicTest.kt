package net.foxytail.media

import android.app.Application
import java.util.concurrent.TimeUnit
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class PlayerStoreMusicTest {
    @Test
    fun repeatedStopsSharePendingMusicCleanupAfterTheEngineIsReleased() {
        MusicControllerFixture().use { fixture ->
            val preparation = MusicRequestBarrier()
            val cleanup = MusicRequestBarrier()
            fixture.beforeApi = { chain ->
                if (chain.request().url.encodedPath == "/api/v1/items/${fixture.items[1]}")
                    preparation.block(chain)
                if (chain.request().method == "DELETE") cleanup.block(chain)
            }
            try {
                val first = fixture.sessions.prepare(fixture.queue, 0)
                PlayerStore.loadMusic(
                    RuntimeEnvironment.getApplication(),
                    fixture.api,
                    fixture.sessions,
                    fixture.queue,
                    first,
                    false,
                )
                fixture.await("Upcoming preparation did not begin") {
                    preparation.entered.count == 0L
                }
                val stopped = PlayerStore.stop()
                fixture.await("Session cleanup did not begin") { cleanup.entered.count == 0L }
                assertNull(PlayerStore.player)
                val repeated = PlayerStore.stop()
                assertFalse(stopped.isDone)
                assertFalse(repeated.isDone)
                cleanup.released.countDown()
                fixture.await("Repeated stop omitted the original cleanup") {
                    stopped.isDone && repeated.isDone
                }
                stopped.get(1, TimeUnit.SECONDS)
                repeated.get(1, TimeUnit.SECONDS)
                assertEquals(0L, preparation.cancelled.count)
                assertTrue(fixture.sessionItems.isEmpty())
            } finally {
                preparation.released.countDown()
                cleanup.released.countDown()
                PlayerStore.stop().get(5, TimeUnit.SECONDS)
            }
        }
    }
}
