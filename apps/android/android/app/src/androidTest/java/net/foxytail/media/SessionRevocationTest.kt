package net.foxytail.media

import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import java.io.File
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class SessionRevocationTest {
    @Test
    fun serverRevocationStopsMusicAndRemovesTheCredential() = uiAutomator {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val origin = requireNotNull(InstrumentationRegistry.getArguments().getString("serverUrl"))
        val marker = File(context.filesDir, "session-music-ready")
        val http = OkHttpClient.Builder().followRedirects(false).callTimeout(10, TimeUnit.SECONDS).build()
        try {
            marker.delete()
            openMusicAlbum(origin)
            val serverId = http.newCall(Request.Builder().url("$origin/.well-known/media-platform").build()).execute().use {
                assertTrue(it.isSuccessful)
                JSONObject(requireNotNull(it.body).string()).getString("server_id")
            }
            val credential = requireNotNull(storedCredential(context, serverId, origin))
            val access = DeviceCredential.parse(credential, serverId).accessToken
            clickMusicControl("Play album")
            val deadline = SystemClock.elapsedRealtime() + 30000
            var playing = false
            while (!playing && SystemClock.elapsedRealtime() < deadline) {
                instrumentation.runOnMainSync { playing = PlayerStore.player?.isPlaying == true }
                if (!playing) SystemClock.sleep(100)
            }
            assertTrue("Actual music did not start", playing)
            UiDevice.getInstance(instrumentation).executeShellCommand("am start -W -f 0x34000000 -n ${context.packageName}/net.foxytail.media.MainActivity")
            onElement(15000) { contentDescription == "Switch server" }
            marker.writeText("ready")
            onElement(35000) { contentDescription == "Server URL" }
            val stoppedDeadline = SystemClock.elapsedRealtime() + 10000
            var cleared = false
            while (!cleared && SystemClock.elapsedRealtime() < stoppedDeadline) {
                instrumentation.runOnMainSync {
                    cleared = PlayerStore.player == null && PlayerStore.music == null && PlayerStore.sessionId == null
                }
                if (!cleared) SystemClock.sleep(100)
            }
            assertTrue("Revocation retained native music state", cleared)
            assertNull(storedCredential(context, serverId, origin))
            assertNull(onElementOrNull(250) { contentDescription == "Sign out" })
            http.newCall(Request.Builder().url("$origin/api/v1/auth/me").header("Authorization", "Bearer $access").build()).execute().use {
                assertTrue("The old device credential was still accepted", it.code == 401)
            }
        } catch (error: Throwable) {
            acquisitionDiagnostics("session-music-revocation-failure")
            throw error
        } finally {
            marker.delete()
            instrumentation.runOnMainSync { PlayerStore.stop() }
        }
    }

    @Test
    fun serverRevocationClearsAnIdleProtectedView() = assertProtectedViewClears("session-private-ready", true)

    @Test
    fun pinResetClearsAnIdleProtectedViewWithoutServerRevocation() = assertProtectedViewClears("session-policy-ready", false)

    @Test
    fun libraryGrantRemovalClearsAnIdleProtectedViewWithoutServerRevocation() = assertProtectedViewClears("session-grant-ready", false)

    private fun assertProtectedViewClears(ready: String, revoked: Boolean) = uiAutomator {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val arguments = InstrumentationRegistry.getArguments()
        val origin = requireNotNull(arguments.getString("serverUrl"))
        val marker = File(context.filesDir, ready)
        val http = OkHttpClient.Builder().followRedirects(false).callTimeout(10, TimeUnit.SECONDS).build()
        try {
            marker.delete()
            openMusicAlbum(origin)
            val serverId = http.newCall(Request.Builder().url("$origin/.well-known/media-platform").build()).execute().use {
                assertTrue(it.isSuccessful)
                JSONObject(requireNotNull(it.body).string()).getString("server_id")
            }
            val credential = requireNotNull(storedCredential(context, serverId, origin))
            val access = DeviceCredential.parse(credential, serverId).accessToken
            acquisitionControl("Library")
            acquisitionControl("Unlock protected libraries", true)
            onElement(10000) { contentDescription == "PIN" }.setText(requireNotNull(arguments.getString("pin")))
            hideAcquisitionKeyboard()
            acquisitionControl("Unlock")
            onElement(15000) { contentDescription == "Hide protected libraries" }
            acquisitionText("Private Fixture")
            instrumentation.runOnMainSync { assertTrue(ProtectedScope.unlocked) }
            marker.writeText("ready")
            onElement(35000) { contentDescription == "Server URL" }
            assertNull(onElementOrNull(250) { textAsString() == "Private Fixture" || contentDescription == "PIN" })
            assertNull(storedCredential(context, serverId, origin))
            http.newCall(Request.Builder().url("$origin/api/v1/auth/me").header("Authorization", "Bearer $access").build()).execute().use {
                if (revoked) assertTrue(it.code == 401)
                else {
                    assertTrue(it.isSuccessful)
                    assertFalse(JSONObject(requireNotNull(it.body).string()).getBoolean("unlocked"))
                }
            }
            instrumentation.runOnMainSync {
                assertFalse(ProtectedScope.unlocked)
                assertFalse(ProtectedScope.enabled)
                assertNull(PlayerStore.player)
            }
        } catch (error: Throwable) {
            acquisitionDiagnostics("session-private-revocation-failure")
            throw error
        } finally {
            marker.delete()
            instrumentation.runOnMainSync { PlayerStore.stop() }
        }
    }
}
