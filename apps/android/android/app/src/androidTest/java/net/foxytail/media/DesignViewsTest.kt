package net.foxytail.media

import android.graphics.Rect
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DesignViewsTest {
    @Test
    fun connectedViewsDetailsAndDialogRemainUsable() = uiAutomator {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val device = UiDevice.getInstance(instrumentation)
        try {
            openAcquisitionClient()
            val destinations = listOf("Library", "Movies", "Collections", "Requests", "Downloads", "Series", "Music", "Settings")
            for (destination in destinations) {
                acquisitionControl(destination)
                val selected = requireNotNull(device.wait(Until.findObject(By.desc(destination).selected(true)), 10000))
                assertTrue("$destination extends outside the screen", Rect(0, 0, device.displayWidth, device.displayHeight).contains(selected.visibleBounds))
            }
            acquisitionControl("Movies")
            val movie = revealNativeControl("Synthetic Movie")
            onElement(10000) { textAsString() == "Synthetic Movie" && isVisibleToUser }
            acquisitionDiagnostics("design-movie-grid")
            activateNativeControl(movie)
            onElement(10000) { contentDescription == "Back to movies" }
            revealNativeControl("Play movie")
            acquisitionDiagnostics("design-movie-detail")
            acquisitionControl("Back to movies", upward = true)
            acquisitionControl("Review movie matches")
            onElement(10000) { contentDescription == "Back to movies" }
            acquisitionControl("Back to movies", upward = true)
            onElement(10000) { contentDescription == "Search movies" }
            acquisitionControl("Series")
            val series = revealNativeControl("Synthetic Series, 4/4 episodes")
            acquisitionDiagnostics("design-series-grid")
            activateNativeControl(series)
            onElement(10000) { contentDescription == "Back to series" }
            revealNativeControl("Play next")
            acquisitionDiagnostics("design-series-detail")
            acquisitionControl("Music")
            val album = revealNativeControl("Open album, Test Album")
            assertTrue("Album card did not use the responsive grid", album.visibleBounds.width() < device.displayWidth * 0.75)
            acquisitionDiagnostics("design-album-grid")
            activateNativeControl(album)
            revealNativeControl("Play album")
            acquisitionDiagnostics("design-album-detail")
            clickMusicControl("Artwork")
            onElement(10000) { contentDescription == "Artwork source: Local" }
            acquisitionDiagnostics("design-artwork-dialog")
            device.pressBack()
            revealNativeControl("Play album")
        } catch (error: Throwable) {
            acquisitionDiagnostics("design-views-failure")
            throw error
        }
    }
}
