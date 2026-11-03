package net.foxytail.media

import androidx.test.ext.junit.runners.AndroidJUnit4
import android.os.Bundle
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiScrollable
import androidx.test.uiautomator.UiSelector
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class VideoImportReviewTest {
    private fun phase(name: String) {
        InstrumentationRegistry.getInstrumentation().sendStatus(2, Bundle().apply { putString("foxytail_phase", name) })
    }

    @Test
    fun reviewedVideoRetainsExplicitFileAndEpisodeSelections() = uiAutomator {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val arguments = InstrumentationRegistry.getArguments()
        val title = requireNotNull(arguments.getString("requestTitle"))
        val library = requireNotNull(arguments.getString("libraryName"))
        val numbering = requireNotNull(arguments.getString("numbering"))
        val device = UiDevice.getInstance(instrumentation)
        try {
            phase("Open import review")
            openAcquisitionClient()
            acquisitionControl("Library")
            acquisitionControl("Downloads")
            acquisitionControl("Review import")
            UiScrollable(UiSelector().scrollable(true)).scrollToBeginning(20)
            onElement(30000) { isVisibleToUser && textAsString() == title }
            device.pressBack()
            acquisitionControl("Review import")
            acquisitionText(library)
            phase("Edit file mapping")
            if (numbering != "none") {
                acquisitionControl("Requested episodes")
                acquisitionText(if (numbering == "season") "Season 1, Episode 1: First episode" else "Episode 21: First episode")
                acquisitionControl("Files")
                if (numbering == "season") {
                    revealNativeControl("Review.mp4 season")
                    onElement(10000) { isVisibleToUser && contentDescription == "Review.mp4 season" }.setText("1")
                    hideAcquisitionKeyboard()
                }
                val label = "Review.mp4 episodes"
                revealNativeControl(label)
                onElement(10000) { isVisibleToUser && contentDescription == label }.setText(if (numbering == "season") "1, 2" else "21, 22")
                hideAcquisitionKeyboard()
            }
            acquisitionText("Review.en.srt")
            phase("Confirm identity")
            acquisitionControl("Confirm identity and coverage")
            phase("Clear file selection")
            acquisitionControl("Review.mp4", upward = true)
            revealNativeControl("Confirm identity and coverage")
            onElement(10000) { isVisibleToUser && contentDescription == "Confirm identity and coverage" && !isChecked }
            onElement(10000) { isVisibleToUser && contentDescription == "Confirm import" && !isEnabled }
            phase("Restore file selection")
            acquisitionControl("Review.mp4", upward = true)
            acquisitionControl("Confirm identity and coverage")
            phase("Confirm import")
            acquisitionControl("Confirm import")
            acquisitionText("Available")
            phase("Imported file available")
        } catch (error: Throwable) {
            acquisitionDiagnostics("video-import-review-failure")
            throw error
        }
    }
}
