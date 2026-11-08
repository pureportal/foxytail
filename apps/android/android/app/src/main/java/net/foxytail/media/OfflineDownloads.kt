package net.foxytail.media

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.CacheKeyFactory
import androidx.media3.datasource.cache.NoOpCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.offline.DefaultDownloadIndex
import androidx.media3.exoplayer.offline.DefaultDownloaderFactory
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadManager
import androidx.media3.exoplayer.offline.DownloadNotificationHelper
import androidx.media3.exoplayer.offline.DownloadRequest
import androidx.media3.exoplayer.offline.DownloadService
import androidx.media3.exoplayer.scheduler.Requirements
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject

internal class OfflinePlayable(val mediaItem: MediaItem, val startMs: Long, val music: Boolean)

@androidx.annotation.OptIn(UnstableApi::class)
internal class OfflineDownloads private constructor(private val context: Context) {
    companion object {
        const val CHANNEL = "offline_downloads"
        private const val STOP_PAUSED = 1
        private const val SPACE_MARGIN = 256L * 1024 * 1024
        private const val EXTRA_LIMIT = 16L * 1024 * 1024
        private val subtitleTypes =
            mapOf("subrip" to MimeTypes.APPLICATION_SUBRIP, "webvtt" to MimeTypes.TEXT_VTT, "ass" to MimeTypes.TEXT_SSA, "ssa" to MimeTypes.TEXT_SSA)
        private val cacheKeys = CacheKeyFactory { spec ->
            spec.key ?: spec.uri.buildUpon().clearQuery().build().toString()
        }

        @Volatile private var instance: OfflineDownloads? = null

        fun get(context: Context): OfflineDownloads =
            instance
                ?: synchronized(this) {
                    instance ?: OfflineDownloads(context.applicationContext).also { instance = it }
                }

        fun timestamp(): String =
            SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
                .apply { timeZone = TimeZone.getTimeZone("UTC") }
                .format(Date())
    }

    private val root = File(context.getExternalFilesDir(null) ?: context.filesDir, "offline")
    private val database = StandaloneDatabaseProvider(context)
    private val cache = SimpleCache(File(root, "media"), NoOpCacheEvictor(), database)
    private val http =
        OkHttpClient.Builder()
            .followRedirects(false)
            .followSslRedirects(false)
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .build()
    private val preferences = context.getSharedPreferences("offline", Context.MODE_PRIVATE)
    private val lock = Any()
    private val revision = AtomicLong()
    private val main = Handler(Looper.getMainLooper())
    private val extras = Executors.newSingleThreadExecutor()
    @Volatile private var ticking = false

    val source: CacheDataSource.Factory =
        CacheDataSource.Factory()
            .setCache(cache)
            .setCacheKeyFactory(cacheKeys)
            .setUpstreamDataSourceFactory(OkHttpDataSource.Factory(http))
    val manager =
        DownloadManager(
            context,
            DefaultDownloadIndex(database),
            DefaultDownloaderFactory(source, Executors.newFixedThreadPool(2)),
        )
    val notifications = DownloadNotificationHelper(context, CHANNEL)

    private val ticker =
        object : Runnable {
            override fun run() {
                if (manager.currentDownloads.any { it.state == Download.STATE_DOWNLOADING }) {
                    revision.incrementAndGet()
                    main.postDelayed(this, 1000)
                } else ticking = false
            }
        }

    init {
        manager.maxParallelDownloads = 2
        manager.requirements = requirements(settings())
        manager.addListener(
            object : DownloadManager.Listener {
                override fun onDownloadChanged(manager: DownloadManager, download: Download, finalException: Exception?) =
                    changed()

                override fun onDownloadRemoved(manager: DownloadManager, download: Download) = changed()

                override fun onRequirementsStateChanged(
                    manager: DownloadManager,
                    requirements: Requirements,
                    notMetRequirements: Int,
                ) = changed()
            }
        )
    }

    private fun changed() {
        revision.incrementAndGet()
        if (!ticking) {
            ticking = true
            main.postDelayed(ticker, 1000)
        }
    }

    fun revision(): Long = revision.get()

    fun settings(): String? = preferences.getString("settings", null)

