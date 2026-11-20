package net.foxytail.media

import android.net.Uri
import android.os.SystemClock
import android.view.WindowManager
import android.view.View
import android.widget.EditText
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import com.facebook.drawee.backends.pipeline.Fresco
import java.io.File
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import org.junit.Assert.assertFalse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ArtworkPrivacyTest {
    private enum class Exit { HIDE, REVOCATION, SIGN_OUT, SWITCH_SERVER }

    @Test
    fun hidingProtectedLibrariesClearsRenderedArtwork() = verify(Exit.HIDE)

    @Test
    fun serverRevocationClearsRenderedProtectedArtwork() = verify(Exit.REVOCATION)

    @Test
    fun signingOutClearsRenderedProtectedArtworkAndCredential() = verify(Exit.SIGN_OUT)

    @Test
    fun switchingServersClearsArtworkAndRelocksSavedCredentials() = verify(Exit.SWITCH_SERVER)

    private fun verify(exit: Exit) = uiAutomator {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val arguments = InstrumentationRegistry.getArguments()
        val origin = requireNotNull(arguments.getString("serverUrl"))
        val item = requireNotNull(arguments.getString("itemId"))
        require(item.matches(Regex("[a-f0-9-]{36}")))
        val marker = File(context.filesDir, "protected-artwork-ready")
        val resume = File(context.filesDir, "protected-artwork-resume")
        val http = OkHttpClient.Builder().followRedirects(false).callTimeout(10, TimeUnit.SECONDS).build()
        try {
            marker.delete()
            resume.delete()
            openMusicAlbum(origin)
            acquisitionControl("Home")
            onElement(10000) { contentDescription == "Search" }.setText("Private Fixture")
            acquisitionControl("Unlock protected libraries")
            onElement(10000) { contentDescription == "PIN" }.setText(requireNotNull(arguments.getString("pin")))
            hideAcquisitionKeyboard()
            acquisitionControl("Unlock")
            onElement(15000) { contentDescription == "Hide protected libraries" }
            acquisitionText("Private Fixture")
            val serverId = http.newCall(Request.Builder().url("$origin/.well-known/media-platform").build()).execute().use {
                assertTrue(it.isSuccessful)
                JSONObject(requireNotNull(it.body).string()).getString("server_id")
            }
            val credential = requireNotNull(storedCredential(context, serverId, origin))
            val access = DeviceCredential.parse(credential, serverId).accessToken
            val fingerprint = http.newCall(Request.Builder().url("$origin/api/v1/items/$item").header("Authorization", "Bearer $access").build()).execute().use {
                assertTrue(it.isSuccessful)
                JSONObject(requireNotNull(it.body).string()).getJSONObject("artwork").getString("fingerprint")
            }
            val imageUrl = "$origin/api/v1/artwork/item/$item?fingerprint=$fingerprint"
            http.newCall(Request.Builder().url(imageUrl).header("Authorization", "Bearer $access").build()).execute().use {
                assertTrue(it.isSuccessful)
                assertTrue(it.header("Cache-Control").orEmpty().contains("no-store"))
                assertEquals("image/jpeg", it.header("Content-Type"))
                val bytes = requireNotNull(it.body).bytes()
                assertTrue(bytes.size in 3..540000 && bytes[0] == 0xFF.toByte() && bytes[1] == 0xD8.toByte())
            }
            val cached = File(context.cacheDir, "artwork/sensitive/$fingerprint.jpg")
            val uri = Uri.fromFile(cached)
            val pipeline = Fresco.getImagePipeline()
            val decodeDeadline = SystemClock.elapsedRealtime() + 30000
            while (!pipeline.isInBitmapMemoryCache(uri) && SystemClock.elapsedRealtime() < decodeDeadline)
                SystemClock.sleep(100)
            assertTrue("The actual protected artwork view did not decode into the image pipeline", pipeline.isInBitmapMemoryCache(uri))
            assertTrue("Protected artwork was not kept in the sensitive cache", cached.isFile)
            instrumentation.runOnMainSync {
                assertTrue(ProtectedScope.unlocked)
                val activities = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED)
                assertTrue(activities.isNotEmpty())
                assertTrue(activities.all { it.window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE != 0 })
            }
            if (exit == Exit.REVOCATION) {
                marker.writeText("ready")
                onElement(35000) { contentDescription == "Server URL" }
            } else {
                acquisitionControl(when (exit) {
                    Exit.HIDE -> "Hide protected libraries"
                    Exit.SIGN_OUT -> "Sign out"
                    Exit.SWITCH_SERVER -> "Switch server"
                    else -> error("Invalid local transition")
                })
                onElement(15000) { contentDescription == if (exit == Exit.HIDE) "Unlock protected libraries" else "Server URL" }
            }
            val clearDeadline = SystemClock.elapsedRealtime() + 10000
            while ((pipeline.isInBitmapMemoryCache(uri) || pipeline.isInEncodedMemoryCache(uri) || pipeline.isInDiskCacheSync(uri) || cached.exists()) && SystemClock.elapsedRealtime() < clearDeadline)
                SystemClock.sleep(100)
            assertFalse("Protected decoded pixels remained cached", pipeline.isInBitmapMemoryCache(uri))
            assertFalse("Protected image bytes remained in memory", pipeline.isInEncodedMemoryCache(uri))
            assertFalse("Protected image bytes remained on disk", pipeline.isInDiskCacheSync(uri))
            assertFalse("Protected artwork file remained on disk", cached.exists())
            assertTrue(onElementOrNull(250) { isVisibleToUser && textAsString() == "Private Fixture" } == null)
            instrumentation.runOnMainSync { assertFalse(ProtectedScope.unlocked) }
            val expected = if (exit == Exit.REVOCATION || exit == Exit.SIGN_OUT) 401 else 404
            val denialDeadline = SystemClock.elapsedRealtime() + 10000
            var status: Int
            do {
                status = http.newCall(Request.Builder().url(imageUrl).header("Authorization", "Bearer $access").build()).execute().use { it.code }
                if (status != expected) SystemClock.sleep(100)
            } while (status != expected && SystemClock.elapsedRealtime() < denialDeadline)
            assertEquals("The previous protected image URL remained authorized", expected, status)
            if (exit == Exit.SIGN_OUT) assertNull(storedCredential(context, serverId, origin))
            if (exit == Exit.SWITCH_SERVER) {
                assertEquals(credential, storedCredential(context, serverId, origin))
                marker.writeText("ready")
                val resumeDeadline = SystemClock.elapsedRealtime() + 30000
                while (!resume.exists() && SystemClock.elapsedRealtime() < resumeDeadline) SystemClock.sleep(100)
                assertTrue("The residual server grant was not prepared", resume.exists())
                acquisitionControl("Connect to $origin")
                onElement(30000) { contentDescription == "Switch server" }
                onElement(10000) { contentDescription == "Unlock protected libraries" }
                onElement(10000) { contentDescription == "Search" }
                instrumentation.runOnMainSync {
                    val activity = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED)
                        .filterIsInstance<MainActivity>().single()
                    val inputs = ArrayList<View>()
                    activity.window.decorView.findViewsWithText(inputs, "Search", View.FIND_VIEWS_WITH_CONTENT_DESCRIPTION)
                    val search = inputs.filterIsInstance<EditText>()
                        .single { it.contentDescription?.toString() == "Search" }
                    assertEquals("Saved-server reconnection retained the search query", "", search.text.toString())
                }
                assertEquals(credential, storedCredential(context, serverId, origin))
                instrumentation.runOnMainSync { assertFalse(ProtectedScope.unlocked) }
                http.newCall(Request.Builder().url("$origin/api/v1/auth/me").header("Authorization", "Bearer $access").build()).execute().use {
                    assertTrue(it.isSuccessful)
                    assertFalse(JSONObject(requireNotNull(it.body).string()).getBoolean("unlocked"))
                }
                assertFalse(pipeline.isInBitmapMemoryCache(uri))
                http.newCall(Request.Builder().url(imageUrl).header("Authorization", "Bearer $access").build()).execute().use {
                    assertEquals(404, it.code)
                }
            }
        } catch (error: Throwable) {
            acquisitionDiagnostics("protected-artwork-failure")
            throw error
        } finally {
            marker.delete()
            resume.delete()
        }
    }
}
