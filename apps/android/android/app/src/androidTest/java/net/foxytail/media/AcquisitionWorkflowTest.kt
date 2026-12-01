package net.foxytail.media

import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiScrollable
import androidx.test.uiautomator.UiSelector
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class AcquisitionWorkflowTest {
    @Test
    fun reviewedReleaseDownloadsFromNntpImportsConfirmedMediaAndPlays() = uiAutomator {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val title = requireNotNull(InstrumentationRegistry.getArguments().getString("requestTitle"))
        val library = requireNotNull(InstrumentationRegistry.getArguments().getString("libraryName"))
        val device = UiDevice.getInstance(instrumentation)
        try {
            openAcquisitionClient()
            createProviderAlbumRequest(title)
            acquisitionControl("Choose release")
            acquisitionControl("Format: Any")
            acquisitionOption("Format", "FLAC")
            UiScrollable(UiSelector().scrollable(true)).scrollIntoView(UiSelector().description("Preferred groups"))
            onElement(10000) { contentDescription == "Preferred groups" && className == "android.widget.EditText" }.setText("TEST")
            hideAcquisitionKeyboard()
            acquisitionControl("Search schedule")
            onElement(10000) { contentDescription == "Repeat search" }
            device.pressBack()
            onElement(10000) { contentDescription == "Close release review" }
            acquisitionControl("Search schedule")
            acquisitionControl("Repeat search")
            onElement(10000) { contentDescription == "Repeat search" && isChecked }
            UiScrollable(UiSelector().scrollable(true)).scrollIntoView(UiSelector().description("Interval (minutes)"))
            onElement(10000) { isVisibleToUser && contentDescription == "Interval (minutes)" }.setText("5")
            hideAcquisitionKeyboard()
            acquisitionControl("Save search schedule")
            onElement(15000) { contentDescription == "Close release review" }
            device.pressBack()
            acquisitionControl("Choose release")
            acquisitionControl("Format: FLAC")
            onElement(10000) { contentDescription == "Close format" }.click()
            UiScrollable(UiSelector().scrollable(true)).scrollIntoView(UiSelector().description("Preferred groups"))
            onElement(10000) { contentDescription == "Preferred groups" && textAsString() == "TEST" }
            acquisitionControl("Search schedule")
            onElement(10000) { isVisibleToUser && contentDescription == "Interval (minutes)" && textAsString() == "5" }
            acquisitionControl("Repeat search")
            acquisitionControl("Save search schedule")
            acquisitionControl("Search releases")
            acquisitionControl("Select release")
            onElement(10000) { contentDescription == "Back to releases" }
            UiScrollable(UiSelector().scrollable(true)).scrollIntoView(UiSelector().descriptionStartsWith("Import library:"))
            onElement(10000) { isVisibleToUser && contentDescription?.startsWith("Import library:") == true }.click()
            acquisitionOption("Import library", library)
            acquisitionControl("Confirm release identity")
            acquisitionControl("Download release")
            acquisitionControl("Downloads")
            acquisitionControl("Review import")
            onElement(30000) { textAsString() == "Downloaded fixture" }
            acquisitionControl("Import library")
            acquisitionOption("Import library", library)
            acquisitionControl("Confirm identity and coverage")
            acquisitionControl("Confirm import")
            acquisitionText("Available")
            acquisitionControl("Requests")
            acquisitionControl("Open album")
            acquisitionControl("Play album")
            val deadline = SystemClock.elapsedRealtime() + 30000
            var playing = false
            while (!playing && SystemClock.elapsedRealtime() < deadline) {
                instrumentation.runOnMainSync { playing = PlayerStore.player?.isPlaying == true }
                if (!playing) SystemClock.sleep(50)
            }
            assertTrue("Imported audio did not play", playing)
        } catch (error: Throwable) {
            acquisitionDiagnostics("acquisition-workflow-failure")
            throw error
        } finally { instrumentation.runOnMainSync { PlayerStore.stop() } }
    }
}
