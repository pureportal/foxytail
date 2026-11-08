package net.foxytail.media

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import androidx.test.uiautomator.uiAutomator
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class BooksTest {
    @Test
    fun booksAreBrowsedAndReadAsPagesPdfAndText() = uiAutomator {
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        fun open(prefix: String) {
            val poster = requireNotNull(device.wait(Until.findObject(By.descStartsWith(prefix)), 20000)) { "$prefix is missing" }
            poster.click()
        }
        try {
            openAcquisitionClient()
            acquisitionControl("Books")
            assertTrue(device.wait(Until.hasObject(By.desc("Search books")), 15000))
            acquisitionDiagnostics("books-library")
            acquisitionControl("Manga")
            open("Tetsuo")
            acquisitionControl("Read")
            assertTrue("The first manga page did not open", device.wait(Until.hasObject(By.desc("Page 1")), 20000))
            assertTrue(device.wait(Until.hasObject(By.textContains("Page 1 of 5")), 20000))
            acquisitionDiagnostics("books-manga")
            acquisitionControl("Next")
            assertTrue("Next did not advance the manga", device.wait(Until.hasObject(By.textContains("Page 2 of 5")), 15000))
            acquisitionControl("Close")
            assertTrue(device.wait(Until.hasObject(By.descStartsWith("Continue")), 15000))
            acquisitionControl("Back to books", upward = true)
            acquisitionControl("All", upward = true)
            acquisitionControl("The Field Guide, Ada Example")
            acquisitionControl("Read")
            assertTrue("The PDF did not render", device.wait(Until.hasObject(By.textContains("Page 1 of 3")), 30000))
            acquisitionDiagnostics("books-pdf")
            acquisitionControl("Close")
            acquisitionControl("Back to books", upward = true)
            acquisitionControl("Dune, Frank Herbert — Dune Chronicles · Vol. 1")
            acquisitionControl("Read")
            assertTrue("The EPUB text did not render", device.wait(Until.hasObject(By.textStartsWith("Chapter 1, paragraph 1.")), 30000))
            acquisitionControl("Larger text")
            acquisitionDiagnostics("books-text")
            acquisitionControl("Close")
            acquisitionDiagnostics("books-detail")
        } catch (error: Throwable) {
            acquisitionDiagnostics("books-failure")
            throw error
        }
    }
}
