package net.foxytail.media

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import androidx.test.uiautomator.onElement
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MovieCompletionTest {
    @Test
    fun finishedMoviesShowAsWatchedAfterThePlayerCloses() = uiAutomator {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val device = UiDevice.getInstance(instrumentation)
        val title = requireNotNull(InstrumentationRegistry.getArguments().getString("movieTitle"))
        val ended = File(requireNotNull(instrumentation.targetContext.getExternalFilesDir(null)), "playback-ended")
        try {
            ended.delete()
            openAcquisitionClient()
            acquisitionControl("Movies")
            activateNativeControl(revealNativeControl(title))
            onElement(10000) { contentDescription == "Back to movies" }
            activateNativeControl(revealNativeControl("Play movie"))
            val deadline = System.currentTimeMillis() + 120_000
            while (!ended.exists()) {
                assertTrue("The server never recorded the finished movie", System.currentTimeMillis() < deadline)
                device.waitForIdle(1000)
            }
            while (!device.wait(Until.hasObject(By.desc("Back to movies")), 3000)) device.pressBack()
            onElement(10000) { textAsString() == "Watched" && isVisibleToUser }
            revealNativeControl("Play movie")
            assertFalse("Resume was still offered", device.hasObject(By.desc("Resume movie")))
            acquisitionDiagnostics("movie-completion")
        } catch (error: Throwable) {
            try { acquisitionDiagnostics("movie-completion-failure") } catch (diagnosticError: Throwable) { error.addSuppressed(diagnosticError) }
            throw error
        }
    }
}
