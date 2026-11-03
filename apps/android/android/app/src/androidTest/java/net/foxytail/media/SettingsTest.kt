package net.foxytail.media

import android.content.pm.PackageManager
import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import androidx.test.uiautomator.onElement
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import java.io.File
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class SettingsTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val context get() = instrumentation.targetContext
    private val device get() = UiDevice.getInstance(instrumentation)
    private val arguments get() = InstrumentationRegistry.getArguments()
    private val http = OkHttpClient.Builder().followRedirects(false).callTimeout(10, TimeUnit.SECONDS).build()
    private fun argument(name: String) = requireNotNull(arguments.getString(name))
    private fun response(path: String): String {
        val token = storedDeviceCredential(context, argument("serverId"), argument("serverUrl")).accessToken
        return http.newCall(Request.Builder().url(argument("serverUrl") + path)
            .header("Authorization", "Bearer $token").build()).execute().use {
            assertEquals("Settings request failed: $path", 200, it.code)
            requireNotNull(it.body).string()
        }
    }
    private fun get(path: String) = JSONObject(response(path))

    private fun confirm(positive: Boolean) {
        val button = requireNotNull(device.wait(Until.findObject(By.res("android:id/button${if (positive) 1 else 2}")), 10000))
        if (context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)) {
            assertTrue(button.accessibilityNodeInfo.performAction(AccessibilityNodeInfo.ACTION_FOCUS))
            assertTrue(device.pressDPadCenter())
        } else button.click()
        assertTrue(device.wait(Until.gone(By.res("android:id/alertTitle")), 10000))
    }

    private fun UiAutomatorTestScope.awaitSaved() {
        onElement(15000) { contentDescription == "Save pairing settings" && !isEnabled }
    }

    @Test
    fun enrollmentChangesRequireConsentAndKeepHistory() = uiAutomator {
        try {
            openAcquisitionClient()
            acquisitionControl("Settings")
            acquisitionControl("Device pairing")
            assertTrue(get("/api/v1/server/pairing-policy").getBoolean("enabled"))
            acquisitionControl("Selected accounts")
            onElement(10000) { contentDescription == "Save pairing settings" && !isEnabled }
            acquisitionControl("e2e-admin")
            acquisitionControl("Save pairing settings")
            confirm(false)
            assertEquals("all", get("/api/v1/server/pairing-policy").getJSONObject("approvers").getString("mode"))
            acquisitionControl("Save pairing settings")
            confirm(true)
            awaitSaved()
            assertEquals("selected", get("/api/v1/server/pairing-policy").getJSONObject("approvers").getString("mode"))
            acquisitionControl("Back to settings")
            acquisitionControl("Device pairing")
            onElement(10000) { contentDescription == "Selected accounts" && isSelected }
            acquisitionControl("Allow new devices")
            acquisitionControl("Save pairing settings")
            confirm(false)
            assertTrue(get("/api/v1/server/pairing-policy").getBoolean("enabled"))
            acquisitionControl("Save pairing settings")
            confirm(true)
            awaitSaved()
            assertFalse(get("/api/v1/server/pairing-policy").getBoolean("enabled"))
            acquisitionControl("Pairing history")
            acquisitionText(argument("pendingName"))
            acquisitionText("Cancelled")
            acquisitionDiagnostics("settings-pairing-history")
            acquisitionControl("Allow new devices", true)
            acquisitionControl("All accounts")
            acquisitionControl("Save pairing settings")
            awaitSaved()
            val restored = get("/api/v1/server/pairing-policy")
            assertTrue(restored.getBoolean("enabled"))
            assertEquals("all", restored.getJSONObject("approvers").getString("mode"))
            acquisitionControl("Back to settings", true)
        } catch (error: Throwable) {
            acquisitionDiagnostics("settings-pairing-failure")
            throw error
        }
    }

    @Test
    fun deviceConsentAndRevocationUseTheNativeControls() = uiAutomator {
        try {
            openAcquisitionClient()
            acquisitionControl("Settings")
            acquisitionControl("Devices")
            onElement(10000) { contentDescription == "Device code" }.setText(argument("approvalCode"))
            hideAcquisitionKeyboard()
            acquisitionControl("Review device")
            revealNativeControl("Approve device")
            acquisitionDiagnostics("settings-device-reviewed")
            onElement(10000) { isVisibleToUser && textAsString() == "Native approval television" }
            val administration = requireNotNull(device.wait(Until.findObject(By.desc("Administration")), 10000))
            assertFalse(administration.isChecked)
            acquisitionControl("Approve device")
            onElement(10000) { isVisibleToUser && textAsString() == "Device approved" }
            acquisitionControl("Revoke Native revocation target")
            confirm(false)
            var inventory = JSONArray(response("/api/v1/devices"))
            assertTrue((0 until inventory.length()).map { inventory.getJSONObject(it) }
                .any { it.getString("name") == "Native revocation target" && !it.getBoolean("revoked") })
            acquisitionControl("Revoke Native revocation target")
            confirm(true)
            assertTrue(device.wait(Until.gone(By.desc("Revoke Native revocation target")), 10000))
            inventory = JSONArray(response("/api/v1/devices"))
            assertTrue((0 until inventory.length()).map { inventory.getJSONObject(it) }
                .any { it.getString("name") == "Native revocation target" && it.getBoolean("revoked") })
            acquisitionDiagnostics("settings-devices")
        } catch (error: Throwable) {
            acquisitionDiagnostics("settings-devices-failure")
            throw error
        }
    }

    @Test
    fun changingThePinLocksBeforeRestoringProtectedAccess() = uiAutomator {
        try {
            val inputFile = File(context.filesDir, "settings-test-input.json")
            val input = JSONObject(inputFile.readText())
            assertTrue(inputFile.delete())
            openAcquisitionClient()
            acquisitionControl("Settings")
            acquisitionControl("Protected libraries")
            onElement(10000) { contentDescription == "New PIN" }.setText(input.getString("pin"))
            onElement(10000) { contentDescription == "Account password" }.setText(input.getString("password"))
            hideAcquisitionKeyboard()
            acquisitionControl("Set PIN")
            onElement(15000) { contentDescription == "Library" && isSelected }
            assertFalse(get("/api/v1/auth/me").getBoolean("unlocked"))
            onElement(10000) { contentDescription == "PIN" }.setText(input.getString("pin"))
            hideAcquisitionKeyboard()
            acquisitionControl("Unlock")
            onElement(15000) { contentDescription == "Hide protected libraries" }
            assertTrue(get("/api/v1/auth/me").getBoolean("unlocked"))
            acquisitionText("Private Fixture")
            acquisitionControl("Hide protected libraries", true)
            onElement(15000) { contentDescription == "Unlock" }
            assertFalse(get("/api/v1/auth/me").getBoolean("unlocked"))
            acquisitionDiagnostics("settings-pin-locked")
        } catch (error: Throwable) {
            acquisitionDiagnostics("settings-pin-failure")
            throw error
        }
    }

    @Test
    fun profileCreationAndSwitchingApplyChildRestrictions() = uiAutomator {
        try {
            openAcquisitionClient()
            acquisitionControl("Music")
            acquisitionControl("Open album, Test Album")
            acquisitionControl("Play album")
            val playingDeadline = SystemClock.elapsedRealtime() + 30000
            var playing = false
            while (!playing && SystemClock.elapsedRealtime() < playingDeadline) {
                instrumentation.runOnMainSync { playing = (PlayerStore.player?.currentPosition ?: 0) > 100 && PlayerStore.sessionId != null }
                if (!playing) SystemClock.sleep(50)
            }
            assertTrue("Actual music playback did not start", playing)
            device.pressBack()
            onElement(10000) { contentDescription == "Settings" }
            acquisitionControl("Queue")
            acquisitionControl("Repeat all")
            onElement(10000) { contentDescription == "Repeat all" && isSelected }
            assertEquals("all", get("/api/v1/music/queue").getString("repeat_mode"))
            acquisitionControl("Settings")
            acquisitionControl("Profiles")
            onElement(10000) { contentDescription == "Profile name" && isEnabled }.setText("Native child profile")
            onElement(10000) { contentDescription == "Profile name" && textAsString() == "Native child profile" }
            hideAcquisitionKeyboard()
            acquisitionControl("Create profile")
            onElement(10000) { contentDescription == "Profile name" && textAsString().isNullOrEmpty() }
            val current = get("/api/v1/auth/me")
            acquisitionControl("Profile: e2e-admin")
            instrumentation.runOnMainSync {
                assertTrue("Music was no longer playing before the profile switch", PlayerStore.player?.isPlaying == true && PlayerStore.sessionId != null)
            }
            acquisitionOption("Profile", "Native child profile")
            onElement(15000) { contentDescription == "Library" && isSelected }
            val changed = get("/api/v1/auth/me")
            assertTrue(current.getString("profile_id") != changed.getString("profile_id"))
            assertFalse(changed.getBoolean("adult"))
            assertFalse(changed.getBoolean("admin"))
            assertFalse(changed.getBoolean("unlocked"))
            instrumentation.runOnMainSync { assertTrue("The previous profile's native player survived", PlayerStore.sessionId == null) }
            assertEquals(0, get("/api/v1/music/queue").getJSONArray("items").length())
            assertTrue(device.wait(Until.gone(By.desc("Downloads")), 10000))
            assertTrue(device.wait(Until.gone(By.desc("PIN")), 10000))
            acquisitionControl("Settings")
            onElement(10000) { contentDescription == "Profiles" }
            assertTrue(device.wait(Until.gone(By.desc("Device pairing")), 10000))
            assertTrue(device.wait(Until.gone(By.desc("Protected libraries")), 10000))
            acquisitionDiagnostics("settings-child-profile")
        } catch (error: Throwable) {
            acquisitionDiagnostics("settings-profile-failure")
            throw error
        }
    }
}
