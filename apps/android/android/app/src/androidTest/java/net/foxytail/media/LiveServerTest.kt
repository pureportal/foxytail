package net.foxytail.media

import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.uiAutomator
import androidx.test.uiautomator.textAsString
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.assertNull
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class LiveServerTest {
    @Test
    fun pairsOverVerifiedTlsAndPlaysActualMusic() = uiAutomator {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val origin = requireNotNull(InstrumentationRegistry.getArguments().getString("serverUrl"))
        require(serverAddress(origin).toString().removeSuffix("/") == origin)
        startActivity(MainActivity::class.java)
        onElement(30_000) { contentDescription == "Server URL" }
        onElement { className == "android.widget.EditText" }.setText(origin)
        onElement { contentDescription == "Connect" }.click()
        onElement(30_000) { textAsString() == "Synthetic Movie" }
        assertNull(onElementOrNull(1000) { textAsString() == "Private Fixture" })
        onElement { contentDescription == "Music" }.click()
        onElement(30_000) { textAsString() == "Synthetic Track" }
        assertFalse("Music screen did not settle", waitForStableInActiveWindow().isTimeout)
        onElement { contentDescription == "Play" }.click()
        val deadline = SystemClock.elapsedRealtime() + 30_000
        var played = false
        while (!played && SystemClock.elapsedRealtime() < deadline) {
            instrumentation.runOnMainSync {
                val player = PlayerStore.player
                played = player != null && player.currentPosition > 100 && player.duration > 0
                if (played) {
                    assertFalse(PlayerStore.sensitive)
                    val source = player?.currentMediaItem?.localConfiguration?.uri?.toString()
                    assertTrue(source?.startsWith("$origin/api/v1/playback/sessions/") == true)
                    assertEquals(PlaybackAddress(origin, requireNotNull(source)).sessionId, PlayerStore.sessionId)
                    val snapshot = playbackSnapshot(requireNotNull(PlayerStore.sessionId), requireNotNull(player))
                    assertTrue(snapshot.getDouble("position") > 0.1)
                    assertTrue(snapshot.getDouble("duration") > 0)
                    assertEquals("ready", snapshot.getString("state"))
                    assertTrue(snapshot.isNull("error_code"))
                }
            }
            if (!played) SystemClock.sleep(100)
        }
        assertTrue("Media3 did not advance through the audio fixture", played)
        instrumentation.runOnMainSync { PlayerStore.stop(); assertNull(PlayerStore.sessionId) }
    }
}
