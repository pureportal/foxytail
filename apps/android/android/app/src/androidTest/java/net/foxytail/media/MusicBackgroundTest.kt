package net.foxytail.media

import android.os.SystemClock
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.uiAutomator
import java.io.File
import java.util.concurrent.CompletableFuture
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
class MusicBackgroundTest {
    @Test
    fun albumQueueAdvancesInBackgroundAndAcceptsMediaButtons() = uiAutomator {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val origin = requireNotNull(InstrumentationRegistry.getArguments().getString("serverUrl"))
        openMusicAlbum(origin)
        val http = OkHttpClient.Builder().callTimeout(10, TimeUnit.SECONDS).build()
        fun request(path: String, token: String? = null): JSONObject {
            val builder = Request.Builder().url("$origin$path")
            if (token != null) builder.header("Authorization", "Bearer $token")
            return http.newCall(builder.build()).execute().use { response ->
                assertTrue("Music verification request failed", response.isSuccessful)
                JSONObject(requireNotNull(response.body).string())
            }
        }
        val serverId = request("/.well-known/media-platform").getString("server_id")
        val token =
            storedDeviceCredential(instrumentation.targetContext, serverId, origin).accessToken
        clickMusicControl("Play album")
        var engine: ExoPlayer? = null
        val deadline = SystemClock.elapsedRealtime() + 30000
        while (engine == null && SystemClock.elapsedRealtime() < deadline) {
            instrumentation.runOnMainSync {
                PlayerStore.player
                    ?.takeIf { it.currentPosition > 100 && it.isPlaying }
                    ?.let {
                        engine = it
                        assertFalse(PlayerStore.sensitive)
                    }
            }
            if (engine == null) SystemClock.sleep(100)
        }
        assertTrue("Album playback did not start", engine != null)
        val device = UiDevice.getInstance(instrumentation)
        val originalEngine = engine
        var originalSession: String? = null
        instrumentation.runOnMainSync { originalSession = PlayerStore.sessionId }
        device.pressBack()
        clickMusicControl("Play album")
        var replaced = false
        val replacementDeadline = SystemClock.elapsedRealtime() + 30000
        while (!replaced && SystemClock.elapsedRealtime() < replacementDeadline) {
            instrumentation.runOnMainSync {
                val current = PlayerStore.player
                if (
                    current != null &&
                        current !== originalEngine &&
                        current.isPlaying &&
                        current.currentPosition > 100
                ) {
                    engine = current
                    replaced = true
                }
            }
            if (!replaced) SystemClock.sleep(100)
        }
        assertTrue("Playing the album again did not replace its native engine", replaced)
        http
            .newCall(
                Request.Builder()
                    .url(
                        "$origin/api/v1/playback-sessions/${requireNotNull(originalSession)}/renew"
                    )
                    .header("Authorization", "Bearer $token")
                    .post("{}".toRequestBody("application/json".toMediaType()))
                    .build()
            )
            .execute()
            .use { response ->
                assertEquals("The replaced playback session remained usable", 404, response.code)
            }
        val finalItem = request("/api/v1/music-queues/current", token).getJSONArray("items").getString(1)
        val initialRevision = request("/api/v1/items/$finalItem", token).optLong("revision", 0)
        instrumentation.runOnMainSync {
            requireNotNull(PlayerStore.music).controls.pause()
            requireNotNull(engine).seekTo(0, 0L)
        }
        var reset = false
        val resetDeadline = SystemClock.elapsedRealtime() + 10000
        while (!reset && SystemClock.elapsedRealtime() < resetDeadline) {
            instrumentation.runOnMainSync {
                reset =
                    PlayerStore.music?.snapshot()?.getJSONObject("queue")?.getInt("position") ==
                        0 && engine?.playWhenReady == false
            }
            if (!reset) SystemClock.sleep(100)
        }
        assertTrue("The album did not reset before background playback", reset)
        moveAppToBackground()
        device.executeShellCommand("cmd media_session dispatch play")
        var advanced = false
        val transitionDeadline = SystemClock.elapsedRealtime() + 30000
        while (!advanced && SystemClock.elapsedRealtime() < transitionDeadline) {
            instrumentation.runOnMainSync {
                assertEquals(engine, PlayerStore.player)
                val snapshot = PlayerStore.music?.snapshot()
                advanced =
                    snapshot?.getJSONObject("queue")?.getInt("position") == 1 &&
                        PlayerStore.player?.isPlaying == true
                if (advanced) {
                    assertTrue(requireNotNull(PlayerStore.player).mediaItemCount <= 4)
                    assertTrue(snapshot!!.isNull("error_code"))
                    assertTrue(snapshot.getJSONObject("queue").getLong("revision") > 0)
                }
            }
            if (!advanced) SystemClock.sleep(100)
        }
        assertTrue("Queue did not advance while its app was in the background", advanced)
        fun awaitPlayIntent(expected: Boolean) {
            val until = SystemClock.elapsedRealtime() + 5000
            var matched = false
            while (!matched && SystemClock.elapsedRealtime() < until) {
                instrumentation.runOnMainSync {
                    assertEquals(engine, PlayerStore.player)
                    matched = requireNotNull(PlayerStore.player).playWhenReady == expected
                }
                if (!matched) SystemClock.sleep(100)
            }
            if (!matched) {
                val root = requireNotNull(instrumentation.targetContext.getExternalFilesDir(null))
                File(root, "music-media-session-failure.txt")
                    .writeText(device.executeShellCommand("dumpsys media_session"))
            }
            assertTrue("Media button did not set play intent to $expected", matched)
        }
        val pauseResult = device.executeShellCommand("cmd media_session dispatch pause")
        if (pauseResult.isNotBlank()) {
            val root = requireNotNull(instrumentation.targetContext.getExternalFilesDir(null))
            File(root, "music-media-button-dispatch.txt").writeText(pauseResult)
        }
        awaitPlayIntent(false)
        device.executeShellCommand("cmd media_session dispatch play")
        awaitPlayIntent(true)
        device.executeShellCommand("cmd media_session dispatch previous")
        var returned = false
        val previousDeadline = SystemClock.elapsedRealtime() + 30000
        while (!returned && SystemClock.elapsedRealtime() < previousDeadline) {
            instrumentation.runOnMainSync {
                returned =
                    PlayerStore.music?.snapshot()?.getJSONObject("queue")?.getInt("position") ==
                        0 && PlayerStore.player?.isPlaying == true
            }
            if (!returned) SystemClock.sleep(100)
        }
        assertTrue("Media previous did not return to the first album track", returned)
        var ended = false
        var lastItem: String? = null
        val completionDeadline = SystemClock.elapsedRealtime() + 30000
        while (!ended && SystemClock.elapsedRealtime() < completionDeadline) {
            instrumentation.runOnMainSync {
                val snapshot = PlayerStore.music?.snapshot()
                ended = PlayerStore.player?.playbackState == Player.STATE_ENDED
                if (ended) {
                    assertTrue(snapshot!!.isNull("error_code"))
                    val queue = snapshot.getJSONObject("queue")
                    assertEquals(1, queue.getInt("position"))
                    lastItem = queue.getJSONArray("items").getString(1)
                    assertFalse(
                        requireNotNull(PlayerStore.music)
                            .controls
                            .isCommandAvailable(Player.COMMAND_SEEK_TO_NEXT)
                    )
                }
            }
            if (!ended) SystemClock.sleep(100)
        }
        assertTrue("The final track did not complete in the background", ended)
        assertEquals(finalItem, lastItem)
        var completed = false
        val progressDeadline = SystemClock.elapsedRealtime() + 10000
        while (!completed && SystemClock.elapsedRealtime() < progressDeadline) {
            val saved = request("/api/v1/items/${requireNotNull(lastItem)}", token)
            val duration = saved.getDouble("duration")
            completed =
                duration > 0 &&
                    saved.getDouble("position") >= duration - 0.1 &&
                    saved.getLong("revision") > initialRevision
            if (!completed) SystemClock.sleep(100)
        }
        assertTrue("Final progress was not saved before stopping the player", completed)
        var stopped: CompletableFuture<Void>? = null
        instrumentation.runOnMainSync { stopped = PlayerStore.stop() }
        requireNotNull(stopped).get(30, TimeUnit.SECONDS)
    }
}
