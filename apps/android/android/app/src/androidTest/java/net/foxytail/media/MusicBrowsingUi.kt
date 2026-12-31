package net.foxytail.media

import android.content.pm.PackageManager
import android.graphics.Rect
import android.os.Bundle
import android.os.SystemClock
import android.widget.ScrollView
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import org.junit.Assert.assertTrue

internal class MusicBrowsingUi {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val device = UiDevice.getInstance(instrumentation)
    private val television = instrumentation.targetContext.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)

    fun mounted(prefix: String): Int {
        var count = 0
        inspectNativeViews { view -> if (nativeText(view)?.startsWith(prefix) == true) count++ }
        return count
    }

    fun reach(last: String) {
        instrumentation.sendStatus(2, Bundle().apply { putString("foxytail_phase", "Reaching $last") })
        val started = SystemClock.elapsedRealtime()
        val deadline = started + 240000
        var gestures = 0
        while (SystemClock.elapsedRealtime() < deadline) {
            var found = false
            var list: Rect? = null
            inspectNativeViews { view ->
                val bounds = Rect()
                if (view.isShown && view.getGlobalVisibleRect(bounds)) {
                    val text = nativeText(view)
                    if (text == last && bounds.height() >= 8) found = true
                    if (view is ScrollView) list = bounds
                }
            }
            if (found) return
            val bounds = requireNotNull(list) { "Music list is not visible" }
            if (television) {
                device.pressDPadDown()
            } else {
                device.swipe(bounds.centerX(), bounds.top + bounds.height() * 4 / 5,
                    bounds.centerX(), bounds.top + bounds.height() / 5, 12)
                SystemClock.sleep(100)
            }
            if (++gestures % 25 == 0) {
                val input = if (television) "remote_steps" else "gestures"
                instrumentation.sendStatus(2, Bundle().apply { putString("foxytail_phase", "$last $input=$gestures elapsed_ms=${SystemClock.elapsedRealtime() - started}") })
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
