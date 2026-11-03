package net.foxytail.media

import android.app.Application
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import java.lang.reflect.Proxy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class PlaybackSnapshotTest {
    private fun player(state: Int, duration: Long, error: PlaybackException? = null): Player = Proxy.newProxyInstance(Player::class.java.classLoader, arrayOf(Player::class.java)) { _, method, _ ->
        when (method.name) {
            "getPlaybackState" -> state
            "getDuration" -> duration
            "getCurrentPosition" -> 1500L
            "getBufferedPosition" -> 4000L
            "isPlaying" -> state == Player.STATE_READY
            "getPlayerError" -> error
            else -> throw IllegalArgumentException(method.name)
        }
    } as Player

    @Test
    fun reportsSecondsAndRealBufferingAndCompletionStates() {
        val ready = playbackSnapshot("session", player(Player.STATE_READY, 10000))
        assertEquals(1.5, ready.getDouble("position"), 0.0)
        assertEquals(10.0, ready.getDouble("duration"), 0.0)
        assertEquals(4.0, ready.getDouble("buffered_position"), 0.0)
        assertTrue(ready.getBoolean("playing"))
        assertEquals("ended", playbackSnapshot("session", player(Player.STATE_ENDED, 10000)).getString("state"))
        val buffering = playbackSnapshot("session", player(Player.STATE_BUFFERING, C.TIME_UNSET))
        assertEquals("buffering", buffering.getString("state"))
        assertTrue(buffering.isNull("duration"))
    }

    @Test
    fun errorsExposeCodesWithoutProviderMessagesTitlesOrTickets() {
        val error = PlaybackException("Private title https://media.example?ticket=secret", null, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED)
        val snapshot = playbackSnapshot("session", player(Player.STATE_IDLE, C.TIME_UNSET, error))
        assertEquals("ERROR_CODE_IO_NETWORK_CONNECTION_FAILED", snapshot.getString("error_code"))
        assertFalse(snapshot.toString().contains("secret"))
        assertFalse(snapshot.toString().contains("Private title"))
    }
}
