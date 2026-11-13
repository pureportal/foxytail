package net.foxytail.media

import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Until
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import java.io.File
import java.util.concurrent.TimeUnit
import java.util.regex.Pattern
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ServerConnectionsTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val context get() = instrumentation.targetContext
    private val arguments get() = InstrumentationRegistry.getArguments()
    private val http = OkHttpClient.Builder().followRedirects(false).callTimeout(10, TimeUnit.SECONDS).build()
    private fun argument(name: String) = requireNotNull(arguments.getString(name))
    private fun entries() = JSONArray(ServerStore(context).list())

    private fun launch() {
        UiDevice.getInstance(instrumentation).executeShellCommand("am start -W -f 0x34000000 -n ${context.packageName}/net.foxytail.media.MainActivity")
    }

    private fun UiAutomatorTestScope.connect(origin: String) {
        if (onElementOrNull(500) { isVisibleToUser && contentDescription == "Switch server" } != null)
            acquisitionControl("Switch server")
        onElement(30000) { isVisibleToUser && contentDescription == "Server URL" }.setText(origin)
        hideAcquisitionKeyboard()
        onElement(15000) { isVisibleToUser && isEnabled && contentDescription == "Connect" }.click()
        onElement(30000) { contentDescription == "Switch server" }
    }

    private fun status(origin: String, token: String) = http.newCall(Request.Builder()
        .url("$origin/api/v1/auth/me").header("Authorization", "Bearer $token").build()).execute().use { it.code }

    private fun UiAutomatorTestScope.confirm(label: String) {
        val button = UiDevice.getInstance(instrumentation).wait(
            Until.findObject(By.clazz("android.widget.Button").text(Pattern.compile(Pattern.quote(label), Pattern.CASE_INSENSITIVE))),
            10000,
        )
        checkNotNull(button) { "Confirmation was not visible: $label" }.click()
    }

    private fun barrier(ready: String, active: String) {
        File(context.filesDir, ready).writeText("ready")
        val acknowledgement = File(context.filesDir, active)
        val deadline = SystemClock.elapsedRealtime() + 20000
        while (!acknowledgement.exists() && SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(100)
        assertTrue("The host did not change fixture connectivity", acknowledgement.exists())
    }

    @Test
    fun pairedAddressesAndIdentitiesKeepTheirCredentialsSeparated() = uiAutomator {
        try {
            val primary = argument("serverUrl")
            val alias = argument("aliasUrl")
            val secondary = argument("secondaryUrl")
            val primaryId = argument("primaryId")
            val secondaryId = argument("secondaryId")
            launch()
            connect(primary)
            val first = requireNotNull(storedCredential(context, primaryId, primary))
            assertNull(storedCredential(context, primaryId, alias))
            acquisitionControl("Switch server")
            val invalidTls = argument("invalidTlsUrl")
            onElement(10000) { contentDescription == "Server URL" }.setText(invalidTls)
            hideAcquisitionKeyboard()
            acquisitionControl("Connect")
            onElement(15000) { textAsString() == "Server certificate could not be verified" }
            assertEquals(1, entries().length())
            assertEquals(first, storedCredential(context, primaryId, primary))
            assertNull(storedCredential(context, primaryId, invalidTls))
            acquisitionControl("Options for $primary")
            acquisitionControl("Change address")
            onElement(10000) { contentDescription == "New server URL" }.setText(secondary)
            hideAcquisitionKeyboard()
            acquisitionControl("Connect at new address")
            onElement(15000) { textAsString()?.contains("Server identity changed") == true }
            assertEquals(1, entries().length())
            assertNull(storedCredential(context, secondaryId, secondary))
            assertEquals(first, storedCredential(context, primaryId, primary))
            acquisitionControl("Options for $primary")
            acquisitionControl("Change address")
            onElement(10000) { contentDescription == "New server URL" }.setText(alias)
            hideAcquisitionKeyboard()
            acquisitionControl("Connect at new address")
            onElement(30000) { contentDescription == "Switch server" }
            val second = requireNotNull(storedCredential(context, primaryId, alias))
            assertNotEquals(first, second)
            assertEquals(first, storedCredential(context, primaryId, primary))
            connect(secondary)
            val third = requireNotNull(storedCredential(context, secondaryId, secondary))
            assertEquals(3, entries().length())
            assertEquals(200, status(primary, first))
            assertEquals(200, status(alias, second))
            assertEquals(200, status(secondary, third))
            assertEquals(401, status(secondary, first))
            assertEquals(401, status(primary, third))
            val saved = ServerStore(context).list()
            assertFalse(saved.contains(first))
            assertFalse(saved.contains(second))
            assertFalse(saved.contains(third))
            acquisitionControl("Switch server")
        } catch (error: Throwable) {
            acquisitionDiagnostics("server-addresses-failure")
            throw error
        }
    }

    @Test
    fun anOfflineChooserRetainsAddressesAndReconnectsWithoutPairingAgain() = uiAutomator {
        val primary = argument("serverUrl")
        val primaryId = argument("primaryId")
        val credential = requireNotNull(storedCredential(context, primaryId, primary))
        try {
            launch()
            onElement(30000) { contentDescription == "Switch server" }
            acquisitionControl("Switch server")
            onElement(30000) { contentDescription == "Server URL" }
            barrier("servers-offline-ready", "servers-offline-active")
            acquisitionControl("Connect to $primary")
            onElement(15000) { textAsString() == "Server is unavailable" }
            assertEquals(3, entries().length())
            assertEquals(credential, storedCredential(context, primaryId, primary))
            acquisitionControl("Options for $primary")
            acquisitionControl("Rename")
            onElement(10000) { contentDescription == "Server name" }.setText("Uncommitted")
            hideAcquisitionKeyboard()
            acquisitionControl("Cancel")
            val previousName = (0 until entries().length()).map { entries().getJSONObject(it) }
                .single { it.getString("origin") == primary }.getString("name")
            assertNotEquals("Uncommitted", previousName)
            acquisitionControl("Options for $primary")
            acquisitionControl("Rename")
            onElement(10000) { contentDescription == "Server name" }.setText(" ")
            hideAcquisitionKeyboard()
            onElement(10000) { contentDescription == "Save name" && !isEnabled }
            onElement(10000) { contentDescription == "Server name" }.setText("  Living room  ")
            hideAcquisitionKeyboard()
            acquisitionControl("Save name")
            onElement(10000) { textAsString() == "Living room" }
            assertEquals("Living room", (0 until entries().length()).map { entries().getJSONObject(it) }
                .single { it.getString("origin") == primary }.getString("name"))
            assertEquals(3, entries().length())
            assertEquals(credential, storedCredential(context, primaryId, primary))
            barrier("servers-online-ready", "servers-online-active")
            acquisitionControl("Connect to $primary")
            onElement(30000) { contentDescription == "Switch server" }
            assertEquals(credential, storedCredential(context, primaryId, primary))
            acquisitionControl("Switch server")
            acquisitionControl("Options for $primary")
            acquisitionControl("Rename")
            assertEquals("Living room", revealNativeControl("Server name").text)
            hideAcquisitionKeyboard()
            acquisitionControl("Cancel")
            assertEquals("Living room", (0 until entries().length()).map { entries().getJSONObject(it) }
                .single { it.getString("origin") == primary }.getString("name"))
        } catch (error: Throwable) {
            acquisitionDiagnostics("server-offline-failure")
            throw error
        } finally {
            for (name in listOf("servers-offline-ready", "servers-offline-active", "servers-online-ready", "servers-online-active"))
                File(context.filesDir, name).delete()
        }
    }

    @Test
    fun forgettingOneServerRemovesItsAddressesWithoutRemovingAnotherServer() = uiAutomator {
        val primary = argument("serverUrl")
        val primaryId = argument("primaryId")
        val secondary = argument("secondaryUrl")
        val secondaryId = argument("secondaryId")
        val retained = requireNotNull(storedCredential(context, secondaryId, secondary))
        try {
            launch()
            onElement(30000) { contentDescription == "Switch server" }
            acquisitionControl("Switch server")
            onElement(30000) { contentDescription == "Server URL" }
            acquisitionControl("Options for $primary")
            acquisitionControl("Forget server")
            confirm("Cancel")
            assertEquals(3, entries().length())
            assertNotNull(storedCredential(context, primaryId, primary))
            acquisitionControl("Options for $primary")
            acquisitionControl("Forget server")
            confirm("Forget server")
            val deadline = SystemClock.elapsedRealtime() + 10000
            while (entries().length() != 1 && SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(100)
            assertEquals(1, entries().length())
            assertNull(storedCredential(context, primaryId, primary))
            assertNull(storedCredential(context, primaryId, argument("aliasUrl")))
            assertEquals(retained, storedCredential(context, secondaryId, secondary))
            acquisitionControl("Connect to $secondary")
            onElement(30000) { contentDescription == "Switch server" }
            assertEquals(retained, storedCredential(context, secondaryId, secondary))
            acquisitionControl("Switch server")
        } catch (error: Throwable) {
            acquisitionDiagnostics("server-forgetting-failure")
            throw error
        }
    }

    @Test
    fun corruptSavedAddressesRequireAnExplicitReset() = uiAutomator {
        val secondaryId = argument("secondaryId")
        val secondary = argument("secondaryUrl")
        try {
            assertNotNull(storedCredential(context, secondaryId, secondary))
            check(context.getSharedPreferences("foxytail-servers", android.content.Context.MODE_PRIVATE)
                .edit().putString("servers", "not json").commit())
            launch()
            onElement(30000) { textAsString()?.contains("Saved servers could not be read") == true }
            onElement { contentDescription == "Connect" && !isEnabled }
            acquisitionControl("Reset saved servers")
            confirm("Cancel")
            assertNotNull(storedCredential(context, secondaryId, secondary))
            acquisitionControl("Reset saved servers")
            confirm("Reset saved servers")
            onElement(15000) { contentDescription == "Connect" && isEnabled }
            assertEquals(0, entries().length())
            assertNull(storedCredential(context, secondaryId, secondary))
        } catch (error: Throwable) {
            acquisitionDiagnostics("server-reset-failure")
            throw error
        }
    }
}
