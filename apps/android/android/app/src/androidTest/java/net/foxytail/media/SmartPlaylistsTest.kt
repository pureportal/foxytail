package net.foxytail.media

import android.content.pm.PackageManager
import android.os.SystemClock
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
import java.net.URLEncoder
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class SmartPlaylistsTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val context get() = instrumentation.targetContext
    private val device get() = UiDevice.getInstance(instrumentation)
    private val arguments get() = InstrumentationRegistry.getArguments()
    private val http = OkHttpClient.Builder().followRedirects(false).callTimeout(10, TimeUnit.SECONDS).build()
    private fun argument(name: String) = requireNotNull(arguments.getString(name))

    private fun progress(stage: String, error: Throwable? = null) {
        val directory = requireNotNull(context.getExternalFilesDir(null))
        val record = JSONObject().put("stage", stage).put("elapsedMillis", SystemClock.elapsedRealtime())
        if (error != null) record.put("failureFrames", JSONArray(error.stackTrace.map { it.toString() }))
        File(directory, "smart-playlists-progress.json").writeText(
            record.toString()
        )
    }

    private fun request(
        path: String,
        method: String = "GET",
        payload: JSONObject = JSONObject(),
        expectedStatus: Int = successStatus(method),
    ): String {
        val token = storedDeviceCredential(context, argument("serverId"), argument("serverUrl")).accessToken
        val body = if (method == "GET") null else payload.toString().toRequestBody("application/json".toMediaType())
        return http.newCall(Request.Builder().url(argument("serverUrl") + path)
            .header("Authorization", "Bearer $token").method(method, body).build()).execute().use {
            assertEquals("Playlist request failed: $path", expectedStatus, it.code)
            it.body?.string().orEmpty()
        }
    }

    private fun successStatus(method: String) =
        when (method) {
            "POST" -> 201
            "DELETE" -> 204
            else -> 200
        }

    private fun playlist(name: String): JSONObject {
        val summaries = JSONObject(request("/api/v1/playlists?query=" + URLEncoder.encode(name, "UTF-8"))).getJSONArray("items")
        val id = (0 until summaries.length()).map { summaries.getJSONObject(it) }
            .single { it.getString("name") == name }.getString("id")
        return JSONObject(request("/api/v1/playlists/$id"))
    }

    private fun seedTitlePlaylist(name: String): JSONObject {
        val definition = JSONObject().put("kind", "smart").put("rules",
            JSONObject().put("mode", "all").put("conditions", JSONArray().put(
                JSONObject().put("field", "title").put("contains", "Track")
            ))
        )
        return JSONObject(request("/api/v1/playlists", "POST",
            JSONObject().put("name", name).put("definition", definition)
        ))
    }

    private fun UiAutomatorTestScope.enter(label: String, value: String, upward: Boolean = false) {
        progress("Enter $label")
        val input = revealNativeControl(label, upward)
        input.setText(value)
        onElement(10000) { contentDescription == label && textAsString() == value }
        hideAcquisitionKeyboard()
    }

    private fun UiAutomatorTestScope.waitForSelectedPlaylist(name: String) {
        onElement(15000) { contentDescription == "Back to playlists" && isEnabled }
        acquisitionText(name)
    }

    private fun UiAutomatorTestScope.confirm(positive: Boolean) {
        val label = if (positive) "Delete" else "Cancel"
        activateNativeControl(onElement(10000) { isVisibleToUser && contentDescription == label })
        assertTrue(device.wait(Until.gone(By.desc("Cancel")), 10000))
    }

    private fun UiAutomatorTestScope.startPlaylist(name: String) {
        acquisitionControl("Create playlist")
        enter("Playlist name", name)
        acquisitionControl("Type: Manual")
        acquisitionOption("Type", "Smart")
    }

    @Test
    fun smartRulesPersistAndFollowFavorites() = uiAutomator {
        try {
            progress("Connect")
            openAcquisitionClient()
            acquisitionControl("Music")
            acquisitionControl("Playlists")
            startPlaylist("Native smart playlist")
            enter("Rule 1 contains", "Track")
            acquisitionControl("Create")
            progress("Read created playlist")
            onElement(15000) { isVisibleToUser && textAsString() == "Native smart playlist" }
            val initial = playlist("Native smart playlist")
            assertEquals("smart", initial.getString("kind"))
            assertEquals(2, initial.getJSONArray("items").length())
            assertEquals("title", initial.getJSONObject("rules").getJSONArray("conditions").getJSONObject(0).getString("field"))
            progress("Reopen playlist")
            acquisitionControl("Back to playlists", true)
            acquisitionControl("Native smart playlist")
            acquisitionControl("Edit rules")
            progress("Open title rule")
            acquisitionControl("Rule 1: Title")
            progress("Choose favorite rule")
            acquisitionOption("Rule 1", "Favorite")
            progress("Save favorite rule")
            acquisitionControl("Save")
            progress("Read empty playlist")
            acquisitionText("No tracks")
            val empty = playlist("Native smart playlist")
            assertEquals(2L, empty.getLong("revision"))
            assertEquals(0, empty.getJSONArray("items").length())
            assertTrue(device.wait(Until.gone(By.desc("Remove from playlist")), 5000))
            val item = initial.getJSONArray("items").getJSONObject(0).getString("id")
            request("/api/v1/items/$item/favorite", "PUT")
            progress("Reload favorite membership")
            acquisitionControl("Reload playlist", true)
            onElement(15000) { contentDescription == "Play playlist" && isEnabled }
            assertEquals(1, playlist("Native smart playlist").getJSONArray("items").length())
            acquisitionDiagnostics("smart-playlist-favorite")
            request("/api/v1/items/$item/favorite", "DELETE")
            acquisitionControl("Reload playlist", true)
            acquisitionText("No tracks")
            assertEquals(0, playlist("Native smart playlist").getJSONArray("items").length())
            progress("Completed favorite membership")
        } catch (error: Throwable) {
            progress("Failed ${error.javaClass.simpleName}", error)
            try {
                acquisitionDiagnostics("smart-playlist-failure")
            } catch (diagnosticError: Throwable) {
                error.addSuppressed(diagnosticError)
            }
            throw error
        }
    }

    @Test
    fun smartPlaylistPlaysBeforeConfirmedDeletion() = uiAutomator {
        try {
            progress("Connect")
            openAcquisitionClient()
            val initial = seedTitlePlaylist("Native playback playlist")
            acquisitionControl("Music")
            acquisitionControl("Playlists")
            acquisitionControl("Native playback playlist")
            assertEquals(initial.getString("id"), playlist("Native playback playlist").getString("id"))
            progress("Play playlist")
            acquisitionControl("Play playlist")
            val deadline = SystemClock.elapsedRealtime() + 30000
            var playing = false
            while (!playing && SystemClock.elapsedRealtime() < deadline) {
                instrumentation.runOnMainSync { playing = PlayerStore.sessionId != null && (PlayerStore.player?.currentPosition ?: 0) > 100 }
                if (!playing) SystemClock.sleep(50)
            }
            assertTrue("Actual smart-playlist music did not start", playing)
            device.pressBack()
            progress("Cancel playlist deletion")
            acquisitionControl("Delete playlist")
            confirm(false)
            assertEquals(initial.getString("id"), playlist("Native playback playlist").getString("id"))
            progress("Confirm playlist deletion")
            acquisitionControl("Delete playlist")
            confirm(true)
            onElement(15000) { contentDescription == "Create playlist" }
            request("/api/v1/playlists/${initial.getString("id")}", expectedStatus = 404)
            acquisitionDiagnostics("smart-playlist-deleted")
        } catch (error: Throwable) {
            progress("Failed ${error.javaClass.simpleName}", error)
            try {
                acquisitionDiagnostics("smart-playlist-failure")
            } catch (diagnosticError: Throwable) {
                error.addSuppressed(diagnosticError)
            }
            throw error
        }
    }

    @Test
    fun deletingAnEditedPlaylistDoesNotOpenTheNextPlaylistEditor() = uiAutomator {
        try {
            progress("Connect")
            openAcquisitionClient()
            val source = seedTitlePlaylist("Editing scope source")
            acquisitionControl("Music")
            acquisitionControl("Playlists")
            acquisitionControl("Editing scope source")
            acquisitionControl("Edit rules")
            enter("Playlist name", "Unsubmitted title")
            acquisitionControl("Cancel")
            acquisitionControl("Delete playlist", true)
            confirm(true)
            onElement(15000) { contentDescription == "Create playlist" }
            request("/api/v1/playlists/${source.getString("id")}", expectedStatus = 404)
            progress("Create destination playlist")
            startPlaylist("Editing scope destination")
            enter("Rule 1 contains", "Track")
            acquisitionControl("Create")
            onElement(15000) { isVisibleToUser && textAsString() == "Editing scope destination" }
            onElement(10000) { contentDescription == "Edit rules" && isEnabled }
            assertTrue(device.wait(Until.gone(By.desc("Save")), 1000))
            val destination = playlist("Editing scope destination")
            assertEquals(1L, destination.getLong("revision"))
            assertEquals(2, destination.getJSONArray("items").length())
            assertFalse(source.getString("id") == destination.getString("id"))
            acquisitionDiagnostics("smart-playlist-editing-scope")
        } catch (error: Throwable) {
            progress("Failed ${error.javaClass.simpleName}", error)
            try {
                acquisitionDiagnostics("smart-playlist-editing-scope-failure")
            } catch (diagnosticError: Throwable) {
                error.addSuppressed(diagnosticError)
            }
            throw error
        }
    }

    @Test
    fun playlistsLoadWhileScrolling() = uiAutomator {
        try {
            progress("Connect for playlist browsing")
            openAcquisitionClient()
            acquisitionControl("Music")
            acquisitionControl("Playlists")
            enter("Playlist search", "Native browse")
            acquisitionControl("Native browse 0000")
            waitForSelectedPlaylist("Native browse 0000")
            val initial = playlist("Native browse 0000")
            assertEquals("manual", initial.getString("kind"))
            acquisitionControl("Back to playlists", true)
            progress("Scroll to further playlists")
            acquisitionControl("Native browse 0060")
            waitForSelectedPlaylist("Native browse 0060")
            acquisitionControl("Back to playlists", true)
            progress("Return to the opened playlist")
            onElement(10000) { isVisibleToUser && contentDescription == "Native browse 0060" }
            acquisitionDiagnostics("playlist-browsing")
        } catch (error: Throwable) {
            progress("Failed ${error.javaClass.simpleName}", error)
            try {
                acquisitionDiagnostics("playlist-browsing-failure")
            } catch (diagnosticError: Throwable) {
                error.addSuppressed(diagnosticError)
            }
            throw error
        }
    }

    @Test
    fun playlistSearchFindsLiteralNamesAndShowsEmptyResults() = uiAutomator {
        try {
            progress("Connect for playlist search")
            val phone = !context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
            openAcquisitionClient(keepKeyboard = phone)
            acquisitionControl("Music")
            acquisitionControl("Playlists")
            if (phone) {
                val search = revealNativeControl("Playlist search")
                activateNativeControl(search)
                search.setText("%_\\")
                onElement(10000) { contentDescription == "Playlist search" && textAsString() == "%_\\" }
                showNativeKeyboard()
            } else enter("Playlist search", "%_\\")
            if (phone) hideAcquisitionKeyboard()
            onElement(10000) { contentDescription == "Playlist search" && textAsString() == "%_\\" }
            revealNativeControl("Native literal %_\\ α")
            val summaries = JSONObject(request("/api/v1/playlists?query=" + URLEncoder.encode("%_\\", "UTF-8"))).getJSONArray("items")
            assertEquals(1, summaries.length())
            assertEquals("Native literal %_\\ α", summaries.getJSONObject(0).getString("name"))
            enter("Playlist search", "No native playlist matches", true)
            acquisitionText("No playlists")
            assertTrue(device.wait(Until.gone(By.desc("Native literal %_\\ α")), 1000))
            acquisitionDiagnostics("playlist-search")
        } catch (error: Throwable) {
            progress("Failed ${error.javaClass.simpleName}", error)
            try {
                acquisitionDiagnostics("playlist-search-failure")
            } catch (diagnosticError: Throwable) {
                error.addSuppressed(diagnosticError)
            }
            throw error
        }
    }

    @Test
    fun everyRuleFieldAndCreditRolePersistsThroughTheNativeEditor() = uiAutomator {
        try {
            openAcquisitionClient()
            acquisitionControl("Music")
            acquisitionControl("Playlists")
            startPlaylist("Native combined rules")
            acquisitionControl("Match: All rules")
            acquisitionOption("Match", "Any rule")
            acquisitionControl("Rule 1: Title")
            acquisitionOption("Rule 1", "Library")
            val libraryChoice = revealNativeControl("Library", widgetClass = "android.widget.Button")
            activateNativeControl(libraryChoice)
            acquisitionOption("Library", "Music")
            acquisitionControl("Add rule")
            acquisitionControl("Rule 2: Title", true)
            acquisitionOption("Rule 2", "Artist")
            enter("Rule 2 contains", "Test Artist")
            acquisitionControl("Credit role: Any role")
            acquisitionOption("Credit role", "Composer")
            acquisitionControl("Add rule")
            acquisitionControl("Rule 3: Title", true)
            acquisitionOption("Rule 3", "Album")
            enter("Rule 3 contains", "Test Album")
            acquisitionControl("Add rule")
            acquisitionControl("Rule 4: Title", true)
            acquisitionOption("Rule 4", "Release year")
            enter("Rule 4 from year", "2020")
            enter("Rule 4 to year", "2026")
            acquisitionControl("Add rule")
            enter("Rule 5 contains", "Track", true)
            acquisitionControl("Add rule")
            acquisitionControl("Rule 6: Title", true)
            acquisitionOption("Rule 6", "Favorite")
            acquisitionControl("Create")
            onElement(15000) { isVisibleToUser && textAsString() == "Native combined rules" }
            val saved = playlist("Native combined rules")
            assertEquals("any", saved.getJSONObject("rules").getString("mode"))
            val rules = saved.getJSONObject("rules").getJSONArray("conditions")
            assertEquals(listOf("library", "artist", "album", "year", "title", "favorite"), (0 until rules.length()).map { rules.getJSONObject(it).getString("field") })
            assertEquals("composer", rules.getJSONObject(1).getString("role"))
            assertEquals(2020, rules.getJSONObject(3).getInt("from"))
            assertEquals(2026, rules.getJSONObject(3).getInt("to"))
            assertEquals(2, saved.getJSONArray("items").length())
            acquisitionDiagnostics("smart-playlist-all-fields")
        } catch (error: Throwable) {
            progress("Failed ${error.javaClass.simpleName}", error)
            try {
                acquisitionDiagnostics("smart-playlist-fields-failure")
            } catch (diagnosticError: Throwable) {
                error.addSuppressed(diagnosticError)
            }
            throw error
        }
    }
}
