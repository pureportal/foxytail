package net.foxytail.media

import android.content.pm.PackageManager
import android.graphics.Rect
import android.os.Bundle
import android.os.SystemClock
import android.widget.ScrollView
import android.widget.TextView
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.activeWindow
import androidx.test.uiautomator.waitForStable
import org.junit.Assert.assertTrue

internal class MusicBrowsingUi(private val scope: UiAutomatorTestScope) {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val device = UiDevice.getInstance(instrumentation)
    private val television = instrumentation.targetContext.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)

    fun mounted(prefix: String): Int {
        var count = 0
        inspectNativeViews { view -> if (view is TextView && view.text.toString().startsWith(prefix)) count++ }
        return count
    }

    fun reach(last: String, more: String?) {
        instrumentation.sendStatus(2, Bundle().apply { putString("foxytail_phase", "Reaching $last") })
        val started = SystemClock.elapsedRealtime()
        val deadline = started + 240000
        var pages = 0
        var gestures = 0
        while (SystemClock.elapsedRealtime() < deadline) {
            var found = false
            var control = false
            var contentHeight = 0
            var list: Rect? = null
            inspectNativeViews { view ->
                val bounds = Rect()
                if (view.isShown && view.getGlobalVisibleRect(bounds)) {
                    if (view is TextView && view.text.toString() == last && bounds.height() >= 8) found = true
                    if (view is ScrollView) {
                        list = bounds
                        if (view.childCount > 0) contentHeight = view.getChildAt(0).height
                    }
                    if (more != null && view is TextView && view.text.toString() == more) control = true
                }
            }
            if (found) return
            var clicked = false
            if (control && television && more != null && device.findObject(By.desc(more).focused(true).enabled(true)) != null) {
                assertTrue("Music cursor did not terminate", ++pages <= 7)
                instrumentation.sendStatus(2, Bundle().apply { putString("foxytail_phase", "$last page $pages") })
                device.pressDPadCenter()
                val pageDeadline = minOf(deadline, SystemClock.elapsedRealtime() + 10000)
                var grew = false
                while (!grew && SystemClock.elapsedRealtime() < pageDeadline) {
                    inspectNativeViews { view ->
                        if (view is ScrollView && view.childCount > 0 && view.getChildAt(0).height > contentHeight) grew = true
                    }
                    if (!grew) SystemClock.sleep(50)
                }
                assertTrue("Music pagination did not append rows", grew)
                clicked = true
            } else if (control && !television) {
                device.activeWindow().waitForStable()
                val button = scope.onElementOrNull(500) { isVisibleToUser && isEnabled && contentDescription == more }
                if (button != null) {
                    assertTrue("Music cursor did not terminate", ++pages <= 7)
                    instrumentation.sendStatus(2, Bundle().apply { putString("foxytail_phase", "$last page $pages") })
                    button.click()
                    device.waitForIdle()
                    clicked = true
                }
            }
            if (!clicked) {
                val bounds = requireNotNull(list) { "Music list is not visible" }
                if (television) {
                    device.pressDPadDown()
                } else {
                    device.swipe(bounds.centerX(), bounds.top + bounds.height() * 4 / 5,
                        bounds.centerX(), bounds.top + bounds.height() / 5, 12)
                    device.click(bounds.left + 1, bounds.centerY())
                    SystemClock.sleep(100)
                }
                if (++gestures % 25 == 0) {
                    val input = if (television) "remote_steps" else "gestures"
                    instrumentation.sendStatus(2, Bundle().apply { putString("foxytail_phase", "$last $input=$gestures elapsed_ms=${SystemClock.elapsedRealtime() - started}") })
                }
            }
        }
        throw AssertionError("Music list did not reach $last")
    }

    fun expectWindow(prefix: String) {
        val until = SystemClock.elapsedRealtime() + 10000
        var count = mounted(prefix)
        while (count >= 150 && SystemClock.elapsedRealtime() < until) {
            SystemClock.sleep(100)
            count = mounted(prefix)
        }
        assertTrue("Expected windowed $prefix rows, found $count", count in 1..149)
        instrumentation.sendStatus(2, Bundle().apply { putString("foxytail_phase", "$prefix mounted=$count") })
    }
}