    fun owner(): String? = preferences.getString("owner", null)

    fun setOwner(owner: String) {
        require(owner.isNotEmpty() && owner.length <= 200)
        check(preferences.edit().putString("owner", owner).commit())
    }

    fun updateSettings(value: String) {
        require(value.length <= 4096)
        val parsed = JSONObject(value).toString()
        check(preferences.edit().putString("settings", parsed).commit())
        DownloadService.sendSetRequirements(context, OfflineDownloadService::class.java, requirements(parsed), false)
        changed()
    }

    private fun requirements(settings: String?): Requirements {
        val wifiOnly = settings?.let { JSONObject(it).optBoolean("wifi_only", true) } ?: true
        return Requirements(if (wifiOnly) Requirements.NETWORK_UNMETERED else Requirements.NETWORK)
    }

    private fun stored(): JSONObject = JSONObject(preferences.getString("entries", "{}") ?: "{}")

    private fun write(entries: JSONObject) {
        check(preferences.edit().putString("entries", entries.toString()).commit())
    }

    private fun modify(item: String, change: (JSONObject) -> Unit) {
        synchronized(lock) {
            val entries = stored()
            val entry = entries.optJSONObject(item) ?: return
            change(entry)
            write(entries.put(item, entry))
        }
        changed()
    }

    fun entries(): String {
        val notMet = manager.notMetRequirements
        val result = JSONArray()
        val entries = synchronized(lock) { stored() }
        entries.keys().forEach { item ->
            val entry = entries.getJSONObject(item)
            applyTransfer(entry, manager.downloadIndex.getDownload(item), notMet)
            result.put(entry)
        }
        return result.toString()
    }

    private fun applyTransfer(entry: JSONObject, download: Download?, notMet: Int) {
        if (download == null) {
            if (entry.optString("state") == "transfer") entry.put("state", "waiting")
            return
        }
        val size = if (download.contentLength > 0) download.contentLength else entry.optLong("size", 0)
        if (size > 0) entry.put("size", size)
        entry.put("received", download.bytesDownloaded)
        when (download.state) {
            Download.STATE_COMPLETED ->
                entry.put("state", "ready").put("error", JSONObject.NULL).put("received", maxOf(size, download.bytesDownloaded))
            Download.STATE_DOWNLOADING -> entry.put("state", "downloading").put("error", JSONObject.NULL)
            Download.STATE_STOPPED -> entry.put("state", "paused")
            Download.STATE_FAILED -> entry.put("state", "failed").put("error", "transfer_failed")
            else -> {
                entry.put("state", "waiting")
                if (notMet != 0)
                    entry.put(
                        "error",
                        if (notMet and Requirements.NETWORK_UNMETERED != 0) "wifi_required" else "network_unavailable",
                    )
            }
        }
    }

    private fun verified(origin: String, download: String, value: String): String {
        val uri = Uri.parse(value)
        require(
            value.startsWith("$origin/api/v1/offline/downloads/$download/") &&
                uri.scheme == "https" &&
                uri.userInfo == null &&
                uri.fragment == null &&
                uri.queryParameterNames == setOf("ticket")
        )
        return value
    }

