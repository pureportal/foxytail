package net.foxytail.media

import android.content.pm.PackageManager
import android.os.Bundle
import android.os.SystemClock
import android.widget.TextView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import androidx.test.uiautomator.onElement
import androidx.test.uiautomator.uiAutomator
import java.io.File
import java.net.URLEncoder
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ReleasePaginationTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val context get() = instrumentation.targetContext
    private val arguments get() = InstrumentationRegistry.getArguments()
    private val http = OkHttpClient.Builder().followRedirects(false).callTimeout(10, TimeUnit.SECONDS).build()
    private val pages = JSONArray()
    private fun argument(name: String) = requireNotNull(arguments.getString(name))
    private fun releases(query: String = ""): JSONObject {
        val token = storedDeviceCredential(context, argument("serverId"), argument("serverUrl")).accessToken
        val route = argument("serverUrl") + "/api/v1/requests/" + argument("requestId") + "/releases" + query
        return http.newCall(Request.Builder().url(route).header("Authorization", "Bearer $token").build()).execute().use {
            assertEquals(200, it.code)
            JSONObject(requireNotNull(it.body).string())
        }
    }
    private fun progress(step: String) {
        val result = JSONObject().put("step", step).put("pages", pages)
        File(requireNotNull(context.getExternalFilesDir(null)), "release-pagination-progress.json").writeText(result.toString(2))
        instrumentation.sendStatus(2, Bundle().apply { putString("foxytail_phase", step) })
    }
    private fun waitStored(count: Int): JSONObject {
        val deadline = SystemClock.elapsedRealtime() + 30000
        while (SystemClock.elapsedRealtime() < deadline) {
            val page = releases()
            if (page.optJSONObject("search")?.optInt("loaded") == count) return page
            SystemClock.sleep(100)
        }
        throw AssertionError("Provider search did not store $count releases")
    }
    private fun UiAutomatorTestScope.showPage(page: JSONObject, index: Int) {
        val items = page.getJSONArray("items")
        val first = items.getJSONObject(0).getJSONObject("release").getString("title")
        acquisitionText(first)
        var mounted = 0
        inspectNativeViews { view ->
            if (view is TextView && view.text.toString().startsWith(argument("requestTitle") + ".FLAC-")) mounted++
        }
        assertTrue("Release rows were not bounded: $mounted", mounted in 1..50)
        pages.put(JSONObject().put("page", index).put("first", first).put("storedRows", items.length()).put("mountedRows", mounted))
        progress("Release page $index verified")
    }
    private fun waitForPage(page: JSONObject) {
        val title = page.getJSONArray("items").getJSONObject(0).getJSONObject("release").getString("title")
        val deadline = SystemClock.elapsedRealtime() + 10000
        while (SystemClock.elapsedRealtime() < deadline) {
            var rendered = false
            inspectNativeViews { view ->
                if (view is TextView && view.isAttachedToWindow && view.text.toString() == title) rendered = true
            }
            if (rendered) return
            SystemClock.sleep(25)
        }
        throw AssertionError("Release page did not render $title")
    }

    @Test
    fun providerContinuationUsesEveryStoredOffset() = uiAutomator {
        try {
            progress("Connect")
            openAcquisitionClient()
            acquisitionControl("Requests")
            acquisitionText(argument("requestTitle"))
            acquisitionControl("Choose release")
            acquisitionControl("Format: Any")
            acquisitionOption("Format", "FLAC")
            acquisitionControl("Search releases")
            waitStored(100)
            for (count in listOf(200, 300, 400, 500, 600, 607)) {
                progress("Find more releases: $count")
                acquisitionControl("Find more releases", true)
                waitStored(count)
            }
            onElement(15000) { contentDescription == "Search releases" && isEnabled }
            assertNull(onElementOrNull(500) { contentDescription == "Find more releases" })
            val complete = releases()
            assertTrue(complete.getJSONObject("search").isNull("next_offset"))
            assertEquals(607, complete.getJSONObject("search").getInt("loaded"))
            showPage(complete, 0)
            progress("Native provider continuation verified")
            acquisitionDiagnostics("provider-continuation")
        } catch (error: Throwable) {
            progress("Failed ${error.javaClass.simpleName}")
            try { acquisitionDiagnostics("provider-continuation-failure") } catch (diagnosticError: Throwable) { error.addSuppressed(diagnosticError) }
            throw error
        }
    }

    @Test
    fun storedPagesPreserveSelectionAndReopen() = uiAutomator {
        val device = UiDevice.getInstance(instrumentation)
        val television = context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
        try {
            progress("Connect to stored review")
            openAcquisitionClient()
            acquisitionControl("Requests")
            acquisitionText(argument("requestTitle"))
            acquisitionControl("Choose release")
            val complete = releases()
            assertEquals(607, complete.getJSONObject("search").getInt("loaded"))
            val search = complete.getJSONObject("search").getString("id")
            var page = releases("?search_id=$search&limit=50")
            val expected = mutableListOf<JSONObject>()
            val visited = mutableSetOf<String>()
            for (index in 0 until 13) {
                expected.add(page)
                showPage(page, index)
                val items = page.getJSONArray("items")
                assertEquals(if (index == 12) 7 else 50, items.length())
                for (position in 0 until items.length()) assertTrue(visited.add(items.getJSONObject(position).getString("id")))
                if (index < 12) {
                    val cursor = URLEncoder.encode(page.getString("next_cursor"), "UTF-8")
                    page = releases("?search_id=$search&limit=50&cursor=$cursor")
                    if (television && index == 1) {
                        focusTelevisionControl(revealNativeControl("Previous releases", true))
                        assertTrue(device.pressDPadDown())
                        assertTrue("Remote did not reach Next releases", device.wait(Until.hasObject(By.desc("Next releases").focused(true)), 5000))
                        assertTrue(device.pressDPadCenter())
                    } else acquisitionControl("Next releases", true)
                    waitForPage(page)
                }
            }
            assertEquals(607, visited.size)
            assertTrue(page.isNull("next_cursor"))
            acquisitionText(page.getJSONArray("items").getJSONObject(6).getJSONObject("release").getString("title"))
            revealNativeControl("Previous releases", true)
            onElement(10000) { contentDescription == "Next releases" && !isEnabled }
            acquisitionControl("Previous releases")
            waitForPage(expected[11])
            showPage(expected[11], 11)
            acquisitionControl("Select release")
            onElement(10000) { contentDescription == "Back to releases" }
            acquisitionText(expected[11].getJSONArray("items").getJSONObject(0).getJSONObject("release").getString("title"))
            acquisitionControl("Back to releases", true)
            showPage(expected[11], 11)
            acquisitionControl("Close release review", true)
            acquisitionControl("Choose release")
            showPage(expected[0], 0)
            revealNativeControl("Next releases", true)
            onElement(10000) { contentDescription == "Previous releases" && !isEnabled }
            assertFalse(releases().getJSONObject("search").isNull("id"))
            progress("Native release pagination verified")
            acquisitionDiagnostics("release-pagination")
        } catch (error: Throwable) {
            progress("Failed ${error.javaClass.simpleName}")
            try { acquisitionDiagnostics("release-pagination-failure") } catch (diagnosticError: Throwable) { error.addSuppressed(diagnosticError) }
            throw error
        }
    }
}
