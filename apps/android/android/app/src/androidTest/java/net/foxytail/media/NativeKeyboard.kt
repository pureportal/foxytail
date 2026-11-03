package net.foxytail.media

import android.os.SystemClock
import android.content.Context
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage

internal fun nativeKeyboardVisible(): Boolean {
    var visible = false
    InstrumentationRegistry.getInstrumentation().runOnMainSync {
        visible = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED).any { activity ->
            ViewCompat.getRootWindowInsets(activity.window.decorView)?.isVisible(WindowInsetsCompat.Type.ime()) == true
        }
    }
    return visible
}

internal fun awaitNativeKeyboard(visible: Boolean) {
    val deadline = SystemClock.elapsedRealtime() + 5000
    while (nativeKeyboardVisible() != visible && SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(50)
    check(nativeKeyboardVisible() == visible) { if (visible) "The keyboard did not open." else "The keyboard did not close." }
}

internal fun showNativeKeyboard() {
    InstrumentationRegistry.getInstrumentation().runOnMainSync {
        val activity = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED).single()
        val input = activity.currentFocus
        check(input is EditText) { "A text input must be focused before opening the keyboard." }
        val manager = activity.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        check(manager.showSoftInput(input, InputMethodManager.SHOW_IMPLICIT)) { "The keyboard request was rejected." }
    }
    awaitNativeKeyboard(true)
}
