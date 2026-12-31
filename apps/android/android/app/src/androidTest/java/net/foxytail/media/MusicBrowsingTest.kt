package net.foxytail.media

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.Configurator
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiScrollable
import androidx.test.uiautomator.UiSelector
import androidx.test.uiautomator.activeWindow
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import androidx.test.uiautomator.waitForStable
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MusicBrowsingTest {
    @Test
    fun actualAlbumPagesKeepNativeRowsWindowed() = browse("Albums", "Window Album 259", "Window Album ")

    @Test
    fun actualArtistPagesKeepNativeRowsWindowed() = browse("Artists", "Window Artist 259", "Window Artist ")

    @Test
    fun actualTrackPagesKeepNativeRowsWindowed() = browse("Tracks", "Window Track 259", "Window Track ")

    @Test
    fun actualPlaylistsKeepNativeRowsWindowed() = browse("Playlists", "Window Playlist 259", "Window Playlist ")

    @Test
    fun actualPlaylistTracksKeepNativeRowsWindowedAndLeaveTheQueueEmpty() = browse("Playlist tracks", "Window Track 259", "Window Track ")

    private fun UiAutomatorTestScope.openTab(tab: String) {
        if (onElementOrNull(2000) { isVisibleToUser && className == "android.widget.Button" && contentDescription == tab } == null)
            UiScrollable(UiSelector().className("android.widget.HorizontalScrollView")).setAsHorizontalList().scrollForward()
        onElement { isVisibleToUser && className == "android.widget.Button" && contentDescription == tab }.click()
    }

    private fun browse(collection: String, last: String, prefix: String) = uiAutomator {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val origin = requireNotNull(InstrumentationRegistry.getArguments().getString("serverUrl"))
        val device = UiDevice.getInstance(instrumentation)
        Configurator.getInstance().waitForIdleTimeout = 0
        val list = MusicBrowsingUi()
        try {
            openMusicAlbum(origin)
            clickMusicControl("Back to albums")
            val tab = if (collection == "Playlist tracks") "Playlists" else collection
            if (tab != "Albums") {
                openTab(tab)
                if (tab == "Tracks") onElement(30000) { textAsString()?.startsWith("Window Track ") == true }
                if (tab == "Playlists") onElement(30000) { contentDescription == "Create playlist" }
            }
            if (collection == "Playlist tracks") {
                device.activeWindow().waitForStable()
                onElement(10000) { isVisibleToUser && isEnabled && contentDescription == "Window All Tracks" }.click()
                onElement(30000) { contentDescription == "Play playlist" }
            }
            list.reach(last)
            list.expectWindow(prefix)
            if (collection == "Playlist tracks") {
                onElement { className == "android.widget.Button" && contentDescription == "Queue" }.click()
                onElement(10000) { textAsString() == "Your queue is empty" }
                assertEquals(0, list.mounted("Window Track "))
            }
        } catch (error: Throwable) {
            val root = requireNotNull(instrumentation.targetContext.getExternalFilesDir(null))
            device.dumpWindowHierarchy(File(root, "music-browsing-failure.xml"))
            device.takeScreenshot(File(root, "music-browsing-failure.png"))
            throw error
        } finally {
            instrumentation.runOnMainSync { PlayerStore.stop() }
        }
    }
}