    fun save(origin: String, owner: String, value: String) {
        val download = JSONObject(value)
        val item = UUID.fromString(download.getString("item_id")).toString()
        val id = UUID.fromString(download.getString("id")).toString()
        val delivery = download.getString("delivery")
        val fingerprint = download.getString("source_fingerprint")
        require(delivery == "original" || delivery == "converted")
        require(owner.isNotEmpty() && owner.length <= 200)
        val state = download.getString("state")
        val media = if (state == "ready") verified(origin, id, download.getString("media_url")) else null
        val previous = synchronized(lock) { stored().optJSONObject(item) }
        val replaced =
            previous != null &&
                (previous.getString("source_fingerprint") != fingerprint || previous.getString("delivery") != delivery)
        if (replaced) discard(item)
        val completed = !replaced && manager.downloadIndex.getDownload(item)?.state == Download.STATE_COMPLETED
        val size = download.optLong("size", 0).takeIf { it > 0 } ?: previous?.optLong("size", 0)?.takeIf { it > 0 }
        val entry =
            JSONObject()
                .put("item_id", item)
                .put("download_id", id)
                .put("owner", owner)
                .put("file_id", download.getString("file_id"))
                .put("source_fingerprint", fingerprint)
                .put("delivery", delivery)
                .put(
                    "state",
                    when {
                        completed || state == "ready" -> "transfer"
                        state == "failed" -> "failed"
                        else -> "preparing"
                    },
                )
                .put("received", 0)
                .put("size", size ?: JSONObject.NULL)
                .put("preparation", download.opt("progress") ?: JSONObject.NULL)
                .put("error", download.opt("error") ?: JSONObject.NULL)
                .put("outdated", false)
                .put("reported", completed && previous?.optBoolean("reported") == true)
                .put("added_at", previous?.optString("added_at")?.takeIf { it.isNotEmpty() } ?: timestamp())
                .put("metadata", download.getJSONObject("metadata"))
                .put("progress", previous?.opt("progress") ?: JSONObject.NULL)
                .put("artwork", (if (replaced) null else previous?.opt("artwork")) ?: JSONObject.NULL)
                .put("subtitles", (if (replaced) null else previous?.optJSONArray("subtitles")) ?: JSONArray())
        synchronized(lock) { write(stored().put(item, entry)) }
        if (media != null && !completed) {
            if (size != null && root.usableSpace < size + SPACE_MARGIN) {
                modify(item) { it.put("state", "failed").put("error", "storage_full") }
                return
            }
            extras.execute { fetchExtras(origin, item, id, download) }
            val request =
                DownloadRequest.Builder(item, Uri.parse(media))
                    .setMimeType(if (delivery == "converted") MimeTypes.APPLICATION_M3U8 else null)
                    .setCustomCacheKey(if (delivery == "original") "offline:$item:$fingerprint" else null)
                    .build()
            DownloadService.sendAddDownload(
                context,
                OfflineDownloadService::class.java,
                request,
                Download.STOP_REASON_NONE,
                false,
            )
        }
        changed()
    }

    private fun fetch(url: String, target: File): Boolean {
        http.newCall(Request.Builder().url(url).build()).execute().use { response ->
            val body = response.body ?: return false
            if (response.code != 200 || body.contentLength() > EXTRA_LIMIT) return false
            target.parentFile?.mkdirs()
            val temporary = File(target.path + ".part")
            temporary.outputStream().use { output ->
                val copied = body.byteStream().copyTo(output)
                if (copied > EXTRA_LIMIT) return false
            }
            return temporary.renameTo(target)
        }
    }

    private fun fetchExtras(origin: String, item: String, id: String, download: JSONObject) {
        val artwork =
            download.optString("artwork_url").takeIf { it.isNotEmpty() }?.let { url ->
                val target = File(root, "art/$item.jpg")
                runCatching { fetch(verified(origin, id, url), target) }.getOrDefault(false).takeIf { it }?.let { target.path }
            }
        val subtitles = JSONArray()
        val remote = download.optJSONArray("subtitles") ?: JSONArray()
        for (index in 0 until remote.length()) {
            val subtitle = remote.getJSONObject(index)
            val mime = subtitleTypes[subtitle.optString("codec")] ?: continue
            val subtitleId = runCatching { UUID.fromString(subtitle.getString("id")).toString() }.getOrNull() ?: continue
            val target = File(root, "subtitles/$item/$subtitleId")
            val fetched = runCatching { fetch(verified(origin, id, subtitle.getString("url")), target) }.getOrDefault(false)
            if (!fetched) continue
            subtitles.put(
                JSONObject()
                    .put("path", target.path)
                    .put("mime", mime)
                    .put("label", subtitle.optString("title").ifEmpty { subtitle.optString("language").ifEmpty { "Subtitles" } })
                    .put("language", subtitle.opt("language") ?: JSONObject.NULL)
                    .put("forced", subtitle.optBoolean("forced"))
            )
        }
        modify(item) { entry ->
            if (entry.getString("download_id") != id) return@modify
            entry.put("artwork", artwork ?: JSONObject.NULL).put("subtitles", subtitles)
        }
    }

