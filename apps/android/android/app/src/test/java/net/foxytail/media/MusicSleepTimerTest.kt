package net.foxytail.media

import android.app.Application
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.exoplayer.ExoPlayer
import java.time.Duration
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowSystemClock

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class MusicSleepTimerTest {
    @Test
    fun deadlinePausesTheNativePlayerOnceAcrossQueueTransitions() {
        val player = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
        val timer = MusicSleepTimer { player.pause() }
        try {
            player.setMediaItem(MediaItem.fromUri("https://media.test/first"))
            player.playWhenReady = true
            timer.setMinutes(1)
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(30))
            player.setMediaItem(MediaItem.fromUri("https://media.test/second"))
            assertEquals(30000L, timer.remainingMillis())
            assertTrue(player.playWhenReady)
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(30))
            assertFalse(player.playWhenReady)
            assertEquals(1L, timer.pauseGeneration)
            assertEquals(0, timer.minutes)
            player.playWhenReady = true
            timer.check()
            assertTrue(player.playWhenReady)
        } finally {
            timer.clear()
            player.release()
        }
    }

    @Test
    fun elapsedDeadlineSurvivesDelayedHandlerDeliveryAndInvalidatesPendingResume() {
        var pauses = 0
        val timer = MusicSleepTimer { pauses++ }
        try {
            timer.setMinutes(1)
            val capturedGeneration = timer.pauseGeneration
            ShadowSystemClock.advanceBy(Duration.ofSeconds(65))
            assertEquals(0L, timer.remainingMillis())
            assertEquals(1, pauses)
            assertTrue(timer.pauseGeneration != capturedGeneration)
            shadowOf(Looper.getMainLooper()).idle()
            assertEquals(1, pauses)
        } finally {
            timer.clear()
        }
    }

    @Test
    fun replacingDisablingAndClosingRetireOlderDeadlines() {
        var pauses = 0
        val timer = MusicSleepTimer { pauses++ }
        try {
            timer.setMinutes(1)
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(30))
            timer.setMinutes(5)
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(40))
            assertEquals(260000L, timer.remainingMillis())
            assertEquals(0, pauses)
            timer.setMinutes(0)
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMinutes(10))
            assertEquals(0, pauses)
            timer.setMinutes(1)
            timer.clear()
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMinutes(2))
            assertEquals(0, pauses)
            for (invalid in listOf(-1, 181)) {
                var rejected = false
                try { timer.setMinutes(invalid) } catch (_: IllegalArgumentException) { rejected = true }
                assertTrue(rejected)
            }
        } finally {
            timer.clear()
        }
    }
}
