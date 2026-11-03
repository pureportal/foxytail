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
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class PairingRecoveryTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val context get() = instrumentation.targetContext
    private val arguments get() = InstrumentationRegistry.getArguments()
    private fun argument(name: String) = requireNotNull(arguments.getString(name))

    private fun launch() {
        UiDevice.getInstance(instrumentation).executeShellCommand("am start -W -f 0x34000000 -n ${context.packageName}/net.foxytail.media.MainActivity")
    }

    private fun barrier(ready: String, acknowledged: String) {
        File(context.filesDir, ready).writeText("ready")
        val reply = File(context.filesDir, acknowledged)
        val deadline = SystemClock.elapsedRealtime() + 20000
        while (!reply.exists() && SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(100)
        assertTrue("The host did not acknowledge $ready", reply.exists())
    }

    private fun record(name: String) {
        val token = storedDeviceCredential(context, argument("serverId"), argument("serverUrl")).accessToken
        val fingerprint = MessageDigest.getInstance("SHA-256").digest(token.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
        File(context.filesDir, name).writeText(JSONObject().put("credentialSha256", fingerprint).toString())
    }

    private fun recordCancellation(code: String) {
        assertTrue("A cancelled credential remains readable", CredentialStore(context).read(argument("serverId"), argument("serverUrl")) == null)
        File(context.filesDir, "pairing-cancelled.json").writeText(JSONObject().put("userCode", code).put("credentialAbsent", true).toString())
    }

    @Test
    fun aPendingChallengeCanBeCancelled() = uiAutomator {
        try {
            launch()
            onElement(30000) { contentDescription == "Server URL" }.setText(argument("serverUrl"))
            hideAcquisitionKeyboard()
            acquisitionControl("Connect")
            val code = requireNotNull(onElement(30000) { textAsString()?.matches(Regex("[0-9A-F]{8}")) == true }.text)
            acquisitionControl("Cancel pairing")
            onElement(30000) { contentDescription == "Connect" && isEnabled }
            onElement(10000) { contentDescription == "Server URL" && isEnabled }
            recordCancellation(code)
        } catch (error: Throwable) {
            acquisitionDiagnostics("pairing-pending-cancel-failure")
            throw error
        }
    }

    @Test
    fun aFailedDiskWriteCanBeCancelled() = uiAutomator {
        try {
            launch()
            onElement(30000) { contentDescription == "Server URL" }.setText(argument("serverUrl"))
            hideAcquisitionKeyboard()
            acquisitionControl("Connect")
            val code = requireNotNull(onElement(30000) { textAsString()?.matches(Regex("[0-9A-F]{8}")) == true }.text)
            barrier("pairing-write-ready", "pairing-write-approved")
            onElement(30000) { textAsString() == "Credential could not be stored" }
            onElement(10000) { contentDescription == "Retry connection" && isEnabled }
            assertFalse(File(context.applicationInfo.dataDir, "shared_prefs/foxytail-credentials.xml").exists())
            assertTrue("A failed credential write remains readable", CredentialStore(context).read(argument("serverId"), argument("serverUrl")) == null)
            barrier("pairing-write-failed", "pairing-write-restored")
            acquisitionControl("Cancel pairing")
            onElement(30000) { contentDescription == "Connect" && isEnabled }
            recordCancellation(code)
        } catch (error: Throwable) {
            acquisitionDiagnostics("pairing-issued-cancel-failure")
            throw error
        }
    }

    @Test
    fun aFailedDiskWriteRetriesTheReceivedApproval() = uiAutomator {
        try {
            launch()
            onElement(30000) { contentDescription == "Server URL" }.setText(argument("serverUrl"))
            hideAcquisitionKeyboard()
            acquisitionControl("Connect")
            onElement(30000) { textAsString()?.matches(Regex("[0-9A-F]{8}")) == true }
            barrier("pairing-write-ready", "pairing-write-approved")
            onElement(30000) { textAsString() == "Credential could not be stored" }
            onElement(10000) { contentDescription == "Retry connection" && isEnabled }
            assertFalse(File(context.applicationInfo.dataDir, "shared_prefs/foxytail-credentials.xml").exists())
            assertTrue("A failed credential write remains readable", CredentialStore(context).read(argument("serverId"), argument("serverUrl")) == null)
            barrier("pairing-write-failed", "pairing-write-restored")
            acquisitionControl("Retry connection")
            onElement(30000) { contentDescription == "Switch server" }
            assertTrue(File(context.applicationInfo.dataDir, "shared_prefs/foxytail-credentials.xml").isFile)
            assertNotNull(CredentialStore(context).read(argument("serverId"), argument("serverUrl")))
            record("pairing-write-recovered.json")
        } catch (error: Throwable) {
            acquisitionDiagnostics("pairing-write-failure")
            throw error
        }
    }

    @Test
    fun aFreshProcessReusesTheDurableCredential() = uiAutomator {
        try {
            val previous = JSONObject(File(context.filesDir, "pairing-write-recovered.json").readText())
            launch()
            onElement(30000) { contentDescription == "Server URL" }
            acquisitionControl("Connect to ${argument("serverUrl")}")
            onElement(30000) { contentDescription == "Switch server" }
            record("pairing-write-reopened.json")
            val current = JSONObject(File(context.filesDir, "pairing-write-reopened.json").readText())
            assertEquals(previous.getString("credentialSha256"), current.getString("credentialSha256"))
        } catch (error: Throwable) {
            acquisitionDiagnostics("pairing-reopen-failure")
            throw error
        }
    }
}
