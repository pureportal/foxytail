package net.foxytail.media

import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.drm.DrmSessionManagerProvider
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.SilenceMediaSource
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import java.io.IOException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class MusicControllerFixture : AutoCloseable {
    val items = List(4) { UUID.randomUUID().toString() }
    val profile = UUID.randomUUID().toString()
    val session = UUID.randomUUID().toString()
    val permissions = UUID.randomUUID().toString()
    val sessionItems = ConcurrentHashMap<String, String>()
    val createdItems = CopyOnWriteArrayList<String>()
    val cancelled = CopyOnWriteArrayList<String>()
    val transitions = CopyOnWriteArrayList<String>()
    var beforeApi: (Interceptor.Chain) -> Unit = {}
    var mediaStatus: (Interceptor.Chain, String) -> Int = { _, _ -> 200 }
    var responseBody: (String, String) -> ResponseBody = { _, text -> text.toResponseBody() }
    var artwork: JSONObject? = null
    private val revisions = ConcurrentHashMap<String, Long>()
    @Volatile var queue = MusicQueueState(items, 0, "off", false, 0)
    private val transport =
        OkHttpClient.Builder()
            .addInterceptor { chain ->
                beforeApi(chain)
                val request = chain.request()
                val route = request.url.encodedPath
                val body = Buffer().apply { request.body?.writeTo(this) }.readUtf8()
                val input = if (body.isEmpty()) JSONObject() else JSONObject(body)
                var status = 200
                val output =
                    when {
                        route == "/api/v1/me" ->
                            JSONObject()
                                .put("profileId", profile)
                                .put("sessionId", session)
                                .put("permissionsVersion", permissions)
                        route == "/api/v1/music-queues/current" -> queue.json()
                        route == "/api/v1/music-queues/navigate" -> {
                            require(input.getLong("revision") == queue.revision) {
                                "Stale queue revision"
                            }
                            val action = input.getJSONObject("action")
                            val proposed =
                                if (action.getString("type") == "select") action.getInt("position")
                                else queue.position + action.getInt("direction")
                            val position =
                                when {
                                    proposed in queue.items.indices -> proposed
                                    queue.repeat == "all" && queue.items.isNotEmpty() ->
                                        Math.floorMod(proposed, queue.items.size)
                                    else -> null
                                }
                            queue =
                                queue.copy(
                                    position = position ?: queue.position,
                                    revision = queue.revision + 1,
                                )
                            JSONObject()
                                .put("queue", queue.json())
                                .put("itemId", position?.let(queue.items::get) ?: JSONObject.NULL)
                        }
                        route.startsWith("/api/v1/items/") ->
                            JSONObject()
                                .put("kind", "music")
                                .put("protected", false)
                                .put("title", "Track")
                                .put("metadata", JSONObject())
                                .put("artwork", artwork)
                                .put("revision", revisions[request.url.pathSegments.last()] ?: 0)
                        route == "/api/v1/playback-sessions" -> {
                            val id = UUID.randomUUID().toString()
                            val item = input.getString("itemId")
                            sessionItems[id] = item
                            createdItems.add(item)
                            JSONObject()
                                .put("sessionId", id)
                                .put("fileId", UUID.randomUUID().toString())
                                .put("sourceFingerprint", "a".repeat(64))
                                .put(
                                    "mediaUrl",
                                    "https://media.test/api/v1/playback/sessions/$id/original?ticket=fixture",
                                )
                                .put("plan", JSONObject().put("duration", 600))
                        }
                        route.endsWith("/progress") -> {
                            val item = requireNotNull(sessionItems[request.url.pathSegments[3]])
                            val current = revisions[item] ?: 0
                            if (current == input.getLong("revision")) {
                                revisions[item] = current + 1
                                JSONObject().put("revision", current + 1)
                            } else {
                                status = 409
                                JSONObject().put("code", PlaybackApiError.STALE_REVISION)
                            }
                        }
                        request.method == "DELETE" -> {
                            val id = request.url.pathSegments.last()
                            sessionItems.remove(id)
                            cancelled.add(id)
                            JSONObject()
                        }
                        else -> JSONObject()
                    }
                Response.Builder()
                    .request(request)
                    .protocol(Protocol.HTTP_1_1)
                    .code(status)
                    .message("Fixture")
                    .body(responseBody(route, output.toString()))
                    .build()
            }
            .build()
    val api =
        PlaybackApi(
            "https://media.test",
            "Bearer fixture",
            profile,
            session,
            permissions,
            transport,
        )
    private val media =
        OkHttpClient.Builder()
            .addInterceptor { chain ->
                val item = requireNotNull(sessionItems[chain.request().url.pathSegments[4]])
                Response.Builder()
                    .request(chain.request())
                    .protocol(Protocol.HTTP_1_1)
                    .code(mediaStatus(chain, item))
                    .message("Fixture")
                    .body("".toResponseBody())
                    .build()
            }
            .build()
    val sessions = MusicSessions(api, JSONObject(), media)
    val player =
        ExoPlayer.Builder(RuntimeEnvironment.getApplication())
            .setMediaSourceFactory(
                object : MediaSource.Factory {
                    override fun setDrmSessionManagerProvider(provider: DrmSessionManagerProvider) =
                        this

                    override fun setLoadErrorHandlingPolicy(policy: LoadErrorHandlingPolicy) = this

                    override fun getSupportedTypes() = intArrayOf(C.CONTENT_TYPE_OTHER)

                    override fun createMediaSource(item: MediaItem): MediaSource =
                        SilenceMediaSource(600_000_000).apply { updateMediaItem(item) }
                }
            )
            .build()
    lateinit var controller: MusicController
        private set

    fun start(): MusicController {
        val first = sessions.prepare(queue, 0)
        return MusicController(player, api, sessions, queue, first, false, transitions::add).also {
            controller = it
        }
    }

    fun await(message: String, condition: () -> Boolean) {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
        while (!condition() && System.nanoTime() < deadline) {
            shadowOf(Looper.getMainLooper()).idle()
            CountDownLatch(1).await(5, TimeUnit.MILLISECONDS)
        }
        assertTrue(message, condition())
    }

    override fun close() {
        try {
            if (::controller.isInitialized) {
                val completion = controller.close()
                await("Music shutdown did not finish") { completion.isDone }
                completion.get(1, TimeUnit.SECONDS)
            } else sessions.close()
            assertTrue("Music sessions remained live", sessionItems.isEmpty())
        } finally {
            player.release()
        }
    }
}

internal class MusicRequestBarrier {
    val entered = CountDownLatch(1)
    val released = CountDownLatch(1)
    val cancelled = CountDownLatch(1)

    fun block(chain: Interceptor.Chain) {
        entered.countDown()
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
        while (!released.await(5, TimeUnit.MILLISECONDS)) {
            if (chain.call().isCanceled()) {
                cancelled.countDown()
                throw IOException("Cancelled fixture request")
            }
            check(System.nanoTime() < deadline) { "Fixture barrier was not released" }
        }
    }
}
