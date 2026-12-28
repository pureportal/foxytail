package net.foxytail.media

import android.content.Context
import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

internal class VideoSource(
    val itemId: String,
    val sessionId: String,
    val item: MediaItem,
    val tracks: VideoTracks,
    val versions: List<VideoTracks>,
    val selection: VideoSelection,
    val protectedContent: Boolean,
    val resumePosition: Double,
    val duration: Double,
    val startPosition: Double,
    var revision: Long,
    val subtitleBurnIn: Boolean,
    val subtitleEmbedded: Boolean,
    val mode: String,
    val audioConverted: Boolean,
) {
    var sequence = 0L
    var revoked = false
    val chapters = tracks.chapters
    val segments = tracks.segments
}

internal data class VideoPosition(val position: Double, val duration: Double, val playing: Boolean)

internal class VideoSessions(
    val api: PlaybackApi,
    private val capabilities: JSONObject,
    preferences: PlaybackPreferences,
) {
    @Volatile
    var preferences = preferences
        private set

    @Volatile var quality: VideoQuality? = qualitySteps.find { it.height == preferences.maxQuality }

    fun changePreferences(context: Context, next: PlaybackPreferences) {
        PlaybackPreferences.save(context, next.json().toString())
        preferences = next
    }

    var queue: VideoQueueSession? = null
        private set

    fun startQueue(
        series: String?,
        from: VideoQueueStart?,
        shuffle: Boolean = false,
        startAt: Double? = null,
    ): VideoSource {
        require(queue == null)
        val selected = VideoQueueSession.start(api, series, from, shuffle)
        queue = selected
        return prepare(requireNotNull(selected.state.itemId), position = startAt)
    }

    fun advance(
        source: VideoSource,
        position: VideoPosition,
        direction: Int,
        completed: Boolean,
    ): VideoSource? {
        val selected = requireNotNull(queue)
        api.verify()
        progress(source, position)
        val next = selected.advance(direction, completed)
        revoke(source)
        return next?.let { prepare(it) }
    }

    private val addresses = ConcurrentHashMap<String, PlaybackAddress>()
    private val identifiers = ConcurrentHashMap.newKeySet<String>()
    @Volatile private var stopped = false
    val http =
        OkHttpClient.Builder()
            .followRedirects(false)
            .followSslRedirects(false)
            .callTimeout(20, TimeUnit.SECONDS)
            .addInterceptor { chain ->
                val address = chain.request().url.pathSegments.getOrNull(4)?.let(addresses::get)
                if (stopped || address == null || !address.accepts(chain.request().url))
                    throw IOException("Playback URL rejected")
                val response = chain.proceed(chain.request())
                if (response.code in 300..399) {
                    response.close()
                    throw IOException("Playback redirect rejected")
                }
                response
            }
            .build()

    fun startMovie(
        movieId: String,
        editionId: String?,
        fileId: String?,
        fingerprint: String?,
        resume: Boolean,
        startAt: Double?,
    ): VideoSource {
        playbackId(movieId)
        if (editionId != null) playbackId(editionId)
        if (fileId != null) playbackId(fileId)
        require(fingerprint == null || fileId != null && fingerprint.matches(Regex("[a-f0-9]{64}")))
        require(startAt == null || fileId != null && startAt.isFinite() && startAt >= 0.0)
        api.verify()
        val input =
            JSONObject()
                .put("capabilities", capabilities)
                .put("editionId", editionId ?: JSONObject.NULL)
                .put("fileId", fileId ?: JSONObject.NULL)
                .put("expectedFingerprint", fingerprint ?: JSONObject.NULL)
                .put("resume", resume)
                .put("startPosition", startAt ?: JSONObject.NULL)
        val result = api.request("/api/v1/movies/$movieId/play", "POST", input)
        val version = result.getJSONObject("version")
        val selected = playbackId(version.getString("fileId"))
        val hash = version.getString("fingerprint")
        require(hash.matches(Regex("[a-f0-9]{64}")))
        require(fileId == null || fileId == selected)
        require(fingerprint == null || fingerprint == hash)
        require(editionId == null || version.getString("editionId") == editionId)
        val position = result.getDouble("position")
        require(position.isFinite() && position >= 0.0)
        return prepare(
            playbackId(version.getJSONObject("item").getString("id")),
            VideoSelection(selected),
            position,
            hash,
            preferTracks = true,
        )
    }

    fun prepare(
        itemId: String,
        selection: VideoSelection? = null,
        position: Double? = null,
        fingerprint: String? = null,
        conversion: String? = null,
        preferTracks: Boolean = selection == null,
    ): VideoSource {
        playbackId(itemId)
        if (stopped) throw PlaybackApiError("playback_stopped")
        api.verify()
        val detail = api.request("/api/v1/items/$itemId")
        require(detail.getString("kind") != "music")
        val files = api.request("/api/v1/items/$itemId/tracks").getJSONArray("files")
        require(files.length() in 1..1000)
        val tracks = (0 until files.length()).map { VideoTracks(files.getJSONObject(it)) }
        require(tracks.map { it.fileId }.toSet().size == tracks.size)
        val considered = selection?.let { chosen -> tracks.indexOfFirst { it.fileId == chosen.fileId } } ?: 0
        require(considered >= 0)
        val requested = selection
        if (requested != null) tracks[considered].validate(requested)
        val input = requested?.json() ?: JSONObject()
        if (preferTracks) input.put("preferredTracks", true)
        val selectedFingerprint = requested?.let { tracks[considered].fingerprint }
        require(fingerprint == null || fingerprint == selectedFingerprint)
        if (selectedFingerprint != null) input.put("expectedFingerprint", selectedFingerprint)
        val limits =
            quality?.takeIf { it in tracks[considered].qualities }?.let {
                JSONObject(capabilities.toString())
                    .put("maxWidth", it.width)
                    .put("maxHeight", it.height)
                    .put("maxBitrate", it.bitrate)
            } ?: capabilities
        input.put("itemId", itemId).put("capabilities", limits)
        if (conversion != null) input.put("conversion", conversion)
        val resume =
            position ?: if (detail.optBoolean("watched")) 0.0 else detail.optDouble("position", 0.0)
        require(resume.isFinite() && resume >= 0)
        if (resume > 0) input.put("startPosition", resume)
        val session = api.request("/api/v1/playback-sessions", "POST", input)
        val id = playbackId(session.getString("sessionId"))
        identifiers.add(id)
        try {
            val subtitle =
                if (session.isNull("subtitleUrl")) null else session.getString("subtitleUrl")
            val address = PlaybackAddress(api.origin, session.getString("mediaUrl"), subtitle)
            require(address.sessionId == id)
            val fileId = playbackId(session.getString("fileId"))
            val file = tracks.single { it.fileId == fileId }
            require(session.getString("sourceFingerprint") == file.fingerprint)
            val plan = session.getJSONObject("plan")
            val chosen = VideoSelection.fromPlan(fileId, plan)
            file.validate(chosen)
            val expected = requested?.takeUnless { preferTracks }
            require(
                expected == null ||
                    chosen ==
                        expected.copy(
                            audio = expected.audio ?: chosen.audio,
                            video = expected.video ?: chosen.video,
                        )
            )
            require(requested == null || chosen.fileId == requested.fileId)
            require(
                (chosen.subtitle != null || chosen.sidecar != null) ==
                    (subtitle != null ||
                        plan.optBoolean("subtitleBurnIn") ||
                        plan.getBoolean("subtitleEmbedded"))
            )
            if (stopped) throw PlaybackApiError("playback_stopped")
            addresses[id] = address
            waitForPlaybackAsset(http, address.source) { stopped }
            val sensitive = detail.getBoolean("protected")
            val builder = MediaItem.Builder().setUri(address.source.toString()).setMediaId(id)
            if (!sensitive)
                builder.setMediaMetadata(
                    MediaMetadata.Builder().setTitle(detail.getString("title")).build()
                )
            if (address.source.encodedPath.endsWith("index.m3u8"))
                builder
                    .setMimeType(MimeTypes.APPLICATION_M3U8)
                    .setLiveConfiguration(
                        MediaItem.LiveConfiguration.Builder()
                            .setMinPlaybackSpeed(1f)
                            .setMaxPlaybackSpeed(1f)
                            .build()
                    )
            if (address.subtitle != null) {
                val caption =
                    file.selected(chosen) ?: throw PlaybackApiError("playback_response_invalid")
                val configuration =
                    MediaItem.SubtitleConfiguration.Builder(Uri.parse(address.subtitle.toString()))
                        .setMimeType(MimeTypes.TEXT_VTT)
                        .setLanguage(caption.language)
                        .setId("foxytail-caption-$id")
                        .setSelectionFlags(C.SELECTION_FLAG_DEFAULT)
                        .setLabel(if (sensitive) "Subtitles" else caption.label)
                        .build()
                builder.setSubtitleConfigurations(listOf(configuration))
            }
            val duration = plan.getDouble("duration")
            require(duration.isFinite() && duration > 0)
            val start = plan.optDouble("startPosition", 0.0)
            require(start.isFinite() && start in 0.0..duration)
            val source =
                VideoSource(
                    itemId,
                    id,
                    builder.build(),
                    file,
                    tracks,
                    chosen,
                    sensitive,
                    resume.coerceAtMost(duration),
                    duration,
                    start,
                    detail.optLong("revision", 0),
                    plan.optBoolean("subtitleBurnIn"),
                    plan.getBoolean("subtitleEmbedded"),
                    plan.getString("mode"),
                    plan.getBoolean("audioConversion"),
                )
            queue?.attach(source)
            return source
        } catch (error: Exception) {
            try {
                cancel(id)
            } catch (_: Exception) {
                android.util.Log.w("FoxytailMedia", "Playback session cancellation failed")
            }
            throw error
        }
    }

    fun progress(
        source: VideoSource,
        position: VideoPosition,
        telemetry: JSONObject? = null,
        watchedHere: Boolean = true,
    ) {
        if (source.revoked || position.duration <= 0) return
        val item = api.request("/api/v1/items/${source.itemId}")
        if (item.getBoolean("protected") != source.protectedContent)
            throw PlaybackApiError("playback_unavailable")
        require(
            position.position.isFinite() && position.position >= 0 && position.duration.isFinite()
        )
        val post = {
            api.request(
                "/api/v1/playback-sessions/${source.sessionId}/progress",
                "POST",
                JSONObject()
                    .put("position", position.position.coerceAtMost(position.duration))
                    .put("duration", position.duration)
                    .put("sequence", ++source.sequence)
                    .put("revision", source.revision)
                    .apply { telemetry?.let { put("telemetry", it) } },
            )
        }
        val result =
            try {
                post()
            } catch (error: PlaybackApiError) {
                if (error.code != PlaybackApiError.STALE_REVISION || !watchedHere) throw error
                source.revision = item.optLong("revision", 0)
                post()
            }
        source.revision = result.getLong("revision")
    }

    fun rememberChoice(source: VideoSource, choice: JSONObject) {
        if (source.protectedContent) return
        api.request(
            "/api/v1/items/${source.itemId}/languages",
            "PUT",
            JSONObject(choice.toString()).put("fileId", source.tracks.fileId),
        )
    }

    fun preview(source: VideoSource, seconds: Long): Call? =
        addresses[source.sessionId]
            ?.takeIf { source.selection.video != null }
            ?.let { http.newCall(Request.Builder().url(it.preview(seconds)).build()) }

    fun renew(source: VideoSource) {
        api.verify()
        if (!source.revoked)
            api.request("/api/v1/playback-sessions/${source.sessionId}/renew", "POST")
    }

    fun revoke(source: VideoSource) {
        if (!source.revoked) {
            cancel(source.sessionId)
            source.revoked = true
        }
    }

    private fun cancel(id: String) {
        api.request("/api/v1/playback-sessions/$id", "DELETE")
        addresses.remove(id)
        identifiers.remove(id)
    }

    fun halt() {
        stopped = true
        addresses.clear()
        http.dispatcher.cancelAll()
    }

    fun close() {
        halt()
        identifiers.toList().forEach { id ->
            try {
                cancel(id)
            } catch (_: Exception) {
                android.util.Log.w("FoxytailMedia", "Playback session cancellation failed")
            }
        }
    }
}
