package net.foxytail.media

import android.content.pm.PackageManager
import android.os.SystemClock
import android.view.KeyEvent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import androidx.test.uiautomator.activeWindow
import androidx.test.uiautomator.onElement
import androidx.test.uiautomator.onElementOrNull
import androidx.test.uiautomator.uiAutomator
import androidx.test.uiautomator.waitForStable
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ContextMenuTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val device = UiDevice.getInstance(instrumentation)
    private val television = instrumentation.targetContext.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)

    private fun holdSelect() {
        val automation = instrumentation.uiAutomation
        val pressed = SystemClock.uptimeMillis()
        fun send(action: Int, repeat: Int, flags: Int = 0) {
            val event = KeyEvent(pressed, SystemClock.uptimeMillis(), action, KeyEvent.KEYCODE_DPAD_CENTER, repeat, 0, -1, 0, flags)
            check(automation.injectInputEvent(event, true)) { "The remote key was not delivered" }
        }
        send(KeyEvent.ACTION_DOWN, 0)
        SystemClock.sleep(500)
        for (repeat in 1..8) {
            send(KeyEvent.ACTION_DOWN, repeat, if (repeat == 1) KeyEvent.FLAG_LONG_PRESS else 0)
            SystemClock.sleep(50)
        }
        send(KeyEvent.ACTION_UP, 0)
    }

    private fun UiAutomatorTestScope.openMenu(title: String) {
        onElement(60000) { contentDescription?.startsWith(title) == true && (television || isVisibleToUser) }
        device.activeWindow().waitForStable()
        val poster = onElement(10000) { contentDescription?.startsWith(title) == true && (television || isVisibleToUser) }
        if (television) {
            focusTelevisionControl(poster)
            holdSelect()
        } else {
            poster.longClick()
        }
        onElement(10000) { isVisibleToUser && contentDescription == "Details" }
        device.activeWindow().waitForStable()
    }

    private fun UiAutomatorTestScope.menuEntries(candidates: List<String>): List<String> =
        candidates.filter { label -> onElementOrNull(300) { isVisibleToUser && contentDescription == label } != null }

    @Test
    fun posterLongPressOffersTitleActionsOnly() = uiAutomator {
        val title = requireNotNull(InstrumentationRegistry.getArguments().getString("movieTitle"))
        val candidates = listOf(
            "Play", "Details", "Add to favorites", "Remove from favorites", "Mark as watched", "Mark as unwatched",
            "Add to watchlist", "Remove from watchlist", "Change artwork", "Edit metadata", "Delete files",
            "Scan library", "Library settings", "Manage libraries",
        )
        try {
            openAcquisitionClient()
            acquisitionControl("Movies")
            openMenu(title)
            val administration = if (television) emptyList() else listOf("Change artwork", "Delete files")
            assertEquals(
                listOf("Play", "Details", "Add to favorites", "Mark as watched", "Add to watchlist") + administration,
                menuEntries(candidates),
            )
            acquisitionDiagnostics("context-menu-movie")
            activateNativeControl(revealNativeControl("Add to watchlist"))
            check(device.wait(Until.gone(By.desc("Add to watchlist")), 10000)) { "The menu stayed open" }
            device.activeWindow().waitForStable()
            openMenu(title)
            onElement(10000) { isVisibleToUser && contentDescription == "Remove from watchlist" }
            assertFalse(device.hasObject(By.desc("Add to watchlist")))
            device.pressBack()
            check(device.wait(Until.gone(By.desc("Remove from watchlist")), 10000)) { "Back did not close the menu" }
            acquisitionControl("Home", upward = true)
            openMenu(title)
            acquisitionDiagnostics("context-menu-home")
            activateNativeControl(revealNativeControl("Remove from watchlist"))
            check(device.wait(Until.gone(By.desc("Remove from watchlist")), 10000)) { "The Home menu stayed open" }
            device.activeWindow().waitForStable()
            openMenu(title)
            onElement(10000) { isVisibleToUser && contentDescription == "Add to watchlist" }
            device.pressBack()
            check(device.wait(Until.gone(By.desc("Add to watchlist")), 10000)) { "Back did not close the Home menu" }
        } catch (error: Throwable) {
            try { acquisitionDiagnostics("context-menu-failure") } catch (diagnosticError: Throwable) { error.addSuppressed(diagnosticError) }
            throw error
        }
    }
}