    private fun discard(item: String) {
        DownloadService.sendRemoveDownload(context, OfflineDownloadService::class.java, item, false)
        File(root, "art/$item.jpg").delete()
        File(root, "subtitles/$item").deleteRecursively()
    }

    fun pause(item: String) {
        DownloadService.sendSetStopReason(context, OfflineDownloadService::class.java, UUID.fromString(item).toString(), STOP_PAUSED, false)
        changed()
    }

    fun remove(items: List<String>) {
        val ids = items.map { UUID.fromString(it).toString() }
        ids.forEach(::discard)
        synchronized(lock) {
            val entries = stored()
            ids.forEach { entries.remove(it) }
            write(entries)
        }
        changed()
    }

    fun update(item: String, value: String) {
        val change = JSONObject(value)
        require(value.length <= 2048)
        modify(UUID.fromString(item).toString()) { entry ->
            for (key in listOf("outdated", "reported", "progress", "error", "preparation")) {
                if (change.has(key)) entry.put(key, change.get(key))
            }
            change.optString("state").takeIf { it in setOf("failed", "paused", "waiting") }?.let { entry.put("state", it) }
        }
    }

    fun progress(item: String, position: Double, duration: Double) {
        if (duration <= 0 || position < 0) return
        val watched = position >= duration * 0.92
        modify(item) { entry ->
            entry.put(
                "progress",
                JSONObject()
                    .put("item_id", item)
                    .put("position", if (watched) 0.0 else position)
                    .put("duration", duration)
                    .put("watched", watched)
                    .put("updated_at", timestamp()),
            )
        }
    }

    fun storage(): String {
        val extras = listOf(File(root, "art"), File(root, "subtitles")).sumOf { folder ->
            folder.walkTopDown().filter { it.isFile }.sumOf { it.length() }
        }
        return JSONObject().put("used", cache.cacheSpace + extras).put("free", root.usableSpace).toString()
    }

    fun playable(item: String): OfflinePlayable? {
        val download = manager.downloadIndex.getDownload(item)?.takeIf { it.state == Download.STATE_COMPLETED } ?: return null
        val entry = synchronized(lock) { stored().optJSONObject(item) } ?: return null
        val metadata = entry.getJSONObject("metadata")
        val music = metadata.optString("kind") == "music"
        val series = metadata.optJSONObject("series")
        val title =
            if (series != null && !metadata.isNull("episode"))
                "${series.optString("title")} · E${metadata.optInt("episode")} · ${metadata.optString("title")}"
            else metadata.optString("title")
        val subtitles = entry.optJSONArray("subtitles") ?: JSONArray()
        val artwork = entry.optString("artwork").takeIf { it.isNotEmpty() && entry.opt("artwork") != JSONObject.NULL }
        val mediaItem =
            download.request
                .toMediaItem()
                .buildUpon()
                .setMediaId(item)
                .setMediaMetadata(
                    MediaMetadata.Builder()
                        .setTitle(title)
                        .setArtist(metadata.optString("artist").takeIf { music && it.isNotEmpty() })
                        .setAlbumTitle(metadata.optJSONObject("release")?.optString("title"))
                        .setArtworkUri(artwork?.let { Uri.fromFile(File(it)) })
                        .build()
                )
                .setSubtitleConfigurations(
                    (0 until subtitles.length()).map { index ->
                        val subtitle = subtitles.getJSONObject(index)
                        MediaItem.SubtitleConfiguration.Builder(Uri.fromFile(File(subtitle.getString("path"))))
                            .setMimeType(subtitle.getString("mime"))
                            .setLanguage(subtitle.optString("language").takeIf { it.isNotEmpty() && subtitle.opt("language") != JSONObject.NULL })
                            .setLabel(subtitle.optString("label"))
                            .setSelectionFlags(if (subtitle.optBoolean("forced")) C.SELECTION_FLAG_FORCED else 0)
                            .build()
                    }
                )
                .build()
        val progress = entry.optJSONObject("progress")
        val start =
            if (progress != null && !progress.optBoolean("watched")) (progress.optDouble("position", 0.0) * 1000).toLong()
            else 0L
        return OfflinePlayable(mediaItem, start, music)
    }
}
