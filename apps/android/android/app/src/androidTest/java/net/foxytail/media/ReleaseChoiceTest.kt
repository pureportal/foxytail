package net.foxytail.media

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.onElement
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ReleaseChoiceTest {
    @Test
    fun ownersSearchTheirOwnWordsAndDownloadBelowTheMinimum() = uiAutomator {
        val arguments = InstrumentationRegistry.getArguments()
        val title = requireNotNull(arguments.getString("requestTitle"))
        val release = requireNotNull(arguments.getString("releaseTitle"))
        val query = requireNotNull(arguments.getString("searchQuery"))
        try {
            openAcquisitionClient()
            acquisitionControl("Requests")
            acquisitionText(title)
            acquisitionControl("Choose release")
            onElement(10000) { contentDescription == "Search for" && className == "android.widget.EditText" }.setText(query)
            hideAcquisitionKeyboard()
            acquisitionControl("Resolution: As wanted")
            acquisitionOption("Resolution", "1080p")
            acquisitionControl("Search releases")
            acquisitionText(release)
            acquisitionControl("Select release")
            onElement(10000) { textAsString()?.contains("Below the lowest accepted quality") == true }
            acquisitionControl("Confirm release identity")
            acquisitionControl("Download anyway")
            acquisitionDiagnostics("release-choice")
        } catch (error: Throwable) {
            try { acquisitionDiagnostics("release-choice-failure") } catch (diagnosticError: Throwable) { error.addSuppressed(diagnosticError) }
            throw error
        }
    }
}
