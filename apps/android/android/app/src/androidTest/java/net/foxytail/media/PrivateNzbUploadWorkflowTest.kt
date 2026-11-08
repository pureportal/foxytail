package net.foxytail.media

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class PrivateNzbUploadWorkflowTest {
    @Test
    fun choosingAnNzbRelocksAndRequiresAnExplicitPrivateRequestAfterUnlock() = uiAutomator {
        val args = InstrumentationRegistry.getArguments()
        val title = requireNotNull(args.getString("requestTitle"))
        val filename = requireNotNull(args.getString("nzbName"))
        val pin = requireNotNull(args.getString("pin"))
        try {
            openAcquisitionClient()
            acquisitionControl("Downloads")
            acquisitionControl("Unlock protected libraries")
            onElement(10000) { contentDescription == "PIN" }.setText(pin)
            hideAcquisitionKeyboard()
            acquisitionControl("Unlock")
            onElement(10000) { contentDescription == "Hide protected libraries" }
            acquisitionControl("Request: $title")
            acquisitionOption("Request", title)
            acquisitionControl("Lock and choose NZB")
            chooseAcquisitionDocument(filename)
            onElement(15000) { contentDescription == "Switch server" }
            acquisitionText("Unlock to submit the NZB.")
            assertNull(onElementOrNull(250) { textAsString() == filename })
            assertNull(onElementOrNull(250) { contentDescription == "Hide protected libraries" })
            assertNull(onElementOrNull(250) { textAsString() == title || contentDescription?.contains(title) == true })
            acquisitionControl("Unlock protected libraries")
            onElement(10000) { contentDescription == "PIN" }.setText(pin)
            hideAcquisitionKeyboard()
            acquisitionControl("Unlock")
            onElement(10000) { contentDescription == "Hide protected libraries" }
            acquisitionText(filename)
            acquisitionControl("Request")
            acquisitionOption("Request", title)
            acquisitionControl("Submit NZB")
            acquisitionControl("Pause download")
            onElement(30000) { textAsString() == "Paused" }
            acquisitionControl("Hide protected libraries")
            onElement(10000) { contentDescription == "Unlock protected libraries" }
            assertNull(onElementOrNull(500) { textAsString() == title || contentDescription?.contains(title) == true })
            assertNull(onElementOrNull(250) { textAsString() == filename })
        } catch (error: Throwable) {
            acquisitionDiagnostics("private-nzb-upload-workflow-failure")
            throw error
        }
    }
}
