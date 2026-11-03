package net.foxytail.media

import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import java.io.File
import java.net.URI
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ServerDiscoveryTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val context get() = instrumentation.targetContext
    private val device get() = UiDevice.getInstance(instrumentation)
    private fun argument(name: String) = requireNotNull(InstrumentationRegistry.getArguments().getString(name))
    private fun launch() { device.executeShellCommand("am start -W -f 0x34000000 -n ${context.packageName}/net.foxytail.media.MainActivity") }

    private fun advertisement(id: String): AutoCloseable {
        val manager = context.getSystemService(NsdManager::class.java)
        val registered = CountDownLatch(1)
        val removed = CountDownLatch(1)
        val failure = AtomicReference<String?>()
        val listener = object : NsdManager.RegistrationListener {
            override fun onServiceRegistered(info: NsdServiceInfo) { registered.countDown() }
            override fun onRegistrationFailed(info: NsdServiceInfo, code: Int) { failure.set("Registration failed: $code"); registered.countDown() }
            override fun onServiceUnregistered(info: NsdServiceInfo) { removed.countDown() }
            override fun onUnregistrationFailed(info: NsdServiceInfo, code: Int) { failure.set("Unregistration failed: $code"); removed.countDown() }
        }
        val origin = argument("serverUrl")
        val service = NsdServiceInfo().apply {
            serviceName = "Foxytail verification-${UUID.randomUUID()}"
            serviceType = "_foxytail._tcp."
            port = URI(origin).port.takeIf { it > 0 } ?: 443
            setAttribute("api", "1")
            setAttribute("id", id)
            setAttribute("url", origin)
            setAttribute("name", "Discovery verification")
        }
        manager.registerService(service, NsdManager.PROTOCOL_DNS_SD, listener)
        assertTrue("DNS-SD registration timed out", registered.await(5, TimeUnit.SECONDS))
        assertNull(failure.get())
        return AutoCloseable {
            manager.unregisterService(listener)
            assertTrue("DNS-SD unregistration timed out", removed.await(5, TimeUnit.SECONDS))
            assertNull(failure.get())
        }
    }

    private fun waitForHost(name: String) {
        val marker = File(context.filesDir, name)
        val deadline = SystemClock.elapsedRealtime() + 20000
        while (!marker.exists() && SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(100)
        assertTrue("The host did not release $name", marker.exists())
    }

    @Test fun discoveredServerWaitsForExplicitConnectAndConsent() = uiAutomator {
        try {
            advertisement(argument("serverId")).use {
                launch()
                onElement(30000) { contentDescription == "Server URL" }
                File(context.filesDir, "discovery-prepared").writeText("ready")
                acquisitionControl("Find servers")
                onElement(10000) { contentDescription == "Cancel search" }
                onElement(30000) { contentDescription == "Find servers" && isEnabled }
                acquisitionControl("Use ${argument("serverUrl")}")
                onElement(10000) { contentDescription == "Server URL" && textAsString() == argument("serverUrl") }
                assertEquals("[]", ServerStore(context).list())
                assertNull(CredentialStore(context).read(argument("serverId"), argument("serverUrl")))
                File(context.filesDir, "discovery-selected").writeText("ready")
                waitForHost("discovery-connect")
                acquisitionControl("Connect", upward = true)
                val code = requireNotNull(onElement(30000) { textAsString()?.matches(Regex("[0-9A-F]{8}")) == true }.text)
                assertNull(CredentialStore(context).read(argument("serverId"), argument("serverUrl")))
                File(context.filesDir, "discovery-review.json").writeText(JSONObject().put("userCode", code).toString())
                waitForHost("discovery-approved")
                onElement(30000) { contentDescription == "Switch server" }
                val credential = storedDeviceCredential(context, argument("serverId"), argument("serverUrl"))
                val digest = MessageDigest.getInstance("SHA-256").digest(credential.accessToken.toByteArray(Charsets.UTF_8)).joinToString("") { byte -> "%02x".format(byte) }
                File(context.filesDir, "discovery-connected.json").writeText(JSONObject().put("sessionId", credential.sessionId).put("credentialSha256", digest).toString())
            }
        } catch (error: Throwable) { acquisitionDiagnostics("discovery-connection-failure"); throw error }
    }

    @Test fun forgedDiscoveryIdentityCannotSaveOrPair() = uiAutomator {
        try {
            advertisement(UUID.randomUUID().toString()).use {
                launch()
                onElement(30000) { contentDescription == "Server URL" }
                acquisitionControl("Find servers")
                onElement(10000) { contentDescription == "Cancel search" }
                onElement(30000) { contentDescription == "Find servers" && isEnabled }
                acquisitionControl("Use ${argument("serverUrl")}")
                acquisitionControl("Connect", upward = true)
                onElement(30000) { textAsString()?.contains("Server identity does not match the discovered server") == true }
                assertEquals("[]", ServerStore(context).list())
                assertNull(CredentialStore(context).read(argument("serverId"), argument("serverUrl")))
            }
        } catch (error: Throwable) { acquisitionDiagnostics("discovery-forgery-failure"); throw error }
    }

    @Test fun conflictingAdvertisementsCannotChooseAnIdentity() = uiAutomator {
        try {
            advertisement(argument("serverId")).use {
                advertisement(UUID.randomUUID().toString()).use {
                    launch()
                    onElement(30000) { contentDescription == "Server URL" }
                    acquisitionControl("Find servers")
                    onElement(10000) { contentDescription == "Cancel search" }
                    onElement(30000) { contentDescription == "Find servers" && isEnabled }
                    onElement(10000) { textAsString()?.let { value -> value.contains("Conflicting server identities") && value.contains(argument("serverUrl")) } == true }
                    assertEquals("[]", ServerStore(context).list())
                    assertNull(CredentialStore(context).read(argument("serverId"), argument("serverUrl")))
                }
            }
        } catch (error: Throwable) { acquisitionDiagnostics("discovery-conflict-failure"); throw error }
    }

    @Test fun cancellationAndBackgroundingStopDiscoveryBeforeAnotherSearch() = uiAutomator {
        try {
            launch()
            onElement(30000) { contentDescription == "Server URL" }
            hideAcquisitionKeyboard()
            acquisitionControl("Find servers")
            acquisitionControl("Cancel search")
            onElement(10000) { contentDescription == "Find servers" && isEnabled }
            acquisitionControl("Find servers")
            onElement(10000) { contentDescription == "Cancel search" }
            assertTrue(device.pressHome())
            device.waitForIdle()
            launch()
            onElement(30000) { contentDescription == "Find servers" && isEnabled }
            hideAcquisitionKeyboard()
            acquisitionControl("Find servers")
            acquisitionControl("Cancel search")
            onElement(10000) { contentDescription == "Find servers" && isEnabled }
            assertEquals("[]", ServerStore(context).list())
        } catch (error: Throwable) { acquisitionDiagnostics("discovery-cancellation-failure"); throw error }
    }
}
