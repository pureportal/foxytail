package net.foxytail.media

import android.content.pm.PackageManager
import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.UiScrollable
import androidx.test.uiautomator.UiSelector
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.Until
import androidx.test.uiautomator.activeWindow
import androidx.test.uiautomator.waitForStable

internal fun verticalList() = UiScrollable(UiSelector().scrollable(true).className("android.widget.ScrollView"))

internal fun inspectNativeViews(visitor: (View) -> Unit) {
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    instrumentation.runOnMainSync {
        val activity = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED)
            .filterIsInstance<MainActivity>().single()
        fun visit(view: View) {
            visitor(view)
            if (view is ViewGroup) for (index in 0 until view.childCount) visit(view.getChildAt(index))
        }
        visit(activity.window.decorView)
    }
}

internal fun nativeText(view: View): String? =
    ((view as? TextView)?.text ?: view.createAccessibilityNodeInfo()?.text)?.toString()

internal fun focusTelevisionControl(control: UiObject2) {
    val label = requireNotNull(control.contentDescription)
    val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
    if (!control.isFocused) {
        check(control.accessibilityNodeInfo.performAction(AccessibilityNodeInfo.ACTION_FOCUS)) {
            "Native control did not accept focus: $label"
        }
        check(device.wait(Until.hasObject(By.desc(label).focused(true)), 5000)) {
            "Native control lost focus before activation: $label"
        }
        device.activeWindow().waitForStable()
    }
    check(control.visibleBounds.height() >= 32) { "Native control is clipped: $label" }
}

internal fun activateNativeControl(control: UiObject2) {
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    if (instrumentation.targetContext.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)) {
        focusTelevisionControl(control)
        check(UiDevice.getInstance(instrumentation).pressDPadCenter()) {
            "The remote did not activate " + control.contentDescription
        }
    } else {
        control.click()
    }
}

internal val sheetDestinations = setOf("Music", "Books", "Requests", "Coming up", "Downloads", "Collections", "Offline", "Settings", "Credits", "Switch server", "Sign out")

internal fun UiAutomatorTestScope.revealNativeControl(label: String, upward: Boolean = false, widgetClass: String? = null, requireEnabled: Boolean = true): UiObject2 {
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    val television = instrumentation.targetContext.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
    val device = UiDevice.getInstance(instrumentation)
    val deadline = SystemClock.elapsedRealtime() + 90000
    var staleNode: StaleObjectException? = null
    var sheetOpened = false
    while (SystemClock.elapsedRealtime() < deadline) {
        try {
            val control = onElementOrNull(150) { contentDescription == label && (!requireEnabled || isEnabled) && (widgetClass == null || className == widgetClass) }
            if (control != null) {
                device.activeWindow().waitForStable()
                if (!television) {
                    val target = onElementOrNull(500) { contentDescription == label && (!requireEnabled || isEnabled) && (widgetClass == null || className == widgetClass) }
                    if (target != null && target.visibleBounds.height() < 32) {
                        target.accessibilityNodeInfo.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SHOW_ON_SCREEN.id)
                        device.activeWindow().waitForStable()
                    }
                }
                val stable = onElementOrNull(500) { (television || isVisibleToUser) && contentDescription == label && (!requireEnabled || isEnabled) && (widgetClass == null || className == widgetClass) }
                if (stable != null) {
                    if (television && stable.isEnabled) {
                        focusTelevisionControl(stable)
                        return stable
                    }
                    if (stable.visibleBounds.height() >= 32) return stable
                }
            }
        } catch (error: StaleObjectException) {
            staleNode = error
            continue
        }
        if (!television && !sheetOpened && label in sheetDestinations) {
            sheetOpened = true
            val more = onElementOrNull(500) { isVisibleToUser && contentDescription == "More" && className == "android.widget.Button" }
            if (more != null) {
                more.click()
                device.activeWindow().waitForStable()
                continue
            }
        }
        if (television) {
            if (upward) device.pressDPadUp() else device.pressDPadDown()
        } else {
            val list = verticalList()
            if (upward) list.scrollBackward() else list.scrollForward()
        }
    }
    throw IllegalStateException("Native control was not visible: $label", staleNode)
}
