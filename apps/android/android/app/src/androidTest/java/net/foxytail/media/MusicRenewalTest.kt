package net.foxytail.media

import android.os.SystemClock
import androidx.media3.common.Player
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.uiAutomator
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MusicRenewalTest {
    @Test
    fun anUpcomingTicketRevokedOnTheServerCannotStopTheRepeatingCurrentTrack() = uiAutomator {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val origin = requireNotNull(InstrumentationRegistry.getArguments().getString("serverUrl"))
        val http = OkHttpClient.Builder().callTimeout(10, TimeUnit.SECONDS).build()
        fun request(
            path: String,
            token: String? = null,
            method: String = "GET",
            body: JSONObject? = null,
        ): JSONObject {
            val address = Request.Builder().url("$origin$path")
            if (token != null) address.header("Authorization", "Bearer $token")
            if (method != "GET")
                address.method(
                    method,
                    (body?.toString() ?: "{}").toRequestBody("application/json".toMediaType()),
                )
            return http.newCall(address.build()).execute().use { response ->
                assertTrue(
                    "Music renewal request failed: $method $path (${response.code})",
                    response.isSuccessful,
                )
                val text = requireNotNull(response.body).string()
                if (text.isEmpty()) JSONObject() else JSONObject(text)
            }
        }
        fun awaitMain(message: String, timeout: Long, condition: () -> Boolean) {
            val deadline = SystemClock.elapsedRealtime() + timeout
            var matched = false
            while (!matched && SystemClock.elapsedRealtime() < deadline) {
                instrumentation.runOnMainSync { matched = condition() }
                if (!matched) SystemClock.sleep(100)
            }
            assertTrue(message, matched)
        }
        openMusicAlbum(origin)
        val serverId = request("/.well-known/media-platform").getString("server_id")
        val token =
            storedDeviceCredential(instrumentation.targetContext, serverId, origin).accessToken
        clickMusicControl("Play album")
        var failure: Throwable? = null
        try {
            awaitMain("Music did not start", 30000) {
                PlayerStore.player?.isPlaying == true &&
                    requireNotNull(PlayerStore.player).mediaItemCount == 2
            }
            instrumentation.runOnMainSync {
                requireNotNull(PlayerStore.music).controls.pause()
                requireNotNull(PlayerStore.player).seekTo(0, 0L)
            }
            val synchronized = CompletableFuture<String?>()
            instrumentation.runOnMainSync {
                requireNotNull(PlayerStore.music).sync { synchronized.complete(it) }
            }
            assertNull(synchronized.get(10, TimeUnit.SECONDS))
            awaitMain("The reset window did not finish preparation", 30000) {
                PlayerStore.player?.mediaItemCount == 2 &&
                    PlayerStore.music?.snapshot()?.getJSONObject("queue")?.getInt("position") == 0
            }
            val queue = request("/api/v1/music-queues/current", token)
            request(
                "/api/v1/music-queues/navigate",
                token,
                "POST",
                JSONObject()
                    .put("revision", queue.getLong("revision"))
                    .put("action", JSONObject().put("type", "repeat").put("mode", "one")),
            )
            val repeated = CompletableFuture<String?>()
            instrumentation.runOnMainSync {
                requireNotNull(PlayerStore.music).sync { repeated.complete(it) }
            }
            assertNull(repeated.get(10, TimeUnit.SECONDS))
            awaitMain("The repeating window did not prepare its next track", 30000) {
                PlayerStore.player?.mediaItemCount == 2 &&
                    PlayerStore.player?.repeatMode == Player.REPEAT_MODE_ONE
            }
            var current = ""
            var upcoming = ""
            instrumentation.runOnMainSync {
                val player = requireNotNull(PlayerStore.player)
                current = requireNotNull(player.currentMediaItem).mediaId
                upcoming = player.getMediaItemAt(1).mediaId
                requireNotNull(PlayerStore.music).controls.play()
            }
            request("/api/v1/playback-sessions/$upcoming", token, "DELETE")
            UiDevice.getInstance(instrumentation).pressHome()
            instrumentation.sendStatus(
                0,
                android.os.Bundle().apply {
                    putString("foxytail_phase", "Waiting for actual periodic renewal")
                },
            )
            awaitMain("Periodic renewal did not expose the revoked upcoming ticket", 200000) {
                val controller = requireNotNull(PlayerStore.music)
                assertTrue(
                    "Upcoming renewal stopped the controller: ${controller.playerSnapshot()}",
                    controller.playerSnapshot().getBoolean("active"),
                )
                assertEquals(current, PlayerStore.player?.currentMediaItem?.mediaId)
                !controller.playerSnapshot().isNull("error_code")
            }
            instrumentation.runOnMainSync {
                assertTrue(requireNotNull(PlayerStore.player).isPlaying)
                assertEquals(1, requireNotNull(PlayerStore.player).mediaItemCount)
                requireNotNull(PlayerStore.music).controls.seekToNext()
            }
            awaitMain("Explicit next did not replace the revoked ticket", 30000) {
                val controller = requireNotNull(PlayerStore.music)
                val id = PlayerStore.player?.currentMediaItem?.mediaId
                id != current &&
                    id != upcoming &&
                    PlayerStore.player?.isPlaying == true &&
                    controller.playerSnapshot().isNull("error_code")
            }
            instrumentation.runOnMainSync {
                requireNotNull(PlayerStore.music).controls.seekToPreviousMediaItem()
            }
            awaitMain("Previous did not return to the first queue item", 30000) {
                PlayerStore.music?.snapshot()?.getJSONObject("queue")?.getInt("position") == 0 &&
                    PlayerStore.player?.isPlaying == true
            }
            instrumentation.runOnMainSync {
                repeat(2) { requireNotNull(PlayerStore.music).controls.seekToNext() }
            }
            awaitMain("Rapid skips at the queue boundary left the wrong track playing", 30000) {
                val controller = requireNotNull(PlayerStore.music)
                controller.snapshot().getJSONObject("queue").getInt("position") == 1 &&
                    PlayerStore.player?.isPlaying == true &&
                    controller.playerSnapshot().isNull("error_code")
            }
        } catch (error: Throwable) {
            failure = error
            throw error
        } finally {
            try {
                var stopped: CompletableFuture<Void>? = null
                instrumentation.runOnMainSync { stopped = PlayerStore.stop() }
                requireNotNull(stopped).get(30, TimeUnit.SECONDS)
            } catch (error: Throwable) {
                if (failure == null) throw error else failure.addSuppressed(error)
            }
        }
    }
}
