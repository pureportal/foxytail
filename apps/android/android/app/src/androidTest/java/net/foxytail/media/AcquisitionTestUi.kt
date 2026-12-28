package net.foxytail.media

import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Configurator
import androidx.test.uiautomator.UiScrollable
import androidx.test.uiautomator.UiSelector
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import androidx.test.uiautomator.waitForStable
import androidx.test.uiautomator.activeWindow
import androidx.test.uiautomator.onElement
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import android.view.inputmethod.InputMethodManager
import android.content.Context
import android.os.SystemClock
import java.io.File
import android.graphics.Rect
import android.view.accessibility.AccessibilityNodeInfo
import android.content.pm.PackageManager
import android.view.View
import android.view.ViewGroup
import android.widget.ScrollView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import android.widget.TextView
import android.text.method.PasswordTransformationMethod
import org.json.JSONArray
import org.json.JSONObject

internal fun UiAutomatorTestScope.openAcquisitionClient(keepKeyboard: Boolean = false) {
    Configurator.getInstance().waitForIdleTimeout = 500
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    val origin = requireNotNull(InstrumentationRegistry.getArguments().getString("serverUrl"))
    val context = instrumentation.targetContext
    val device = UiDevice.getInstance(instrumentation)
    device.executeShellCommand("am start -W -f 0x34000000 -n ${context.packageName}/net.foxytail.media.MainActivity")
    val screen = onElement(30000) { isVisibleToUser && (contentDescription == "Home" || contentDescription == "Server URL") }
    if (screen.contentDescription == "Server URL") {
        val address = onElement(30000) { contentDescription == "Server URL" }
        check(address.visibleBounds.height() >= 32) { "Server URL input is clipped" }
        if (keepKeyboard) activateNativeControl(address)
        address.setText(origin)
        onElement(10000) { contentDescription == "Server URL" && textAsString() == origin }
        if (keepKeyboard) showNativeKeyboard() else hideAcquisitionKeyboard()
        acquisitionControl("Connect")
    }
    onElement(30000) { isVisibleToUser && contentDescription == "Home" }
}

internal fun UiAutomatorTestScope.openApprovedSettings(password: String) {
    acquisitionControl("Settings")
    if (onElementOrNull(3000) { isVisibleToUser && contentDescription == "Appearance" } != null) return
    onElement(10000) { contentDescription == "Password" }.setText(password)
    hideAcquisitionKeyboard()
    acquisitionControl("Continue")
    onElement(15000) { isVisibleToUser && contentDescription == "Appearance" }
}

internal fun privateTestInput(context: Context, name: String): JSONObject {
    val file = File(context.filesDir, name)
    return JSONObject(file.readText()).also { check(file.delete()) { "Could not remove the private fixture $name" } }
}

internal fun UiAutomatorTestScope.acquisitionControl(label: String, upward: Boolean = false) {
    val control = revealNativeControl(label, upward)
    activateNativeControl(control)
}

internal fun acquisitionDiagnostics(name: String) {
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    val root = requireNotNull(instrumentation.targetContext.getExternalFilesDir(null))
    val device = UiDevice.getInstance(instrumentation)
    device.takeScreenshot(File(root, "$name.png"))
    device.dumpWindowHierarchy(File(root, "$name.xml"))
    val layouts = JSONArray()
    instrumentation.runOnMainSync {
        fun inspect(view: View, parent: Int) {
            if (layouts.length() >= 4096) return
            val id = layouts.length()
            val visible = Rect()
            val shown = view.getGlobalVisibleRect(visible)
            val text = (view as? TextView)?.let {
                if (it.transformationMethod is PasswordTransformationMethod) "[hidden]" else it.text?.toString()?.take(128)
            }
            layouts.put(JSONObject().put("id", id).put("parent", parent)
                .put("class", view.javaClass.simpleName).put("description", view.contentDescription?.toString()?.take(128))
                .put("text", text).put("attached", view.isAttachedToWindow).put("shown", shown)
                .put("visibility", view.visibility).put("alpha", view.alpha.toDouble())
                .put("focused", view.isFocused).put("focusable", view.isFocusable).put("enabled", view.isEnabled).put("viewId", view.id).put("scrollY", view.scrollY)
                .put("contentHeight", (view as? ScrollView)?.getChildAt(0)?.height)
                .put("imeVisible", ViewCompat.getRootWindowInsets(view)?.isVisible(WindowInsetsCompat.Type.ime()))
                .put("bounds", JSONArray(listOf(view.left, view.top, view.right, view.bottom)))
                .put("global", JSONArray(listOf(visible.left, visible.top, visible.right, visible.bottom))))
            if (view is ViewGroup) for (index in 0 until view.childCount) inspect(view.getChildAt(index), id)
        }
        ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED).forEach { inspect(it.window.decorView, -1) }
    }
    File(root, "$name-layout.json").writeText(layouts.toString(2))
}

