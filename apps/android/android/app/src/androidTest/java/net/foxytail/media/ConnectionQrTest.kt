package net.foxytail.media

import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.os.SystemClock
import android.os.Bundle
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import androidx.test.uiautomator.activeWindow
import androidx.test.uiautomator.waitForStable
import com.google.zxing.BinaryBitmap
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ConnectionQrTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val context get() = instrumentation.targetContext
    private val device get() = UiDevice.getInstance(instrumentation)
    private val origin get() = requireNotNull(InstrumentationRegistry.getArguments().getString("serverUrl"))
    private val serverId get() = requireNotNull(InstrumentationRegistry.getArguments().getString("serverId"))

    private fun UiAutomatorTestScope.launch() {
        device.executeShellCommand("am start -W -f 0x34000000 -n ${context.packageName}/net.foxytail.media.MainActivity")
        onElement(30000) { contentDescription == "Server URL" }
    }

    private fun barrier(name: String) {
        File(context.filesDir, "$name.ready").writeText("ready")
        val acknowledgement = File(context.filesDir, "$name.checked")
        val deadline = SystemClock.elapsedRealtime() + 20000
        while (!acknowledgement.exists() && SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(100)
        assertTrue("The host did not verify $name", acknowledgement.exists())
    }

    private fun permission(allow: Boolean) {
        instrumentation.sendStatus(2, Bundle().apply { putString("phase", "camera_permission_requested") })
        val id = if (allow) "permission_allow_foreground_only_button" else "permission_deny_button"
        val button = requireNotNull(device.wait(Until.findObject(By.res("com.android.permissioncontroller", id).enabled(true)), 10000)) {
            "The camera permission dialog was not shown"
        }
        device.activeWindow().waitForStable()
        button.click()
        assertTrue("The camera permission dialog did not close", device.wait(Until.gone(By.res("com.android.permissioncontroller", "permission_message")), 10000))
        assertEquals("Camera permission did not match the selected action", allow,
            context.checkSelfPermission(android.Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED)
        instrumentation.sendStatus(2, Bundle().apply { putString("phase", if (allow) "camera_permission_granted" else "camera_permission_denied") })
    }

    @Test
    fun deniedCameraAndCloseKeepTheManualAddressEditable() = uiAutomator {
        try {
            assertFalse(context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK))
            launch()
            val previous = "https://manual.example"
            onElement { contentDescription == "Server URL" }.setText(previous)
            hideAcquisitionKeyboard()
            acquisitionControl("Scan server QR")
            permission(false)
            onElement(10000) { textAsString() == "Allow camera access to scan a code." }
            onElement { textAsString() == "Close" }.click()
            onElement(10000) { contentDescription == "Server URL" && textAsString() == previous && isEnabled }
            onElement { contentDescription == "Connect" && isEnabled }
            assertEquals(0, JSONArray(ServerStore(context).list()).length())
            assertNull(CredentialStore(context).read(serverId, origin))
            acquisitionDiagnostics("qr-camera-denied-and-closed")
        } catch (error: Throwable) {
            acquisitionDiagnostics("qr-camera-denied-failure")
            throw error
        }
    }

    @Test
    fun theCameraProposesAnAddressBeforeExplicitPairing() = uiAutomator {
        try {
            assertFalse(context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK))
            launch()
            acquisitionControl("Scan server QR")
            permission(true)
            onElement(30000) { contentDescription == "Server URL" && textAsString() == origin && isEnabled }
            onElement { contentDescription == "Connect" && isEnabled }
            assertEquals(0, JSONArray(ServerStore(context).list()).length())
            assertNull(CredentialStore(context).read(serverId, origin))
            acquisitionDiagnostics("qr-camera-proposed-address")
            barrier("qr-proposal")
            acquisitionControl("Connect")
            onElement(30000) { contentDescription == "Switch server" }
            assertTrue(storedDeviceCredential(context, serverId, origin).serverId == serverId)
            acquisitionDiagnostics("qr-camera-connected")
        } catch (error: Throwable) {
            acquisitionDiagnostics("qr-camera-failure")
            throw error
        }
    }

    @Test
    fun televisionQrContainsOnlyThePublicActivationCode() = uiAutomator {
        try {
            assertTrue(context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK))
            assertFalse(context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS).requestedPermissions.orEmpty().contains("android.permission.CAMERA"))
            launch()
            assertFalse(device.hasObject(By.desc("Scan server QR")))
            onElement { contentDescription == "Server URL" }.setText(origin)
            hideAcquisitionKeyboard()
            acquisitionControl("Connect")
            val verification = "$origin/activate"
            onElement(30000) { textAsString() == verification }
            val external = requireNotNull(context.getExternalFilesDir(null))
            val screenshot = File(external, "qr-television-code.png")
            var decoded: String? = null
            val deadline = SystemClock.elapsedRealtime() + 10000
            while (decoded == null && SystemClock.elapsedRealtime() < deadline) {
                device.takeScreenshot(screenshot)
                val bitmap = requireNotNull(BitmapFactory.decodeFile(screenshot.path))
                try {
                    val pixels = IntArray(bitmap.width * bitmap.height)
                    bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
                    decoded = try {
                        QRCodeReader().decode(BinaryBitmap(HybridBinarizer(RGBLuminanceSource(bitmap.width, bitmap.height, pixels)))).text
                    } catch (_: com.google.zxing.ReaderException) { null }
                } finally { bitmap.recycle() }
                if (decoded == null) SystemClock.sleep(100)
            }
            val url = requireNotNull(decoded) { "The displayed TV QR code could not be decoded" }
            val match = Regex(Regex.escape(verification) + "\\?code=([A-F0-9]{8})").matchEntire(url)
            assertTrue("The QR contains unexpected data", match != null)
            val code = requireNotNull(match).groupValues[1]
            onElement { textAsString() == code && isVisibleToUser }
            assertNull(CredentialStore(context).read(serverId, origin))
            File(external, "qr-television-code.json").writeText(JSONObject().put("activationUrl", url).put("publicCode", code).toString(2))
            barrier("qr-television-reviewed")
            onElement(30000) { contentDescription == "Switch server" }
            acquisitionDiagnostics("qr-television-connected")
        } catch (error: Throwable) {
            acquisitionDiagnostics("qr-television-failure")
            throw error
        }
    }
}
