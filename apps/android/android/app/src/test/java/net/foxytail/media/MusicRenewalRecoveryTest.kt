package net.foxytail.media

import android.app.Application
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class MusicRenewalRecoveryTest {
    @Test
    fun anExpiredUpcomingTicketPreservesCurrentPlaybackAndCanBeReplaced() {
        MusicControllerFixture().use { fixture ->
            val controller = fixture.start()
            fixture.await("Initial window did not fill") { fixture.player.mediaItemCount == 3 }
            val current = fixture.player.currentMediaItem!!.mediaId
            val upcoming = fixture.player.getMediaItemAt(1).mediaId
            fixture.beforeApi = { chain ->
                if (chain.request().url.encodedPath == "/api/v1/playback/sessions/$upcoming/renew")
                    throw PlaybackApiError("playback_unavailable")
            }
            controller.renewTickets()
            fixture.await("Expired upcoming window was not removed") {
                fixture.player.mediaItemCount == 1
            }
            assertEquals(current, fixture.player.currentMediaItem!!.mediaId)
            assertTrue(controller.playerSnapshot().getBoolean("active"))
            assertTrue(fixture.player.playWhenReady)
            assertEquals(
                "playback_unavailable",
                controller.playerSnapshot().getString("error_code"),
            )
            fixture.beforeApi = {}
            controller.controls.seekToNext()
            fixture.await("Explicit next did not prepare a replacement ticket") {
                controller.snapshot().getJSONObject("queue").getInt("position") == 1 &&
                    fixture.player.currentMediaItem?.mediaId !in setOf(current, upcoming) &&
                    fixture.player.mediaItemCount == 3
            }
            assertTrue(controller.playerSnapshot().isNull("error_code"))
            assertTrue(fixture.player.playWhenReady)
        }
    }

    @Test
    fun aFailedCurrentTicketStopsPlaybackAndClosesItsWindow() {
        MusicControllerFixture().use { fixture ->
            val controller = fixture.start()
            fixture.await("Initial window did not fill") { fixture.player.mediaItemCount == 3 }
            val current = fixture.player.currentMediaItem!!.mediaId
            fixture.beforeApi = { chain ->
                if (chain.request().url.encodedPath == "/api/v1/playback/sessions/$current/renew")
                    throw PlaybackApiError("playback_unavailable")
            }
            controller.renewTickets()
            fixture.await("Current-ticket failure did not stop the controller") {
                !controller.playerSnapshot().getBoolean("active") && fixture.sessionItems.isEmpty()
            }
            assertEquals(0, fixture.player.mediaItemCount)
            assertEquals(
                "playback_unavailable",
                controller.playerSnapshot().getString("error_code"),
            )
        }
    }

    @Test
    fun anExpiredPreviousTicketDoesNotRemoveCurrentOrUpcomingTracks() {
        MusicControllerFixture().use { fixture ->
            val controller = fixture.start()
            fixture.await("Initial window did not fill") { fixture.player.mediaItemCount == 3 }
            val previous = fixture.player.currentMediaItem!!.mediaId
            controller.controls.seekToNext()
            fixture.await("Next window did not fill") { fixture.player.mediaItemCount == 4 }
            val current = fixture.player.currentMediaItem!!.mediaId
            fixture.beforeApi = { chain ->
                if (chain.request().url.encodedPath == "/api/v1/playback/sessions/$previous/renew")
                    throw PlaybackApiError("playback_unavailable")
            }
            controller.renewTickets()
            fixture.await("Expired previous track was not retired") {
                fixture.player.mediaItemCount == 3
            }
            assertEquals(current, fixture.player.currentMediaItem!!.mediaId)
            assertTrue(controller.playerSnapshot().getBoolean("active"))
            assertTrue(controller.playerSnapshot().isNull("error_code"))
        }
    }

    @Test
    fun identityFailureCannotBeTreatedAsAnUpcomingTicketFailure() {
        MusicControllerFixture().use { fixture ->
            val controller = fixture.start()
            fixture.await("Initial window did not fill") { fixture.player.mediaItemCount == 3 }
            fixture.beforeApi = { chain ->
                if (chain.request().url.encodedPath == "/api/v1/auth/me")
                    throw PlaybackApiError("playback_session_changed")
            }
            controller.renewTickets()
            fixture.await("Identity failure left playback active") {
                !controller.playerSnapshot().getBoolean("active") && fixture.sessionItems.isEmpty()
            }
            assertEquals(
                "playback_session_changed",
                controller.playerSnapshot().getString("error_code"),
            )
        }
    }
}
