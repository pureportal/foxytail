package net.foxytail.media

import android.content.pm.PackageManager
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import androidx.test.uiautomator.onElement
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import java.io.File
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class RequestScopesTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val context get() = instrumentation.targetContext
    private val arguments get() = InstrumentationRegistry.getArguments()
    private val http = OkHttpClient.Builder().followRedirects(false).callTimeout(10, TimeUnit.SECONDS).build()
    private fun argument(name: String) = requireNotNull(arguments.getString(name))
    private fun requests(): JSONArray {
        val token = storedDeviceCredential(context, argument("serverId"), argument("serverUrl")).accessToken
        return http.newCall(Request.Builder().url(argument("serverUrl") + "/api/v1/requests?limit=100").header("Authorization", "Bearer $token").build()).execute().use {
            assertEquals(200, it.code)
            JSONObject(requireNotNull(it.body).string()).getJSONArray("items")
        }
    }
    private fun progress(step: String) {
        File(requireNotNull(context.getExternalFilesDir(null)), "scope-progress.json").writeText(JSONObject().put("step", step).toString())
    }
    private fun UiAutomatorTestScope.enter(label: String, value: String, upward: Boolean = false) {
        revealNativeControl(label, upward, "android.widget.EditText").setText(value)
        onElement(10000) { contentDescription == label && textAsString() == value }
        hideAcquisitionKeyboard()
    }
    @Test
    fun manualEpisodeAndSeasonScopesPersistWithExplicitNumbering() = uiAutomator {
        try {
            progress("Connect")
            openAcquisitionClient()
            acquisitionControl("Requests")
            progress("Existing season scope")
            acquisitionText("Native season request", 10000)
            acquisitionText("Season 4", 10000)
            progress("Enter seasonal episode")
            enter("Title", "Native scoped series", true)
            acquisitionControl("Type: Movie")
            acquisitionOption("Type", "Series")
            assertFalse(onElement(10000) { contentDescription == "Request" && !isEnabled }.accessibilityNodeInfo.isEnabled)
            enter("Season", "1001")
            enter("Episode", "003")
            assertFalse(onElement(10000) { contentDescription == "Request" && !isEnabled }.accessibilityNodeInfo.isEnabled)
            acquisitionText("Enter a season from 0 to 1,000.", 10000)
            enter("Season", "02", true)
            progress("Request season episode")
            acquisitionControl("Request")
            acquisitionText("Native scoped series", 10000)
            acquisitionText("Season 2, episode 3", 10000)
            progress("Wait for episode form reset")
            revealNativeControl("Title", true, "android.widget.EditText")
            onElement(10000) { contentDescription == "Title" && textAsString().isNullOrEmpty() }
            val series = requests().let { values -> (0 until values.length()).map { values.getJSONObject(it) }.single { it.getString("title") == "Native scoped series" } }
            assertEquals("episode", series.getJSONObject("scope").getString("type"))
            assertEquals(2, series.getJSONObject("scope").getInt("season"))
            assertEquals(3, series.getJSONObject("scope").getInt("episode"))
            progress("Enter manual season")
            enter("Title", "Native scoped season", true)
            acquisitionControl("Scope: Episode")
            acquisitionOption("Scope", "Season")
            enter("Season", "0")
            enter("Episodes", "1-3,3")
            assertFalse(onElement(10000) { contentDescription == "Request" && !isEnabled }.accessibilityNodeInfo.isEnabled)
            acquisitionText("Enter unique episode numbers or ranges from 1 to 10,000, such as 1-12, 14.", 10000)
            progress("Correct overlapping episode list")
            enter("Episodes", "1,3")
            onElement(10000) { contentDescription == "Request" && isEnabled }
            progress("Request manual season")
            acquisitionControl("Request")
            acquisitionText("Native scoped season", 10000)
            progress("Wait for season form reset")
            revealNativeControl("Title", true, "android.widget.EditText")
            onElement(10000) { contentDescription == "Title" && textAsString().isNullOrEmpty() }
            val season = requests().let { values -> (0 until values.length()).map { values.getJSONObject(it) }.single { it.getString("title") == "Native scoped season" } }
            assertEquals("season", season.getJSONObject("scope").getString("type"))
            assertEquals(0, season.getJSONObject("scope").getInt("season"))
            acquisitionControl("View episodes for Native scoped season")
            revealNativeControl("Season 0, episode 1, Missing")
            onElement(10000) { contentDescription == "Season 0, episode 1, Missing" && isVisibleToUser }
            if (context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)) {
                val device = UiDevice.getInstance(instrumentation)
                assertTrue(device.pressDPadDown())
                assertTrue("The remote did not focus the next requested episode", device.wait(Until.hasObject(By.desc("Season 0, episode 3, Missing").focused(true)), 5000))
            } else {
                revealNativeControl("Season 0, episode 3, Missing")
            }
            onElement(10000) { contentDescription == "Season 0, episode 3, Missing" && isVisibleToUser }
            acquisitionDiagnostics("manual-season-episodes")
            acquisitionControl("Back to requests")
            enter("Title", "Native scoped anime", true)
            acquisitionControl("Type: Series")
            acquisitionOption("Type", "Anime")
            revealNativeControl("Numbering: Absolute")
            enter("Episode", "17")
            progress("Request absolute episode")
            acquisitionControl("Request")
            acquisitionText("Native scoped anime", 10000)
            acquisitionText("Absolute episode 17", 10000)
            val anime = requests().let { values -> (0 until values.length()).map { values.getJSONObject(it) }.single { it.getString("title") == "Native scoped anime" } }
            assertEquals("absolute_episode", anime.getJSONObject("scope").getString("type"))
            assertEquals(17, anime.getJSONObject("scope").getInt("episode"))
            assertTrue(!anime.getJSONObject("scope").has("season"))
            progress("Manual scopes verified")
            acquisitionDiagnostics("manual-scopes")
        } catch (error: Throwable) {
            progress("Failed ${error.javaClass.simpleName}")
            try { acquisitionDiagnostics("manual-scopes-failure") } catch (diagnosticError: Throwable) { error.addSuppressed(diagnosticError) }
            throw error
        }
    }
}
