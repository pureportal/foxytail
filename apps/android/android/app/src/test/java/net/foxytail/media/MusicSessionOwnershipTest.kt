package net.foxytail.media

import android.app.Application
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import okhttp3.ResponseBody
import okio.Buffer
import okio.ForwardingSource
import okio.buffer
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class MusicSessionOwnershipTest {
    @Test
    fun cancellationAtTheEndOfACreateReplyStillRetainsItsIdentifierForCleanup() {
        MusicControllerFixture().use { fixture ->
            val scope = PlaybackRequestScope()
            fixture.responseBody = { route, text ->
                object : ResponseBody() {
                    private val bytes =
                        object : ForwardingSource(Buffer().writeUtf8(text)) {
                                override fun read(sink: Buffer, byteCount: Long): Long {
                                    val count = super.read(sink, byteCount)
                                    if (count == -1L && route == "/api/v1/playback/sessions")
                                        scope.cancel()
                                    return count
                                }
                            }
                            .buffer()

                    override fun contentType() = null

                    override fun contentLength() = -1L

                    override fun source() = bytes
                }
            }
            val error =
                assertThrows(PlaybackApiError::class.java) {
                    fixture.sessions.prepare(fixture.queue, 0, scope)
                }
            assertEquals("playback_stopped", error.code)
            assertEquals(listOf(fixture.items[0]), fixture.createdItems.toList())
            assertEquals(1, fixture.cancelled.size)
            assertTrue(fixture.sessionItems.isEmpty())
        }
    }

    @Test
    fun failedCancellationRemainsOwnedAndCleanupAttemptsEverySession() {
        MusicControllerFixture().use { fixture ->
            val first = fixture.sessions.prepare(fixture.queue, 0)
            val second = fixture.sessions.prepare(fixture.queue, 1)
            val attempted = mutableListOf<String>()
            fixture.beforeApi = { chain ->
                if (chain.request().method == "DELETE") {
                    attempted.add(chain.request().url.pathSegments.last())
                    throw IOException("Fixture cancellation outage")
                }
            }
            assertFalse(fixture.sessions.cancel(first.sessionId))
            assertFalse(fixture.sessions.close())
            assertEquals(setOf(first.sessionId, second.sessionId), attempted.toSet())
            assertEquals(2, fixture.sessionItems.size)
            fixture.beforeApi = {}
            assertTrue(fixture.sessions.close())
            assertTrue(fixture.sessionItems.isEmpty())
        }
    }

    @Test
    fun retiringASessionCannotRaceItsRenewalOrRenewItAgain() {
        MusicControllerFixture().use { fixture ->
            val first = fixture.sessions.prepare(fixture.queue, 0)
            val barrier = MusicRequestBarrier()
            var renewals = 0
            fixture.beforeApi = { chain ->
                if (chain.request().url.encodedPath.endsWith("/renew")) {
                    renewals++
                    barrier.block(chain)
                }
            }
            val work = Executors.newFixedThreadPool(2)
            try {
                val renewal = work.submit { fixture.sessions.renew() }
                assertTrue(barrier.entered.await(5, TimeUnit.SECONDS))
                val retirement = work.submit<Boolean> { fixture.sessions.cancel(first.sessionId) }
                barrier.released.countDown()
                renewal.get(2, TimeUnit.SECONDS)
                assertTrue(retirement.get(2, TimeUnit.SECONDS))
                fixture.sessions.renew()
                assertEquals(1, renewals)
            } finally {
                barrier.released.countDown()
                work.shutdownNow()
            }
        }
    }
}
