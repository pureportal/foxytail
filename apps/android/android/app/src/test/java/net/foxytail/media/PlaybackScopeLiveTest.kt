package net.foxytail.media

import android.app.Application
import java.util.UUID
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class PlaybackScopeLiveTest {
    @Test
    fun nativeRequestsBindTheirPermissionVersionAndRejectStaleScope() {
        assumeTrue(System.getenv("FOXYTAIL_NATIVE_TEST_ORIGIN") != null)
        val origin = requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_ORIGIN"))
        val authorization = "Bearer ${requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_TOKEN"))}"
        val profile = requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_PROFILE"))
        val session = requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_SESSION"))
        val permissions = requireNotNull(System.getenv("FOXYTAIL_NATIVE_TEST_PERMISSIONS"))
        val current = PlaybackApi(origin, authorization, profile, session, permissions)
        current.verify()
        assertEquals(permissions, current.request("/api/v1/auth/me").getString("permissions_version"))
        val stale = PlaybackApi(origin, authorization, profile, session, UUID.randomUUID().toString())
        assertEquals("playback_conflict", assertThrows(PlaybackApiError::class.java) { stale.verify() }.code)
        assertEquals("playback_conflict", assertThrows(PlaybackApiError::class.java) { stale.request("/api/v1/items") }.code)
        assertThrows(IllegalArgumentException::class.java) {
            PlaybackApi(origin, authorization, profile, session, "invalid")
        }
        current.verify()
    }
}
