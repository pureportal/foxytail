package net.foxytail.media

import android.net.Uri
import android.util.Log
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import java.io.IOException
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import okhttp3.Dispatcher
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import org.json.JSONObject

internal class MusicTrack(
    var position: Int,
    val itemId: String,
    val sessionId: String,
    val fileId: String,
    val sourceFingerprint: String,
    val item: MediaItem,
    var revision: Long,
    var duration: Double,
    val resumePosition: Double,
) {
    var sequence = 0L
}

internal data class MusicRenewalFailure(val sessionId: String, val error: Exception)

internal class MusicSessions(
    private val api: PlaybackApi,
    private val capabilities: JSONObject,
    transport: OkHttpClient = OkHttpClient(),
) {
    private val addresses = ConcurrentHashMap<String, PlaybackAddress>()
    private val identifiers = ConcurrentHashMap.newKeySet<String>()
    private val preparations = ConcurrentHashMap<PlaybackRequestScope, CompletableFuture<Void>>()
    private val activeRequests = mutableMapOf<PlaybackRequestScope, Int>()
    private val retirement = PlaybackRequestScope()
    @Volatile private var closed = false
    val http =
        transport
            .newBuilder()
            .dispatcher(Dispatcher())
            .followRedirects(false)
            .followSslRedirects(false)
            .callTimeout(20, TimeUnit.SECONDS)
            .apply {
                interceptors()
                    .add(
                        0,
                        Interceptor { chain ->
                            val url = chain.request().url
                            val address = url.pathSegments.getOrNull(4)?.let(addresses::get)
                            if (closed || address == null || !address.accepts(url))
                                throw IOException("Music URL rejected")
                            val response = chain.proceed(chain.request())
                            if (response.code in 300..399) {
                                response.close()
                                throw IOException("Music redirect rejected")
                            }
                            response
                        },
                    )
            }
            .build()

    private fun cover(artwork: JSONObject): Uri? =
        try {
            Uri.fromFile(api.cover(artwork))
        } catch (error: Exception) {
            Log.w("MusicSessions", "Album cover unavailable", error)
            null
        }

    fun prepare(
        queue: MusicQueueState,
        position: Int,
        scope: PlaybackRequestScope = PlaybackRequestScope(),
    ): MusicTrack {
        val finished = CompletableFuture<Void>()
        preparations[scope] = finished
        try {
            if (closed) scope.cancel()
            scope.check()
            api.verify(scope)
            val id = queue.items[position]
            val detail = api.request("/api/v1/items/$id", scope = scope)
            if (detail.getString("kind") != "music" || detail.getBoolean("protected"))
                throw PlaybackApiError("music_unavailable")
            scope.check()
            val session =
                api.request(
                    "/api/v1/playback-sessions",
                    "POST",
                    JSONObject()
                        .put("itemId", id)
                        .put("musicOnly", true)
                        .put("capabilities", capabilities),
                )
            val sessionId =
                session.getString("sessionId").also {
                    require(UUID.fromString(it).toString() == it)
                }
            identifiers.add(sessionId)
            try {
                scope.check()
                val address = PlaybackAddress(api.origin, session.getString("mediaUrl"))
                require(address.sessionId == sessionId)
                if (closed) throw PlaybackApiError("music_stopped")
                addresses[sessionId] = address
                waitForPlaybackAsset(http, address.source, scope) { closed }
                scope.check()
                val metadata = MediaMetadata.Builder().setTitle(detail.getString("title"))
                val fields = detail.getJSONObject("metadata")
                (fields.opt("artist") as? String)
                    ?.takeIf { it.isNotEmpty() }
                    ?.let(metadata::setArtist)
                (fields.opt("album") as? String)
                    ?.takeIf { it.isNotEmpty() }
                    ?.let(metadata::setAlbumTitle)
                detail.optJSONObject("artwork")?.let(::cover)?.let(metadata::setArtworkUri)
                val builder =
                    MediaItem.Builder()
                        .setUri(address.source.toString())
                        .setMediaId(sessionId)
                        .setMediaMetadata(metadata.build())
                if (address.source.encodedPath.endsWith("/index.m3u8"))
                    builder.setMimeType(MimeTypes.APPLICATION_M3U8)
                return MusicTrack(
                    position,
                    id,
                    sessionId,
                    session.getString("fileId"),
                    session.getString("sourceFingerprint"),
                    builder.build(),
                    detail.optLong("revision", 0),
                    session.getJSONObject("plan").getDouble("duration"),
                    if (detail.optBoolean("watched")) 0.0
                    else
                        detail.optDouble("position", 0.0).takeIf { it.isFinite() && it >= 0 }
                            ?: 0.0,
                )
            } catch (error: Exception) {
                cancel(sessionId)
                throw error
            }
        } finally {
            preparations.remove(scope)
            finished.complete(null)
        }
    }

    private fun <T> active(scope: PlaybackRequestScope, action: () -> T): T {
        synchronized(activeRequests) {
            if (closed) scope.cancel()
            scope.check()
            activeRequests[scope] = (activeRequests[scope] ?: 0) + 1
        }
        return try {
            action()
        } finally {
            synchronized(activeRequests) {
                val remaining = requireNotNull(activeRequests[scope]) - 1
                if (remaining == 0) activeRequests.remove(scope)
                else activeRequests[scope] = remaining
            }
        }
    }

    fun progress(
        track: MusicTrack,
        position: Double,
        duration: Double,
        scope: PlaybackRequestScope = PlaybackRequestScope(),
    ) = active(scope) { finishProgress(track, position, duration, scope) }

    fun finishProgress(
        track: MusicTrack,
        position: Double,
        duration: Double,
        scope: PlaybackRequestScope,
    ) {
        if (duration <= 0 || !duration.isFinite() || position < 0 || !position.isFinite()) return
        addresses.computeIfPresent(track.sessionId) { _, address ->
            val post = {
                api.request(
                        "/api/v1/playback-sessions/${track.sessionId}/progress",
                        "POST",
                        JSONObject()
                            .put("position", position.coerceAtMost(duration))
                            .put("duration", duration)
                            .put("sequence", ++track.sequence)
                            .put("revision", track.revision),
                        scope,
                    )
                    .getLong("revision")
            }
            track.revision =
                try {
                    post()
                } catch (error: PlaybackApiError) {
                    if (error.code != PlaybackApiError.STALE_REVISION) throw error
                    track.revision =
                        api.request("/api/v1/items/${track.itemId}", scope = scope)
                            .optLong("revision", 0)
                    post()
                }
            address
        }
    }

    fun renew(scope: PlaybackRequestScope = PlaybackRequestScope()): List<MusicRenewalFailure> =
        active(scope) {
            api.verify(scope)
            val failures = mutableListOf<MusicRenewalFailure>()
            addresses.keys.toList().forEach {
                try {
                    addresses.computeIfPresent(it) { _, address ->
                        api.request("/api/v1/playback-sessions/$it/renew", "POST", scope = scope)
                        address
                    }
                } catch (error: Exception) {
                    scope.check()
                    failures.add(MusicRenewalFailure(it, error))
                }
            }
            failures
        }

    fun cancel(id: String, scope: PlaybackRequestScope = retirement): Boolean {
        addresses.remove(id)
        return try {
            api.request("/api/v1/playback-sessions/$id", "DELETE", scope = scope)
            identifiers.remove(id)
            true
        } catch (_: Exception) {
            android.util.Log.w("FoxytailMedia", "Music session cancellation failed")
            false
        }
    }

    fun halt() {
        closed = true
        synchronized(activeRequests) { activeRequests.keys.toList() }
            .forEach(PlaybackRequestScope::cancel)
        retirement.cancel()
        preparations.keys.toList().forEach(PlaybackRequestScope::cancel)
        http.dispatcher.cancelAll()
    }

    fun close(scope: PlaybackRequestScope = PlaybackRequestScope()): Boolean {
        halt()
        preparations.values.toList().forEach { it.join() }
        return identifiers.toList().map { cancel(it, scope) }.all { it }
    }
}
