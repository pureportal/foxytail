package net.foxytail.media

import android.Manifest
import android.content.pm.PackageManager
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import java.util.regex.Pattern
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeFalse
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class PersonalFeaturesTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val device = UiDevice.getInstance(instrumentation)
    private val television =
        instrumentation.targetContext.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)

    @Test
    fun homeRowsAreChosen() = recorded("home-rows") {
        openAcquisitionClient()
        acquisitionControl("Home")
        acquisitionControl("Edit Home")
        assertTrue(revealNativeControl("Recently added music").isChecked)
        acquisitionControl("Recently added music")
        acquisitionDiagnostics("home-rows")
        acquisitionControl("Save")
        assertTrue("The row choices stayed open", device.wait(Until.gone(By.desc("Save")), 20_000))
        acquisitionControl("Edit Home")
        assertFalse("The row was not hidden", revealNativeControl("Recently added music").isChecked)
        assertTrue(revealNativeControl("Recently added series", upward = true).isChecked)
        device.pressBack()
    }

    @Test
    fun theInboxAndComingUpOpen() = recorded("inbox") {
        openAcquisitionClient()
        acquisitionControl("Notifications", upward = true)
        if (!television) allowSystemNotifications()
        acquisitionText("No notifications")
        acquisitionDiagnostics("inbox")
        device.pressBack()
        assertTrue("The inbox stayed open", device.wait(Until.gone(By.text("No notifications")), 10_000))
        acquisitionControl("Coming up")
        acquisitionText("You don’t follow any series")
        acquisitionDiagnostics("coming-up")
    }

    @Test
    fun newsReachesThePhone() = recorded("system-notification") {
        assumeFalse(television)
        openAcquisitionClient()
        try {
            device.openNotification()
            val news = By.text("Synthetic Series")
            assertTrue("The phone showed no notification", device.wait(Until.hasObject(news), 90_000))
            acquisitionDiagnostics("system-notification")
            device.findObject(news).click()
        } finally {
            device.executeShellCommand("cmd statusbar collapse")
        }
        assertTrue("The notification did not open the series", device.wait(Until.hasObject(By.desc("Play next")), 60_000))
    }

    private fun allowSystemNotifications() {
        val permission = Manifest.permission.POST_NOTIFICATIONS
        if (instrumentation.targetContext.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED) return
        val allow = By.res(Pattern.compile(".*:id/permission_allow_button"))
        assertTrue("The app did not ask to send notifications", device.wait(Until.hasObject(allow), 60_000))
        val answered =
            (1..4).any {
                device.findObject(allow)?.click()
                device.wait(Until.gone(allow), 5_000)
            }
        assertTrue("The question stayed open", answered)
    }
}