internal fun recorded(name: String, test: UiAutomatorTestScope.() -> Unit) = uiAutomator {
    try {
        test()
    } catch (error: Throwable) {
        runCatching { acquisitionDiagnostics("$name-failure") }.onFailure(error::addSuppressed)
        throw error
    }
}

internal fun UiAutomatorTestScope.createAlbumRequest(title: String) {
    acquisitionControl("Home")
    acquisitionControl("Requests")
    onElement(30000) { isVisibleToUser && textAsString() == "Find a title" }
    UiScrollable(UiSelector().scrollable(true)).scrollIntoView(UiSelector().description("Title"))
    onElement(30000) { contentDescription == "Title" }.setText(title)
    hideAcquisitionKeyboard()
    acquisitionControl("Type: Movie")
    acquisitionOption("Type", "Album")
    acquisitionControl("Request")
    acquisitionText(title)
}

internal fun UiAutomatorTestScope.acquisitionOption(menu: String, label: String) {
    val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
    onElement(10000) { isVisibleToUser && textAsString() == menu }
    activateNativeControl(device.activeWindow().onElement(10000) { isVisibleToUser && contentDescription == label && isEnabled })
    device.waitForIdle()
}

internal fun UiAutomatorTestScope.acquisitionText(text: String, timeoutMilliseconds: Long = 60000) {
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    val television = instrumentation.targetContext.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
    val deadline = SystemClock.elapsedRealtime() + timeoutMilliseconds
    val device = UiDevice.getInstance(instrumentation)
    var attempt = 0
    var lastStale: StaleObjectException? = null
    while (SystemClock.elapsedRealtime() < deadline) {
        try {
            val visible = device.findObjects(By.text(text)).any {
                (it.className == "android.widget.TextView" || it.className == "android.view.View") && it.visibleBounds.height() >= 8
            }
            if (visible) return
            if (television) {
                val node = onElementOrNull(250) { (className == "android.widget.TextView" || className == "android.view.View") && textAsString() == text }
                if (node != null) node.accessibilityNodeInfo.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SHOW_ON_SCREEN.id)
                else UiDevice.getInstance(instrumentation).pressDPadDown()
            } else {
                val list = UiScrollable(UiSelector().scrollable(true))
                if (++attempt % 8 == 0) list.scrollToBeginning(20) else list.scrollForward()
            }
        } catch (error: StaleObjectException) {
            lastStale = error
        }
    }
    throw IllegalStateException("Acquisition text was not visible: $text", lastStale)
}

internal fun UiAutomatorTestScope.createProviderAlbumRequest(title: String) {
    val provider = requireNotNull(InstrumentationRegistry.getArguments().getString("providerName"))
    acquisitionControl("Requests")
    onElement(30000) { isVisibleToUser && textAsString() == "Find a title" }
    onElement(30000) { isVisibleToUser && contentDescription == "Search" }.setText(title)
    onElement(10000) { contentDescription == "Search" && textAsString() == title }
    hideAcquisitionKeyboard()
    acquisitionControl("Album")
    acquisitionControl(provider)
    acquisitionControl("Search titles")
    acquisitionControl("Request title")
    acquisitionControl("Refresh requests")
}

internal fun hideAcquisitionKeyboard() {
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    val television = instrumentation.targetContext.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
    if (television) {
        if (nativeKeyboardVisible()) UiDevice.getInstance(instrumentation).pressBack()
        awaitNativeKeyboard(false)
        return
    }
    instrumentation.runOnMainSync {
        ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED).forEach { activity ->
            activity.currentFocus?.let { view ->
                (activity.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager)
                    .hideSoftInputFromWindow(view.windowToken, 0)
                view.clearFocus()
            }
        }
    }
    awaitNativeKeyboard(false)
}

internal fun UiAutomatorTestScope.chooseAcquisitionDocument(filename: String) {
    val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
    onElement(15000) { packageName == "com.google.android.documentsui" }
    if (!device.hasObject(By.text(filename))) {
        onElement(10000) { contentDescription == "Show roots" && packageName == "com.google.android.documentsui" }.click()
        device.activeWindow().waitForStable()
        onElement(10000) { textAsString() == "Downloads" && packageName == "com.google.android.documentsui" }.click()
    }
    device.activeWindow().waitForStable()
    onElement(15000) { textAsString() == filename && packageName == "com.google.android.documentsui" }.click()
}
