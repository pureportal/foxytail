package net.foxytail.media

import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Until
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DeviceRefreshTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val context get() = instrumentation.targetContext
    private fun argument(name: String) = requireNotNull(InstrumentationRegistry.getArguments().getString(name))
    private val origin get() = argument("serverUrl")
    private val serverId get() = argument("serverId")

    private fun launch() {
        UiDevice.getInstance(instrumentation).executeShellCommand("am start -W -f 0x34000000 -n ${context.packageName}/net.foxytail.media.MainActivity")
    }

    private fun acknowledge(file: String) {
        val marker = File(context.filesDir, file)
        val deadline = SystemClock.elapsedRealtime() + 20000
        while (!marker.exists() && SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(100)
        assertTrue("The host did not acknowledge $file", marker.exists())
    }

    private fun hash(value: String): String = MessageDigest.getInstance("SHA-256")
        .digest(value.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }

    private fun record(file: String): JSONObject {
        val credential = storedDeviceCredential(context, serverId, origin)
        assertNull(credential.refreshRequestId)
        val value = JSONObject().put("sessionId", credential.sessionId)
            .put("accessSha256", hash(credential.accessToken)).put("refreshSha256", hash(credential.refreshToken))
        File(context.filesDir, file).writeText(value.toString())
        return value
    }

    private fun identity(credential: DeviceCredential): JSONObject {
        val http = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
            .callTimeout(10, TimeUnit.SECONDS).build()
        return http.newCall(Request.Builder().url("$origin/api/v1/auth/me")
            .header("Authorization", "Bearer ${credential.accessToken}").build()).execute().use {
            assertEquals(200, it.code)
            JSONObject(requireNotNull(it.body).string())
        }
    }

    @Test fun nativePlaybackApiRefreshesWhileTheInterfaceIsInTheBackground() = uiAutomator {
        try {
            launch()
            onElement(30000) { contentDescription == "Server URL" }.setText(origin)
            hideAcquisitionKeyboard()
            acquisitionControl("Connect")
            val code = requireNotNull(onElement(30000) { textAsString()?.matches(Regex("[0-9A-F]{8}")) == true }.text)
            File(context.filesDir, "refresh-review.json").writeText(JSONObject().put("userCode", code).toString())
            acknowledge("refresh-approved")
            onElement(30000) { contentDescription == "Switch server" }
            val initial = storedDeviceCredential(context, serverId, origin)
            val owner = identity(initial)
            assertFalse(owner.getBoolean("admin"))
            assertFalse(owner.getBoolean("unlocked"))
            val device = UiDevice.getInstance(instrumentation)
            device.pressHome()
            assertTrue(device.wait(Until.gone(By.pkg(context.packageName)), 10000))
            record("refresh-ready.json")
            acknowledge("refresh-expired")
            val api = PlaybackApi(origin, "Bearer ${initial.accessToken}", owner.getString("profile_id"), initial.sessionId, owner.getString("permissions_version"))
            val current = api.request("/api/v1/auth/me")
            assertEquals(initial.sessionId, current.getString("session_id"))
            assertEquals(owner.getString("profile_id"), current.getString("profile_id"))
            assertFalse(current.getBoolean("admin"))
            assertFalse(current.getBoolean("unlocked"))
            val saved = storedDeviceCredential(context, serverId, origin)
            assertTrue(initial.accessToken != saved.accessToken)
            assertTrue(initial.refreshToken != saved.refreshToken)
            record("refresh-background.json")
        } catch (error: Throwable) {
            acquisitionDiagnostics("device-refresh-background-failure")
            throw error
        }
    }

    @Test fun anExpiredAccessCredentialRenewsAfterProcessRestart() = uiAutomator {
        try {
            val previous = JSONObject(File(context.filesDir, "refresh-background.json").readText())
            launch()
            onElement(30000) { contentDescription == "Server URL" }
            acquisitionControl("Connect to $origin")
            onElement(30000) { contentDescription == "Switch server" }
            val current = record("refresh-restarted.json")
            assertEquals(previous.getString("sessionId"), current.getString("sessionId"))
            assertTrue(previous.getString("accessSha256") != current.getString("accessSha256"))
            assertTrue(previous.getString("refreshSha256") != current.getString("refreshSha256"))
        } catch (error: Throwable) {
            acquisitionDiagnostics("device-refresh-restart-failure")
            throw error
        }
    }

    @Test fun aReplayedRefreshRequiresNewConsentAndClearsTheStoredCredential() = uiAutomator {
        try {
            launch()
            onElement(30000) { contentDescription == "Server URL" }
            acquisitionControl("Connect to $origin")
            onElement(30000) { textAsString()?.matches(Regex("[0-9A-F]{8}")) == true }
            assertNull(CredentialStore(context).read(serverId, origin))
            File(context.filesDir, "refresh-revoked.json").writeText(JSONObject().put("credentialAbsent", true).toString())
        } catch (error: Throwable) {
            acquisitionDiagnostics("device-refresh-replay-failure")
            throw error
        }
    }
}
