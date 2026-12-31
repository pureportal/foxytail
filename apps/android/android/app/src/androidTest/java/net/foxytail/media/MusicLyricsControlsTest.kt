package net.foxytail.media

import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import java.io.File
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MusicLyricsControlsTest {
    @Test
    fun installedControlsSelectCancelAndDisplayActualTimedLyrics() = uiAutomator {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val origin = requireNotNull(InstrumentationRegistry.getArguments().getString("serverUrl"))
        openMusicAlbum(origin)
        clickMusicControl("Play album")
        val until = SystemClock.elapsedRealtime() + 30000
        var playing = false
        while (!playing && SystemClock.elapsedRealtime() < until) {
            instrumentation.runOnMainSync { playing = PlayerStore.player?.isPlaying == true }
            if (!playing) SystemClock.sleep(100)
        }
        assertTrue("Album audio did not start", playing)
        val device = UiDevice.getInstance(instrumentation)
        try {
            instrumentation.runOnMainSync {
                requireNotNull(PlayerStore.music).controls.pause()
                requireNotNull(PlayerStore.player).seekTo(0L)
            }
            device.pressBack()
            onElement(10000) { contentDescription == "Home" }
            onElement(10000) { contentDescription == "Queue" && className == "android.widget.Button" }.click()
            clickMusicControl("Sleep timer")
            onElement(10000) { contentDescription == "1 minute" }.click()
            onElement(10000) { contentDescription?.startsWith("Sleep timer, ") == true }
            instrumentation.runOnMainSync {
                assertEquals(1, requireNotNull(PlayerStore.music).playerSnapshot().getInt("sleep_minutes"))
            }
            onElement { contentDescription?.startsWith("Sleep timer, ") == true }.click()
            onElement(10000) { contentDescription == "Off" }.click()
            onElement(10000) { contentDescription == "Sleep timer" }
            instrumentation.runOnMainSync {
                assertEquals(0L, requireNotNull(PlayerStore.music).playerSnapshot().getLong("sleep_remaining_ms"))
            }
            clickMusicControl("Lyrics")
            onElement(10000) { textAsString() == "Opening verse" }
            val openingUntil = SystemClock.elapsedRealtime() + 5000
            while (device.findObject(By.text("Opening verse"))?.isSelected != true && SystemClock.elapsedRealtime() < openingUntil)
                SystemClock.sleep(100)
            assertTrue(requireNotNull(device.findObject(By.text("Opening verse"))).isSelected)
            instrumentation.runOnMainSync { requireNotNull(PlayerStore.player).seekTo(2500L) }
            onElement(10000) { textAsString() == "Second verse" }
            val cueUntil = SystemClock.elapsedRealtime() + 5000
            while (device.findObject(By.text("Second verse"))?.isSelected != true && SystemClock.elapsedRealtime() < cueUntil)
                SystemClock.sleep(100)
            assertTrue(requireNotNull(device.findObject(By.text("Second verse"))).isSelected)
            onElement { contentDescription == "Refresh lyrics" }.click()
            device.waitForIdle(2000)
            assertTrue(device.wait(Until.gone(By.desc("Lyrics, busy")), 10000))
            onElement(10000) { textAsString() == "Second verse" }
            onElement { isVisibleToUser && contentDescription == "Close lyrics" }.click()
            assertTrue(device.wait(Until.gone(By.desc("Close lyrics")), 10000))
            assertNotNull(onElement(10000) { contentDescription == "Lyrics" && className == "android.widget.Button" })
            clickMusicControl("Stop music")
            val stoppedUntil = SystemClock.elapsedRealtime() + 10000
            var stopped = false
            while (!stopped && SystemClock.elapsedRealtime() < stoppedUntil) {
                instrumentation.runOnMainSync { stopped = PlayerStore.player == null }
                if (!stopped) SystemClock.sleep(100)
            }
            assertTrue("Stop music did not release the player", stopped)
        } catch (error: Throwable) {
            val artifacts = requireNotNull(instrumentation.targetContext.getExternalFilesDir(null))
            device.dumpWindowHierarchy(File(artifacts, "music-controls-failure.xml"))
            device.takeScreenshot(File(artifacts, "music-controls-failure.png"))
            throw error
        } finally {
            var released: CompletableFuture<Void>? = null
            instrumentation.runOnMainSync { released = PlayerStore.stop() }
            requireNotNull(released).get(30, TimeUnit.SECONDS)
        }
    }
}
