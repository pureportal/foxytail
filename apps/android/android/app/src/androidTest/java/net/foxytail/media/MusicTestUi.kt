package net.foxytail.media

import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.activeWindow
import androidx.test.uiautomator.waitForStable
import java.io.File

internal fun UiAutomatorTestScope.openMusicAlbum(origin: String) {
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    val context = instrumentation.targetContext
    require(context.packageName in listOf("net.foxytail.media", "net.foxytail.media.tv"))
    try {
        val device = UiDevice.getInstance(instrumentation)
        device.executeShellCommand("am start -W -f 0x34000000 -n ${context.packageName}/net.foxytail.media.MainActivity")
        val screen = onElement(30000) { isVisibleToUser && (contentDescription == "Home" || contentDescription == "Server URL") }
        if (screen.contentDescription != "Home") {
            val connection = InstrumentationRegistry.getArguments().getString("invitation") ?: origin
            onElement { className == "android.widget.EditText" }.setText(connection)
            hideAcquisitionKeyboard()
            acquisitionControl("Connect")
            onElement(30000) { contentDescription == "Home" }
        }
        acquisitionControl("Music")
        onElement(30000) { contentDescription == "Refresh music" }
        verticalList().scrollToBeginning(10)
        if (onElementOrNull(1000) { isVisibleToUser && contentDescription == "Back to albums" } != null)
            onElement { isVisibleToUser && contentDescription == "Back to albums" }.click()
        musicControl("Open album, Test Album").click()
        musicControl("Play album")
    } catch (error: Throwable) {
        val device = UiDevice.getInstance(instrumentation)
        val root = requireNotNull(context.getExternalFilesDir(null))
        device.dumpWindowHierarchy(File(root, "music-connect-failure.xml"))
        device.takeScreenshot(File(root, "music-connect-failure.png"))
        throw error
    }
}

internal fun moveAppToBackground() {
    UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        .executeShellCommand("am start -W -a android.settings.SETTINGS")
}

internal fun UiAutomatorTestScope.musicControl(title: String): UiObject2 {
    val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
    device.activeWindow().waitForStable()
    val visible = onElementOrNull(500) { isVisibleToUser && isEnabled && contentDescription == title }
    if (visible != null) return visible
    verticalList().scrollToBeginning(12)
    for (attempt in 0..12) {
        device.activeWindow().waitForStable()
        val control = onElementOrNull(500) { isVisibleToUser && isEnabled && contentDescription == title }
        if (control != null) {
            return control
        }
        verticalList().scrollForward()
    }
    return onElement(10000) { isVisibleToUser && isEnabled && contentDescription == title }
}

internal fun UiAutomatorTestScope.clickMusicControl(title: String) { activateNativeControl(revealNativeControl(title)) }
