package net.foxytail.media

import android.content.pm.PackageManager
import android.graphics.Rect
import android.os.SystemClock
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import androidx.test.uiautomator.uiAutomator
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.regex.Pattern

@RunWith(AndroidJUnit4::class)
class NavigationTest {
    private val destinations = listOf("Home", "Movies", "Series", "Discover", "Music", "Books", "Collections", "Requests", "Coming up", "Downloads", "Settings")
    private val sidebar = listOf("Home", "Movies", "Series", "Music", "Books", "Discover", "Requests", "Coming up", "Downloads", "Collections", "Offline", "Settings")
    private val headerActions = Pattern.compile("Unlock protected libraries|Hide protected libraries|Credits|Switch account|Switch server|Sign out")

    @Test
    fun navigationFitsAndOpensEveryDestination() = uiAutomator {
        try {
            openAcquisitionClient()
            val instrumentation = InstrumentationRegistry.getInstrumentation()
            val device = UiDevice.getInstance(instrumentation)
            val television = instrumentation.targetContext.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
            val metrics = instrumentation.targetContext.resources.displayMetrics
            val bar = !television && metrics.widthPixels / metrics.density < 600
            val shown = if (bar) listOf("Home", "Movies", "Series", "Discover", "More") else destinations
            val bounds = shown.map { label ->
                val button = requireNotNull(device.wait(Until.findObject(By.desc(label)), 10000))
                val area = button.visibleBounds
                assertTrue("$label has no usable target", area.width() > 30 && area.height() > 30)
                assertTrue("$label extends outside the screen", Rect(0, 0, device.displayWidth, device.displayHeight).contains(area))
                area
            }
            val column = bounds.map { it.left }.distinct().size == 1
            if (bar) assertEquals("The phone tab bar should occupy one row", 1, bounds.map { it.top }.distinct().size)
            else assertTrue("Navigation takes more than three rows", column || bounds.map { it.top }.distinct().size <= 3)
            for (label in destinations) {
                val inSheet = bar && label in sheetDestinations
                if (inSheet) acquisitionControl("More")
                acquisitionControl(label)
                assertTrue("$label is not selected", device.wait(Until.hasObject(By.desc(if (inSheet) "More" else label).selected(true)), 10000))
                val content = when (label) {
                    "Home" -> "Search"
                    "Movies" -> "Search movies"
                    "Collections" -> "Refresh saved items"
                    "Requests" -> "Search"
                    "Coming up" -> "Find series"
                    "Downloads" -> "Reload services"
                    "Series" -> "Search series"
                    "Discover" -> "Search titles"
                    "Music" -> "Albums"
                    "Books" -> "Search books"
                    "Settings" -> "PIN"
                    else -> error("Unknown destination")
                }
                assertTrue("$label did not render its content", device.wait(Until.hasObject(By.desc(content)), 10000))
                if (label == "Requests") assertTrue(device.wait(Until.hasObject(By.text("Find a title")), 10000))
            }
            acquisitionControl("Home")
            assertTrue(device.wait(Until.hasObject(By.desc("Search")), 10000))
            acquisitionDiagnostics("navigation-layout")
        } catch (error: Throwable) {
            acquisitionDiagnostics("navigation-layout-failure")
            throw error
        }
    }

    @Test
    fun televisionRemoteTraversesTabsAndReachesContent() = uiAutomator {
        try {
            val instrumentation = InstrumentationRegistry.getInstrumentation()
            assertTrue("This check requires an actual TV system image", instrumentation.targetContext.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK))
            openAcquisitionClient()
            val device = UiDevice.getInstance(instrumentation)
            assertTrue("The selected destination did not receive initial remote focus", device.wait(Until.hasObject(By.desc("Home").focused(true)), 10000))
            val bounds = sidebar.map { requireNotNull(device.findObject(By.desc(it))).visibleBounds }
            assertEquals("TV navigation should occupy one column", 1, bounds.map { it.left }.distinct().size)
            for (label in sidebar.drop(1)) {
                device.pressDPadDown()
                assertTrue("Remote focus did not reach $label", device.wait(Until.hasObject(By.desc(label).focused(true)), 5000))
                device.pressDPadCenter()
                assertTrue("Remote selection did not open $label", device.wait(Until.hasObject(By.desc(label).selected(true)), 10000))
            }
            device.pressDPadDown()
            assertTrue("Down navigation escaped the last destination", device.wait(Until.hasObject(By.desc("Settings").focused(true)), 5000))
            for (label in sidebar.dropLast(1).reversed()) {
                device.pressDPadUp()
                assertTrue("Reverse remote focus did not reach $label", device.wait(Until.hasObject(By.desc(label).focused(true)), 5000))
            }
            device.pressDPadCenter()
            assertTrue(device.wait(Until.hasObject(By.desc("Home").selected(true)), 10000))
            device.pressDPadLeft()
            assertTrue("Left navigation escaped the sidebar", device.wait(Until.hasObject(By.desc("Home").focused(true)), 5000))
            device.pressDPadUp()
            assertTrue("The header actions are unreachable by remote", device.wait(Until.hasObject(By.desc(headerActions).focused(true)), 5000))
            device.pressDPadDown()
            device.pressDPadLeft()
            device.pressDPadLeft()
            assertTrue("Returning from the header lost the selected destination", device.wait(Until.hasObject(By.desc("Home").focused(true)), 5000))
            device.pressDPadRight()
            assertTrue("Remote focus could not leave the sidebar for search", device.wait(Until.hasObject(By.desc("Search").focused(true)), 5000))
            acquisitionDiagnostics("navigation-search-focused")
            device.pressDPadLeft()
            assertTrue("Remote focus could not return to Home", device.wait(Until.hasObject(By.desc("Home").focused(true)), 5000))
            device.pressDPadRight()
            assertTrue(device.wait(Until.hasObject(By.desc("Search").focused(true)), 5000))
            device.pressDPadCenter()
            waitForKeyboard(true)
            device.pressDPadUp()
            instrumentation.runOnMainSync {
                val activity = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED)
                    .filterIsInstance<MainActivity>().single()
                assertEquals("Keyboard navigation moved focus out of the text field", "Search", activity.currentFocus?.contentDescription?.toString())
            }
            device.pressBack()
            waitForKeyboard(false)
            device.pressDPadLeft()
            assertTrue("Closing the keyboard did not restore remote navigation", device.wait(Until.hasObject(By.desc("Home").focused(true)), 5000))
            acquisitionDiagnostics("navigation-tv-remote")
        } catch (error: Throwable) {
            acquisitionDiagnostics("navigation-tv-remote-failure")
            throw error
        }
    }

    private fun waitForKeyboard(visible: Boolean) {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val deadline = SystemClock.elapsedRealtime() + 10000
        do {
            var actual = false
            instrumentation.runOnMainSync {
                val activity = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED)
                    .filterIsInstance<MainActivity>().single()
                actual = ViewCompat.getRootWindowInsets(activity.window.decorView)?.isVisible(WindowInsetsCompat.Type.ime()) == true
            }
            if (actual == visible) return
            SystemClock.sleep(50)
        } while (SystemClock.elapsedRealtime() < deadline)
        error("Keyboard visibility did not become $visible")
    }
}
