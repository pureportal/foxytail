package net.foxytail.media

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.onElement
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import java.io.File
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MusicMetadataTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val context get() = instrumentation.targetContext
    private val device get() = UiDevice.getInstance(instrumentation)
    private val arguments get() = InstrumentationRegistry.getArguments()
    private val http = OkHttpClient.Builder().followRedirects(false).callTimeout(10, TimeUnit.SECONDS).build()
    private fun argument(name: String) = requireNotNull(arguments.getString(name))

    private fun progress(stage: String) {
        val directory = requireNotNull(context.getExternalFilesDir(null))
        File(directory, "music-metadata-progress.json").writeText(JSONObject().put("stage", stage).toString())
    }

    private fun request(path: String, method: String = "GET", payload: JSONObject = JSONObject(), expected: Int = 200): JSONObject {
        val credential = storedDeviceCredential(context, argument("serverId"), argument("serverUrl"))
        val body = if (method == "GET") null else payload.toString().toRequestBody("application/json".toMediaType())
        return http.newCall(Request.Builder().url(argument("serverUrl") + path)
            .header("Authorization", "Bearer ${credential.accessToken}").method(method, body).build()).execute().use {
            assertEquals("Music metadata request failed: $path", expected, it.code)
            val text = it.body?.string().orEmpty()
            if (text.isEmpty()) JSONObject() else JSONObject(text)
        }
    }

    private fun UiAutomatorTestScope.enter(label: String, value: String) {
        revealNativeControl(label).setText(value)
        onElement(10000) { contentDescription == label && textAsString() == value }
        hideAcquisitionKeyboard()
    }

    private fun UiAutomatorTestScope.saved() {
        onElement(15000) { contentDescription == "Save" && !isEnabled }
    }

    @Test
    fun artistAndAlbumEditsPreserveDraftsRestoreSourcesAndKeepAlbumNavigation() = uiAutomator {
        try {
            progress("Connect")
            openAcquisitionClient()
            assertEquals(true, request("/api/v1/me").getBoolean("admin"))
            val artist = request("/api/v1/artists").getJSONArray("items").getJSONObject(0)
            val artistId = artist.getString("id")
            val artistRoute = "/api/v1/music-entities/$artistId/metadata?kind=artist"
            acquisitionControl("Music")
            acquisitionControl("Artists")
            acquisitionControl("Edit artist ${artist.getString("name")}")
            enter("Name", "Unfinished native artist")
            progress("Conflicting edit")
            val initial = request(artistRoute)
            request(artistRoute, "PATCH", JSONObject().put("revision", initial.getLong("revision"))
                .put("overrides", JSONObject().put("name", "Concurrent native artist")))
            acquisitionControl("Save")
            acquisitionText("This entry changed. Reload it before saving.")
            onElement(10000) { contentDescription == "Name" && textAsString() == "Unfinished native artist" }
            acquisitionControl("Discard edits and reload")
            onElement(10000) { contentDescription == "Name" && textAsString() == "Concurrent native artist" }
            enter("Name", "Canonical native artist")
            acquisitionControl("Save")
            saved()
            acquisitionControl("Close", true)
            acquisitionControl("Canonical native artist")
            acquisitionControl("Open album, Test Album")
            progress("Album validation")
            val release = request("/api/v1/albums").getJSONArray("items").getJSONObject(0)
            val releaseId = release.getString("id")
            val route = "/api/v1/music-entities/$releaseId/metadata?kind=release"
            acquisitionControl("Edit album")
            enter("Title", "")
            acquisitionText("Enter a title.")
            assertFalse(onElement { contentDescription == "Save" }.isEnabled)
            enter("Title", "Corrected native album")
            enter("Year", "10000")
            acquisitionText("Enter a whole year from 1 to 9999.")
            enter("Year", "1999")
            enter("Label", "Edited native label")
            acquisitionControl("Save")
            saved()
            acquisitionControl("Close", true)
            acquisitionText("Corrected native album")
            acquisitionControl("Edit album")
            enter("Title", "Unfinished native album")
            acquisitionControl("History")
            val history = request("/api/v1/music-entities/$releaseId/metadata-history?kind=release").getJSONArray("items")
            val originalEdit = history.getJSONObject(history.length() - 1).getLong("id")
            assertFalse(revealNativeControl("Undo edit $originalEdit", requireEnabled = false).isEnabled)
            assertEquals("Corrected native album", request(route).getJSONObject("fields").getString("title"))
            device.pressBack()
            acquisitionControl("Edit album")
            onElement(10000) { contentDescription == "Title" && textAsString() == "Corrected native album" }
            acquisitionControl("Close", true)
            progress("Current source")
            val tracks = request("/api/v1/albums/$releaseId/tracks").getJSONArray("items")
            for (index in 0 until tracks.length()) {
                val item = tracks.getJSONObject(index).getJSONObject("item")
                request("/api/v1/items/${item.getString("id")}", "PATCH", JSONObject()
                    .put("title", item.getString("title"))
                    .put("metadata", item.getJSONObject("metadata").put("label", "Current native source"))
                    .put("lockedFields", org.json.JSONArray()), 200)
            }
            acquisitionControl("Edit album")
            onElement(10000) { contentDescription == "Label" && textAsString() == "Edited native label" }
            acquisitionControl("Use source label")
            onElement(10000) { contentDescription == "Label" && textAsString() == "Current native source" }
            acquisitionControl("Save")
            saved()
            acquisitionControl("History")
            acquisitionControl("Undo edit $originalEdit")
            onElement(10000) { contentDescription == "Title" && textAsString() == release.getString("title") }
            onElement(10000) { contentDescription == "Label" && textAsString() == "Current native source" }
            assertEquals(0, request(route).getJSONObject("overrides").length())
            acquisitionControl("Close", true)
            acquisitionText(release.getString("title"))
            val directory = requireNotNull(context.getExternalFilesDir(null))
            device.wakeUp()
            device.takeScreenshot(File(directory, "music-metadata-success.png"))
            device.dumpWindowHierarchy(File(directory, "music-metadata-success.xml"))
            progress("Complete")
        } catch (error: Throwable) {
            val directory = requireNotNull(context.getExternalFilesDir(null))
            device.wakeUp()
            device.takeScreenshot(File(directory, "music-metadata-failure.png"))
            device.dumpWindowHierarchy(File(directory, "music-metadata-failure.xml"))
            throw error
        }
    }
}
