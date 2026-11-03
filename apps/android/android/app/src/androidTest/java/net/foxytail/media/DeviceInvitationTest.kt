package net.foxytail.media

import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import java.io.File
import java.security.MessageDigest
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DeviceInvitationTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val context get() = instrumentation.targetContext
    private fun argument(name: String) = requireNotNull(InstrumentationRegistry.getArguments().getString(name))

    private fun launch() {
        UiDevice.getInstance(instrumentation).executeShellCommand("am start -W -f 0x34000000 -n ${context.packageName}/net.foxytail.media.MainActivity")
    }

    private fun fingerprint(): String {
        val token = storedDeviceCredential(context, argument("serverId"), argument("serverUrl")).accessToken
        return MessageDigest.getInstance("SHA-256").digest(token.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }

    @Test
    fun invitationWaitsForConsentBeforeSavingCredentials() = uiAutomator {
        try {
            launch()
            val input = File(context.filesDir, "invitation-input.json")
            val invitation = JSONObject(input.readText()).getString("invitationUri")
            assertTrue("The private invitation input was not removed", input.delete())
            onElement(30000) { contentDescription == "Server URL" }.setText(invitation)
            hideAcquisitionKeyboard()
            acquisitionControl("Connect")
            val code = requireNotNull(onElement(30000) { textAsString()?.matches(Regex("[0-9A-F]{8}")) == true }.text)
            assertNull(CredentialStore(context).read(argument("serverId"), argument("serverUrl")))
            File(context.filesDir, "invitation-review.json").writeText(JSONObject().put("userCode", code).toString())
            val approved = File(context.filesDir, "invitation-approved")
            val deadline = SystemClock.elapsedRealtime() + 20000
            while (!approved.exists() && SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(100)
            assertTrue("The host did not approve the reviewed invitation", approved.exists())
            onElement(30000) { contentDescription == "Switch server" }
            File(context.filesDir, "invitation-stored.json").writeText(JSONObject().put("credentialSha256", fingerprint()).toString())
        } catch (error: Throwable) {
            acquisitionDiagnostics("invitation-pairing-failure")
            throw error
        }
    }

    @Test
    fun aRestartRestoresTheInvitationCredential() = uiAutomator {
        try {
            val previous = JSONObject(File(context.filesDir, "invitation-stored.json").readText())
            launch()
            onElement(30000) { contentDescription == "Server URL" }
            acquisitionControl("Connect to ${argument("serverUrl")}")
            onElement(30000) { contentDescription == "Switch server" }
            val current = fingerprint()
            assertEquals(previous.getString("credentialSha256"), current)
            File(context.filesDir, "invitation-restored.json").writeText(JSONObject().put("credentialSha256", current).toString())
        } catch (error: Throwable) {
            acquisitionDiagnostics("invitation-reconnection-failure")
            throw error
        }
    }
}
