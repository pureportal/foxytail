package net.foxytail.media

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiScrollable
import androidx.test.uiautomator.UiSelector
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class NzbUploadWorkflowTest {
    @Test
    fun documentSelectionCancelsSafelyAndControlsARealSubmittedNzb() = uiAutomator {
        val args = InstrumentationRegistry.getArguments()
        val title = requireNotNull(args.getString("requestTitle"))
        val filename = requireNotNull(args.getString("nzbName"))
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        try {
            openAcquisitionClient()
            createAlbumRequest(title)
            acquisitionControl("Downloads")
            acquisitionControl("Choose NZB")
            onElement(15000) { packageName == "com.google.android.documentsui" }
            device.pressBack()
            onElement(15000) { contentDescription == "Choose NZB" && isEnabled }
            UiScrollable(UiSelector().scrollable(true)).scrollIntoView(UiSelector().description("Submit NZB"))
            onElement(10000) { contentDescription == "Submit NZB" && !isEnabled }
            acquisitionControl("Choose NZB")
            chooseAcquisitionDocument(filename)
            onElement(15000) { contentDescription == "Switch server" }
            acquisitionText(filename)
            acquisitionControl("Submit NZB")
            acquisitionControl("Pause download")
            onElement(30000) { textAsString() == "Paused" }
            acquisitionControl("Resume download")
            acquisitionControl("Cancel download")
            onElement(10000) { textAsString().equals("Cancel download", ignoreCase = true) && className == "android.widget.Button" }.click()
            acquisitionText("Deleted")
            UiScrollable(UiSelector().scrollable(true)).scrollToBeginning(20)
        } catch (error: Throwable) {
            acquisitionDiagnostics("nzb-upload-workflow-failure")
            throw error
        }
    }
}
