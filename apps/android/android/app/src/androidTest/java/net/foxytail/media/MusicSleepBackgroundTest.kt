package net.foxytail.media

import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.uiAutomator
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MusicSleepBackgroundTest {
    @Test
    fun nativeDeadlinePausesActualRepeatedAudioInTheBackground() = uiAutomator {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val origin = requireNotNull(InstrumentationRegistry.getArguments().getString("serverUrl"))
        openMusicAlbum(origin)
        clickMusicControl("Play album")
        val http = OkHttpClient.Builder().callTimeout(10, TimeUnit.SECONDS).build()
        fun request(path: String, token: String? = null, body: JSONObject? = null): JSONObject {
            val builder = Request.Builder().url("$origin$path")
            if (token != null) builder.header("Authorization", "Bearer $token")
            if (body != null) builder.post(body.toString().toRequestBody("application/json".toMediaType()))
            return http.newCall(builder.build()).execute().use { response ->
                assertTrue("Music timer verification request failed", response.isSuccessful)
                JSONObject(requireNotNull(response.body).string())
            }
        }
        val serverId = request("/.well-known/media-platform").getString("server_id")
        val token = storedDeviceCredential(instrumentation.targetContext, serverId, origin).accessToken
        var controller: MusicController? = null
        val until = SystemClock.elapsedRealtime() + 30000
        while (controller == null && SystemClock.elapsedRealtime() < until) {
            instrumentation.runOnMainSync {
                if (PlayerStore.player?.isPlaying == true) controller = PlayerStore.music
            }
            if (controller == null) SystemClock.sleep(100)
        }
        val music = requireNotNull(controller)
        val queue = request("/api/v1/music-queues/current", token)
        request("/api/v1/music-queues/navigate", token, JSONObject()
            .put("revision", queue.getLong("revision"))
            .put("action", JSONObject().put("type", "repeat").put("mode", "one")))
        val device = UiDevice.getInstance(instrumentation)
        val ownerUid = instrumentation.targetContext.applicationInfo.uid
        fun ownsWakeLock(): Boolean = device.executeShellCommand("dumpsys power").lineSequence().any {
            it.contains("ExoPlayer:WakeLockManager") && Regex("\\buid=$ownerUid\\b").containsMatchIn(it)
        }
        try {
            val synced = CountDownLatch(1)
            var syncError: String? = null
            instrumentation.runOnMainSync {
                music.sync { code -> syncError = code; synced.countDown() }
            }
            assertTrue("Music queue did not synchronize", synced.await(10, TimeUnit.SECONDS))
            assertEquals(null, syncError)
            val started = SystemClock.elapsedRealtime()
            instrumentation.runOnMainSync {
                music.setSleepTimer(1)
                assertEquals(1, music.playerSnapshot().getInt("sleep_minutes"))
            }
            assertTrue("Music did not acquire its CPU wake lock", ownsWakeLock())
            moveAppToBackground()
            device.sleep()
            assertFalse(device.isScreenOn)
            SystemClock.sleep(35000)
            instrumentation.runOnMainSync {
                assertEquals(music, PlayerStore.music)
                assertTrue(music.player.isPlaying)
                val remaining = music.playerSnapshot().getLong("sleep_remaining_ms")
                assertTrue(remaining in 15000L..30000L)
            }
            assertTrue("Screen-off music lost its CPU wake lock", ownsWakeLock())
            var paused = false
            while (!paused && SystemClock.elapsedRealtime() - started < 70000) {
                instrumentation.runOnMainSync { paused = !music.player.playWhenReady }
                if (!paused) SystemClock.sleep(100)
            }
            assertTrue("Native sleep timer did not pause background audio", paused)
            assertTrue(SystemClock.elapsedRealtime() - started >= 59000)
            val releaseUntil = SystemClock.elapsedRealtime() + 5000
            while (ownsWakeLock() && SystemClock.elapsedRealtime() < releaseUntil) SystemClock.sleep(100)
            assertFalse("Paused music retained its CPU wake lock", ownsWakeLock())
            instrumentation.runOnMainSync {
                assertEquals(0, music.playerSnapshot().getInt("sleep_minutes"))
                assertFalse(music.player.playWhenReady)
                music.controls.play()
            }
            SystemClock.sleep(500)
            instrumentation.runOnMainSync {
                assertTrue(music.player.playWhenReady)
                music.setSleepTimer(1)
                music.setSleepTimer(0)
                assertEquals(0L, music.playerSnapshot().getLong("sleep_remaining_ms"))
            }
        } finally {
            device.wakeUp()
            device.executeShellCommand("wm dismiss-keyguard")
            instrumentation.runOnMainSync { PlayerStore.stop() }
            request("/api/v1/music-queues/navigate", token, JSONObject()
                .put("revision", request("/api/v1/music-queues/current", token).getLong("revision"))
                .put("action", JSONObject().put("type", "repeat").put("mode", "off")))
        }
    }
}
