package net.foxytail.media

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.net.Uri
import android.view.HapticFeedbackConstants
import android.view.inputmethod.InputMethodManager
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.modules.blob.BlobModule
import com.facebook.react.uimanager.UIManagerHelper
import java.util.concurrent.Executors
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLPeerUnverifiedException
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okio.Buffer
import org.json.JSONObject

@ReactModule(name = MediaModule.NAME)
class MediaModule(private val context: ReactApplicationContext) : NativeMediaSpec(context) {
    companion object {
        const val NAME = "FoxytailMedia"
        private const val HOME_ROLE_REQUEST = 4107
    }

    private val playbackGeneration = AtomicLong()
    private val credentials = CredentialStore(context)
    private val servers = ServerStore(context)
    private val nzbPicker = NzbPicker(context)
    private val serverCodes = ServerCodePicker(context)
    private val serverDiscovery = LocalServerDiscovery(context)
    override fun discoverServers(promise: Promise) { serverDiscovery.start(promise) }
    override fun cancelServerDiscovery(promise: Promise) { serverDiscovery.cancel(promise) }
    override fun selectNzb(promise: Promise) { nzbPicker.choose(promise) }
    internal fun selectedNzb(uri: Uri?) { nzbPicker.selected(uri) }
    private val documents = DocumentPicker(context)
    override fun canPickDocuments(promise: Promise) { promise.resolve(documents.available()) }
    override fun pickTextDocument(promise: Promise) { documents.chooseText(promise) }
    override fun pickImage(promise: Promise) { documents.chooseImage(promise) }
    internal fun selectedDocument(uri: Uri?) { documents.selected(uri) }
    private val uploadDocuments = UploadDocuments(context)
    override fun pickUploadFiles(kind: String, promise: Promise) { uploadDocuments.choose(kind, promise) }
    internal fun selectedUploads(uris: List<Uri>) { uploadDocuments.selected(uris) }
    override fun copyText(text: String, promise: Promise) {
        context.runOnUiQueueThread {
            try {
                val clipboard = context.getSystemService(ClipboardManager::class.java)
                clipboard.setPrimaryClip(ClipData.newPlainText("Foxytail", text))
                promise.resolve(null)
            } catch (error: Exception) {
                promise.reject("copy_failed", "Text could not be copied.", error)
            }
        }
    }
    override fun longPressFeedback() {
        context.runOnUiQueueThread {
            context.currentActivity?.window?.decorView?.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
        }
    }
    override fun closeKeyboard(input: Double) {
        context.runOnUiQueueThread {
            val field = UIManagerHelper.getUIManagerForReactTag(context, input.toInt())?.resolveView(input.toInt())
            if (field != null) {
                context.getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(field.windowToken, 0)
            }
        }
    }
    override fun canScanServerCode(promise: Promise) { promise.resolve(serverCodes.available()) }
    override fun scanServerCode(promise: Promise) { serverCodes.choose(promise) }
    internal fun scannedServerCode(selection: String?, value: String?) { serverCodes.selected(selection, value) }
    override fun connectionQrCode(value: String, promise: Promise) {
        network.execute {
            try { promise.resolve(ConnectionQrCode.image(value)) }
            catch (_: Exception) { promise.reject("qr_generation_failed", "The pairing QR could not be created. Use the device code.") }
        }
    }
    private val network = Executors.newFixedThreadPool(4)
    private val artworkNetwork = Executors.newFixedThreadPool(4)
    override fun readTheme(promise: Promise) {
        try {
            promise.resolve(context.getSharedPreferences("appearance", android.content.Context.MODE_PRIVATE).getString("theme", null))
        } catch (error: Exception) {
            promise.reject("theme_read_failed", "Appearance could not be restored. Choose a theme to save it again.", error)
        }
    }

    override fun writeTheme(theme: String, promise: Promise) {
        if (theme.toByteArray(Charsets.UTF_8).size > 16384) {
            promise.reject("theme_too_large", "Theme is too large. Use a file under 16 KB.")
            return
        }
        network.execute {
            try {
                val saved = context.getSharedPreferences("appearance", android.content.Context.MODE_PRIVATE).edit().putString("theme", theme).commit()
                if (saved) promise.resolve(null)
                else promise.reject("theme_write_failed", "Appearance could not be saved. Try again.")
            } catch (error: Exception) {
                promise.reject("theme_write_failed", "Appearance could not be saved. Try again.", error)
            }
        }
    }

    override fun readerPreferences(promise: Promise) {
        network.execute {
            try {
                promise.resolve(context.getSharedPreferences("reader", android.content.Context.MODE_PRIVATE).getString("preferences", null))
            } catch (error: Exception) {
                promise.reject("reader_preferences_failed", "Reading settings could not be read.", error)
            }
        }
    }

    override fun saveReaderPreferences(preferences: String, promise: Promise) {
        if (preferences.length > 4096) {
            promise.reject("reader_preferences_too_large", "Reading settings are too large.")
            return
        }
        network.execute {
            val store = context.getSharedPreferences("reader", android.content.Context.MODE_PRIVATE)
            if (store.edit().putString("preferences", preferences).commit()) promise.resolve(null)
            else promise.reject("reader_preferences_failed", "Reading settings could not be saved. Try again.")
        }
    }

    override fun browsingSorts(promise: Promise) {
        network.execute {
            try {
                promise.resolve(context.getSharedPreferences("browsing", android.content.Context.MODE_PRIVATE).getString("sorts", null))
            } catch (error: Exception) {
                promise.reject("browsing_sorts_failed", "Sort order could not be read.", error)
            }
        }
    }

    override fun saveBrowsingSorts(sorts: String, promise: Promise) {
        if (sorts.length > 16384) {
            promise.reject("browsing_sorts_too_large", "Sort order is too large.")
            return
        }
        network.execute {
            val store = context.getSharedPreferences("browsing", android.content.Context.MODE_PRIVATE)
            if (store.edit().putString("sorts", sorts).commit()) promise.resolve(null)
            else promise.reject("browsing_sorts_failed", "Sort order could not be saved.")
        }
    }

    override fun advancedSettings(promise: Promise) {
        network.execute {
            try {
                promise.resolve(context.getSharedPreferences("settings", android.content.Context.MODE_PRIVATE).getBoolean("advanced", false))
            } catch (error: Exception) {
                promise.reject("advanced_settings_failed", "Advanced settings could not be read.", error)
            }
        }
    }

    override fun saveAdvancedSettings(enabled: Boolean, promise: Promise) {
        network.execute {
            val store = context.getSharedPreferences("settings", android.content.Context.MODE_PRIVATE)
            if (store.edit().putBoolean("advanced", enabled).commit()) promise.resolve(null)
            else promise.reject("advanced_settings_failed", "Advanced settings could not be saved.")
        }
    }

    private val launcher = LauncherApps(context)

    override fun isHomeApp(promise: Promise) { promise.resolve(launcher.isDefaultHome()) }

    override fun launcherApps(promise: Promise) {
        network.execute {
            try {
                promise.resolve(launcher.installed().toString())
            } catch (error: Exception) {
                promise.reject("launcher_apps_failed", "Apps could not be listed.", error)
            }
        }
    }

    override fun launchApp(packageName: String, promise: Promise) {
        try {
            launcher.launch(packageName)
            promise.resolve(null)
        } catch (error: android.content.pm.PackageManager.NameNotFoundException) {
            promise.reject("app_missing", "This app is no longer installed.", error)
        } catch (error: Exception) {
            promise.reject("launch_failed", "The app could not be opened.", error)
        }
    }

    override fun openSystemSettings(promise: Promise) {
        try {
            launcher.openSystemSettings()
            promise.resolve(null)
        } catch (error: Exception) {
            promise.reject("system_settings_failed", "Settings could not be opened.", error)
        }
    }

    override fun requestHomeRole(promise: Promise) {
        val activity = context.currentActivity
        if (activity == null) {
            promise.reject("home_role_failed", "Open Foxytail to make it the home app.")
            return
        }
        try {
            activity.startActivityForResult(launcher.homeRoleIntent(), HOME_ROLE_REQUEST)
            promise.resolve(null)
        } catch (error: Exception) {
            promise.reject("home_role_failed", "The home app could not be changed.", error)
        }
    }

    override fun pinnedApps(promise: Promise) {
        network.execute {
            try {
                promise.resolve(launcher.pinned())
            } catch (error: Exception) {
                promise.reject("pinned_apps_failed", "Sidebar apps could not be read.", error)
            }
        }
    }

    override fun savePinnedApps(packages: String, promise: Promise) {
        if (packages.length > 16384) {
            promise.reject("pinned_apps_too_large", "Too many sidebar apps.")
            return
        }
        network.execute {
            if (launcher.savePinned(packages)) promise.resolve(null)
            else promise.reject("pinned_apps_failed", "Sidebar apps could not be saved.")
        }
    }

    override fun playbackPreferences(promise: Promise) {
        network.execute {
            try {
                promise.resolve(PlaybackPreferences.read(context).json().toString())
            } catch (error: Exception) {
                promise.reject("playback_preferences_failed", "Playback settings could not be read.", error)
            }
        }
    }

    override fun savePlaybackPreferences(preferences: String, promise: Promise) {
        network.execute {
            try {
                PlaybackPreferences.save(context, preferences)
                promise.resolve(null)
            } catch (error: Exception) {
                promise.reject("playback_preferences_failed", "Playback settings could not be saved. Try again.", error)
            }
        }
    }
    private val http =
        OkHttpClient.Builder()
            .followRedirects(false)
            .followSslRedirects(false)
            .callTimeout(20, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .addInterceptor(DeviceAuthorizationInterceptor())
            .build()
    private val books by lazy { BookResources(context, http) }
    private val uploads by lazy { http.newBuilder().callTimeout(2, TimeUnit.MINUTES).build() }

    init {
        ArtworkCache.install(context.cacheDir)
    }
    @Volatile private var sessionOrigin: String? = null
    @Volatile private var sessionAuthorization: String? = null
    @Volatile private var selectedOrigin: String? = null
    @Volatile private var selectedServerId: String? = null
    @Volatile private var preparingVideo: VideoSessions? = null
    @Volatile private var preparingMusic: MusicSessions? = null

    private fun nextPlayback(): Long =
        synchronized(playbackGeneration) {
            preparingVideo?.halt()
            preparingMusic?.halt()
            preparingVideo = null
            preparingMusic = null
            playbackGeneration.incrementAndGet()
        }

    private fun stopForReplacement(generation: Long): CompletableFuture<Void> {
        val stopped = CompletableFuture<Void>()
        context.runOnUiQueueThread {
            if (generation != playbackGeneration.get()) {
                stopped.completeExceptionally(PlaybackApiError("playback_stopped"))
                return@runOnUiQueueThread
            }
            PlayerStore.stop().whenComplete { _, _ -> stopped.complete(null) }
        }
        return stopped
    }

    private fun settleStop(promise: Promise, error: Throwable?) {
        val code = generateSequence(error) { it.cause }.filterIsInstance<PlaybackApiError>().firstOrNull()?.code
        when {
            error == null -> promise.resolve(null)
            code == "music_cleanup_timeout" -> promise.reject("playback_cleanup_failed", "Playback stopped. Server cleanup timed out.")
            code == "music_cleanup_failed" -> promise.reject("playback_cleanup_failed", "Playback stopped. Server cleanup could not finish.")
            else -> promise.reject("progress_save_failed", "Playback stopped. Progress could not be saved.")
        }
    }

    override fun getName() = NAME

    private val offline get() = OfflineDownloads.get(context)

    private fun offlineTask(promise: Promise, work: () -> Any?) {
        network.execute {
            try {
                promise.resolve(work().takeUnless { it == Unit })
            } catch (error: Exception) {
                promise.reject("offline_failed", "Offline downloads are unavailable. Try again.", error)
            }
        }
    }

    override fun offlineEntries(promise: Promise) = offlineTask(promise) { offline.entries() }

    override fun offlineSettings(promise: Promise) = offlineTask(promise) { offline.settings() }

    override fun offlineUpdateSettings(settings: String, promise: Promise) =
        offlineTask(promise) { offline.updateSettings(settings) }

    override fun offlineStorage(promise: Promise) = offlineTask(promise) { offline.storage() }

    override fun offlineSave(owner: String, download: String, promise: Promise) {
        val origin = selectedOrigin
        if (origin == null) {
            promise.reject("offline_failed", "Connect to a server to download.")
            return
        }
        offlineTask(promise) { offline.save(origin, owner, download) }
    }

    override fun offlinePause(itemId: String, promise: Promise) = offlineTask(promise) { offline.pause(itemId) }

    override fun offlineRemove(itemIds: String, promise: Promise) =
        offlineTask(promise) {
            val ids = org.json.JSONArray(itemIds)
            offline.remove((0 until ids.length()).map(ids::getString))
        }

    override fun offlineUpdate(itemId: String, change: String, promise: Promise) =
        offlineTask(promise) { offline.update(itemId, change) }

    override fun offlineRevision(promise: Promise) = offlineTask(promise) { offline.revision().toDouble() }

    override fun offlineOwner(promise: Promise) = offlineTask(promise) { offline.owner() }

    override fun setOfflineOwner(owner: String, promise: Promise) = offlineTask(promise) { offline.setOwner(owner) }

    override fun offlinePlay(itemIds: String, index: Double, promise: Promise) {
        network.execute {
            val ids = org.json.JSONArray(itemIds)
            val items = (0 until ids.length()).mapNotNull { offline.playable(ids.getString(it)) }
            val start = index.toInt()
            if (items.size != ids.length() || start !in items.indices) {
                promise.reject("offline_unavailable", "This download is unavailable. Download it again.")
                return@execute
            }
            nextPlayback()
            context.runOnUiQueueThread {
                try {
                    PlayerStore.loadOffline(context, items, start)
                    context.startActivity(
                        Intent(context, PlaybackActivity::class.java)
                            .addFlags(
                                Intent.FLAG_ACTIVITY_NEW_TASK or
                                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                                    Intent.FLAG_ACTIVITY_SINGLE_TOP
                            )
                    )
                    val service = Intent(context, PlaybackService::class.java)
                    if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(service)
                    else context.startService(service)
                    promise.resolve(null)
                } catch (_: Exception) {
                    PlayerStore.stop()
                    promise.reject("offline_unavailable", "This download could not start.")
                }
            }
        }
    }

    private fun selfUpdater(): SelfUpdater =
        (context.applicationContext as MainApplication).selfUpdater ?: error("This build is updated by its store.")
    override fun appUpdateState(promise: Promise) {
        try { promise.resolve(selfUpdater().snapshot()) }
        catch (error: Exception) { promise.reject("app_update_failed", error.message, error) }
    }
    override fun checkAppUpdate(origin: String, automatic: Boolean, promise: Promise) {
        try {
            require(serverAddress(origin).toString().removeSuffix("/") == origin)
            selfUpdater().check(origin, automatic, context.currentActivity)
            promise.resolve(null)
        } catch (error: Exception) { promise.reject("app_update_failed", error.message, error) }
    }
    override fun setAutomaticAppUpdates(enabled: Boolean, promise: Promise) {
        try { selfUpdater().automatic(enabled); promise.resolve(null) }
        catch (error: Exception) { promise.reject("app_update_failed", error.message, error) }
    }
    override fun installAppUpdate(promise: Promise) {
        context.runOnUiQueueThread {
            try {
                val activity = context.currentActivity ?: error("Open Foxytail to install the update.")
                selfUpdater().install(activity, false)
                promise.resolve(null)
            } catch (error: Exception) { promise.reject("app_update_failed", error.message, error) }
        }
    }

    override fun request(url: String, options: String, promise: Promise) {
        network.execute {
            try {
                val uri = apiAddress(url, selectedOrigin)
                val origin = addressOrigin(uri).toString().removeSuffix("/")
                val values = JSONObject(options)
                val method = values.optString("method", "GET")
                require(method in listOf("GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"))
                val request = Request.Builder().url(uri)
                val headers = values.optJSONObject("headers")
                val discovery = uri.encodedPath == "/.well-known/media-platform"
                require(
                    if (discovery) method == "GET" && values.optString("body").isEmpty()
                    else origin == selectedOrigin
                )
                headers?.keys()?.forEach { name ->
                    require(
                        name.lowercase() in
                            listOf(
                                "authorization",
                                "content-type",
                                "x-csrf-token",
                                "x-foxytail-profile",
                                "x-foxytail-permissions",
                            )
                    )
                    require(!discovery || name.equals("content-type", true))
                    request.header(name, headers.getString(name))
                }
                val authorization = headers?.optString("Authorization")
                if (!authorization.isNullOrEmpty() && authorization.startsWith("Bearer ")) {
                    request.tag(DeviceCredentialSession::class.java, DeviceCredentialSessions.current(origin, authorization))
                    sessionOrigin = origin
                    sessionAuthorization = authorization
                }
                val contentType = headers?.keys()?.asSequence()
                    ?.firstOrNull { it.equals("content-type", true) }
                    ?.let { headers.getString(it) } ?: "application/json"
                require(contentType in listOf("application/json", "application/x-www-form-urlencoded"))
                val blob = values.optJSONObject("blob")
                val document = values.optJSONObject("document")
                val body =
                    if (method == "GET" || method == "HEAD") null
                    else if (document != null) uploadDocuments.body(document)
                    else if (blob != null)
                        requireNotNull(
                            context.getNativeModule(BlobModule::class.java)
                                ?.resolve(blob.getString("blobId"), blob.getInt("offset"), blob.getInt("size"))
                        ).toRequestBody("application/octet-stream".toMediaType())
                    else
                        values.optString("body", "").toRequestBody(contentType.toMediaType())
                (if (blob == null && document == null) http else uploads).newCall(request.method(method, body).build()).execute().use { response ->
                    require(response.code !in 300..399)
                    val buffer = Buffer()
                    response.body?.source()?.let { source ->
                        val limit = 4L * 1024 * 1024
                        while (buffer.size <= limit) {
                            if (source.read(buffer, minOf(8192L, limit + 1 - buffer.size)) == -1L)
                                break
                        }
                        require(buffer.size <= limit)
                    }
                    val text = buffer.readUtf8()
                    promise.resolve(
                        JSONObject().put("status", response.code).put("body", text).toString()
                    )
                }
            } catch (error: DeviceCredentialFailure) {
                promise.resolve(JSONObject().put("status", error.status).put("body", JSONObject().put("error", error.code).toString()).toString())
            } catch (error: SSLHandshakeException) {
                promise.reject("certificate_failed", "Server certificate could not be verified")
            } catch (error: SSLPeerUnverifiedException) {
                promise.reject("certificate_failed", "Server certificate could not be verified")
            } catch (error: Exception) {
                android.util.Log.w(NAME, "Server request failed", error)
                promise.reject("network_failed", "Server request failed")
            }
        }
    }

    override fun bookResource(url: String, version: String, promise: Promise) {
        val origin = selectedOrigin
        val authorization = sessionAuthorization
        if (origin == null || origin != sessionOrigin || authorization == null) {
            promise.reject("session_changed", "Reconnect before reading")
            return
        }
        network.execute {
            try {
                promise.resolve("file://${books.download(url, version, origin, authorization).absolutePath}")
            } catch (_: Exception) {
                promise.reject("book_unavailable", "This book could not be opened.")
            }
        }
    }

    override fun artwork(
        kind: String,
        id: String,
        backdrop: Boolean,
        fingerprint: String,
        profile: String,
        permissions: String,
        unlocked: Boolean,
        promise: Promise,
    ) {
        cachedImage(promise) { ArtworkRequest(kind, id, backdrop, fingerprint, profile, permissions, unlocked) }
    }

    override fun discoverImage(
        size: String,
        file: String,
        profile: String,
        permissions: String,
        unlocked: Boolean,
        promise: Promise,
    ) {
        cachedImage(promise) { DiscoverImageRequest(size, file, profile, permissions, unlocked) }
    }

    private fun cachedImage(promise: Promise, request: () -> ImageRequest) {
        val origin = selectedOrigin
        val authorization = sessionAuthorization
        if (origin == null || origin != sessionOrigin || authorization == null) {
            promise.reject("session_changed", "Reconnect before loading images")
            return
        }
        artworkNetwork.execute {
            try {
                promise.resolve("file://${ArtworkCache.file(http, origin, authorization, request()).absolutePath}")
            } catch (_: Exception) {
                promise.reject("image_unavailable", "Image is unavailable")
            }
        }
    }

    override fun pdfPage(path: String, page: Double, width: Double, promise: Promise) {
        network.execute {
            try {
                promise.resolve(books.pdfPage(path.removePrefix("file://"), page.toInt(), width.toInt()))
            } catch (_: Exception) {
                promise.reject("book_unavailable", "This page could not be shown.")
            }
        }
    }

    override fun startVideo(
        origin: String,
        profileId: String,
        sessionId: String,
        permissionsVersion: String,
        itemId: String,
        startAt: Double?,
        promise: Promise,
    ) {
        startVideoPlayback(origin, profileId, sessionId, permissionsVersion, promise) {
            it.prepare(itemId, position = startAt)
        }
    }

    override fun startVideoQueue(
        origin: String,
        profileId: String,
        sessionId: String,
        permissionsVersion: String,
        seriesId: String?,
        startEpisodeId: String?,
        order: String?,
        orderId: String?,
        shuffle: Boolean,
        startAt: Double?,
        promise: Promise,
    ) {
        val from = startEpisodeId?.let { VideoQueueStart(it, order, orderId) }
        startVideoPlayback(origin, profileId, sessionId, permissionsVersion, promise) {
            it.startQueue(seriesId, from, shuffle, startAt)
        }
    }

    override fun startMovie(
        origin: String,
        profileId: String,
        sessionId: String,
        permissionsVersion: String,
        movieId: String,
        editionId: String?,
        fileId: String?,
        fingerprint: String?,
        resume: Boolean,
        startAt: Double?,
        promise: Promise,
    ) {
        startVideoPlayback(origin, profileId, sessionId, permissionsVersion, promise) {
            it.startMovie(movieId, editionId, fileId, fingerprint, resume, startAt)
        }
    }

    private fun startVideoPlayback(
        origin: String,
        profileId: String,
        sessionId: String,
        permissionsVersion: String,
        promise: Promise,
        prepare: (VideoSessions) -> VideoSource,
    ) {
        val generation = nextPlayback()
        val authorization = sessionAuthorization
        if (origin != selectedOrigin || origin != sessionOrigin || authorization == null) {
            promise.reject("playback_session_changed", "Reconnect before playing video")
            return
        }
        val stopped = stopForReplacement(generation)
        network.execute {
            var sessions: VideoSessions? = null
            try {
                stopped.join()
                require(generation == playbackGeneration.get())
                sessions =
                    VideoSessions(
                        PlaybackApi(origin, authorization, profileId, sessionId, permissionsVersion),
                        videoCapabilities(reactApplicationContext),
                        PlaybackPreferences.read(reactApplicationContext),
                    )
                val prepared = sessions
                synchronized(playbackGeneration) {
                    require(generation == playbackGeneration.get())
                    preparingVideo = prepared
                }
                val first = prepare(prepared)
                context.runOnUiQueueThread {
                    if (
                        generation != playbackGeneration.get() ||
                            origin != selectedOrigin ||
                            authorization != sessionAuthorization
                    ) {
                        network.execute { prepared.close() }
                        promise.reject("playback_session_changed", "Playback session changed")
                        return@runOnUiQueueThread
                    }
                    try {
                        context.stopService(Intent(context, PlaybackService::class.java))
                        PlayerStore.loadVideo(context, prepared, first) {
                            network.execute {
                                try {
                                    prepared.api.request("/api/v1/protected-libraries/lock", "POST")
                                } catch (_: Exception) {
                                    android.util.Log.w(NAME, "Protected session lock failed")
                                }
                            }
                        }
                        synchronized(playbackGeneration) {
                            if (preparingVideo === prepared) preparingVideo = null
                        }
                        context.startActivity(
                            Intent(context, PlaybackActivity::class.java)
                                .addFlags(
                                    Intent.FLAG_ACTIVITY_NEW_TASK or
                                        Intent.FLAG_ACTIVITY_CLEAR_TOP or
                                        Intent.FLAG_ACTIVITY_SINGLE_TOP
                                )
                        )
                        if (!first.protectedContent) {
                            val service = Intent(context, PlaybackService::class.java)
                            if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(service)
                            else context.startService(service)
                        }
                        promise.resolve(null)
                    } catch (error: Exception) {
                        android.util.Log.w(NAME, "Video player could not start", error)
                        PlayerStore.stop()
                        network.execute { prepared.close() }
                        promise.reject("video_playback_failed", "Video could not start")
                    }
                }
            } catch (error: Exception) {
                android.util.Log.w(NAME, "Video session could not start", error)
                sessions?.close()
                if (
                    error is PlaybackApiError &&
                        error.code in listOf("video_queue_complete", "video_queue_blocked")
                )
                    promise.resolve(null)
                else
                    promise.reject(
                        if (error is PlaybackApiError) error.code else "video_playback_failed",
                        "Video could not start",
                    )
            }
        }
    }

    override fun videoSnapshot(promise: Promise) {
        context.runOnUiQueueThread {
            promise.resolve(
                PlayerStore.video
                    ?.takeIf {
                        it.origin == selectedOrigin &&
                            (!PlayerStore.sensitive || ProtectedScope.unlocked)
                    }
                    ?.snapshot()
                    ?.toString() ?: JSONObject().put("active", false).toString()
            )
        }
    }

    override fun showVideo(playbackId: String, promise: Promise) {
        context.runOnUiQueueThread {
            val video = PlayerStore.video
            if (
                video == null ||
                    video.id != playbackId ||
                    video.origin != selectedOrigin ||
                    PlayerStore.sensitive && !ProtectedScope.unlocked
            ) {
                promise.reject("playback_session_changed", "Playback session changed")
                return@runOnUiQueueThread
            }
            context.startActivity(
                Intent(context, PlaybackActivity::class.java)
                    .addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK or
                            Intent.FLAG_ACTIVITY_CLEAR_TOP or
                            Intent.FLAG_ACTIVITY_SINGLE_TOP
                    )
            )
            promise.resolve(null)
        }
    }

    override fun stopPlayback(playbackId: String, promise: Promise) {
        context.runOnUiQueueThread {
            PlayerStore.stopPlayback(playbackId).whenComplete { _, error ->
                settleStop(promise, error)
            }
        }
    }

    override fun startMusicQueue(
        origin: String,
        profileId: String,
        sessionId: String,
        permissionsVersion: String,
        resume: Boolean,
        promise: Promise,
    ) {
        val generation = nextPlayback()
        val authorization = sessionAuthorization
        if (origin != selectedOrigin || origin != sessionOrigin || authorization == null) {
            promise.reject("music_session_changed", "Reconnect before playing music")
            return
        }
        val stopped = stopForReplacement(generation)
        network.execute {
            var sessions: MusicSessions? = null
            try {
                stopped.join()
                require(generation == playbackGeneration.get())
                val api = PlaybackApi(origin, authorization, profileId, sessionId, permissionsVersion)
                api.verify()
                val queue = MusicQueueState.parse(api.request("/api/v1/music-queues/current"))
                require(queue.items.isNotEmpty())
                sessions = MusicSessions(api, playerCapabilities(reactApplicationContext))
                synchronized(playbackGeneration) {
                    require(generation == playbackGeneration.get())
                    preparingMusic = sessions
                }
                val first = sessions.prepare(queue, queue.position)
                val prepared = sessions
                context.runOnUiQueueThread {
                    if (
                        generation != playbackGeneration.get() ||
                            origin != selectedOrigin ||
                            authorization != sessionAuthorization
                    ) {
                        network.execute { prepared.close() }
                        promise.reject("music_session_changed", "Playback session changed")
                        return@runOnUiQueueThread
                    }
                    try {
                        PlayerStore.loadMusic(context, api, prepared, queue, first, resume)
                        synchronized(playbackGeneration) {
                            if (preparingMusic === prepared) preparingMusic = null
                        }
                        val service = Intent(context, PlaybackService::class.java)
                        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(service)
                        else context.startService(service)
                        context.startActivity(
                            Intent(context, PlaybackActivity::class.java)
                                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        )
                        promise.resolve(null)
                    } catch (_: Exception) {
                        PlayerStore.stop()
                        promise.reject("music_playback_failed", "Music could not start")
                    }
                }
            } catch (_: Exception) {
                sessions?.close()
                promise.reject("music_playback_failed", "Music could not start")
            }
        }
    }

    override fun musicSnapshot(promise: Promise) {
        context.runOnUiQueueThread {
            promise.resolve(
                PlayerStore.music?.snapshot()?.toString()
                    ?: JSONObject().put("active", false).toString()
            )
        }
    }

    override fun musicPlaybackSnapshot(promise: Promise) {
        context.runOnUiQueueThread {
            promise.resolve(
                PlayerStore.music?.playerSnapshot()?.toString()
                    ?: JSONObject().put("active", false).toString()
            )
        }
    }

    override fun syncMusicQueue(promise: Promise) {
        context.runOnUiQueueThread {
            val music = PlayerStore.music
            if (music == null) {
                promise.resolve(null)
                return@runOnUiQueueThread
            }
            music.sync { code ->
                if (code == null) promise.resolve(null)
                else promise.reject(code, "Refresh the music queue")
            }
        }
    }

    override fun setMusicSleepTimer(playbackId: String, minutes: Double, promise: Promise) {
        context.runOnUiQueueThread {
            val music = PlayerStore.music
            if (music == null || music.id != playbackId || music.apiOrigin != selectedOrigin) {
                promise.reject("music_session_changed", "Playback session changed")
                return@runOnUiQueueThread
            }
            if (!minutes.isFinite() || minutes != minutes.toInt().toDouble() || minutes !in 0.0..180.0) {
                promise.reject("invalid_sleep_timer", "Choose a sleep timer between 1 and 180 minutes")
                return@runOnUiQueueThread
            }
            try {
                music.setSleepTimer(minutes.toInt())
                promise.resolve(null)
            } catch (_: IllegalStateException) {
                promise.reject("music_session_changed", "Playback session changed")
            }
        }
    }

    override fun controlMusic(playbackId: String, command: String, promise: Promise) {
        context.runOnUiQueueThread {
            val music = PlayerStore.music
            if (music == null || music.id != playbackId || music.apiOrigin != selectedOrigin) {
                promise.reject("music_session_changed", "Playback session changed")
                return@runOnUiQueueThread
            }
            if (music.control(command)) promise.resolve(null)
            else promise.reject("invalid_music_command", "Unknown music command")
        }
    }

    override fun stop(promise: Promise) {
        nextPlayback()
        context.runOnUiQueueThread {
            context.stopService(Intent(context, PlaybackService::class.java))
            PlayerStore.stop().whenComplete { _, error ->
                settleStop(promise, error)
            }
        }
    }

    private val remotePlayer by lazy { RemotePlayer(context) }

    override fun playerState(promise: Promise) {
        context.runOnUiQueueThread { promise.resolve(remotePlayer.state()?.toString() ?: "null") }
    }

    override fun controlPlayer(command: String, promise: Promise) {
        context.runOnUiQueueThread {
            try {
                remotePlayer.control(JSONObject(command))
                promise.resolve(null)
            } catch (error: Exception) {
                promise.reject("remote_command_failed", "The remote command could not be carried out.", error)
            }
        }
    }

    override fun delay(millis: Double, promise: Promise) {
        Handler(Looper.getMainLooper()).postDelayed({ promise.resolve(null) }, millis.toLong())
    }

    override fun playbackForeground(promise: Promise) {
        context.runOnUiQueueThread { promise.resolve(PlayerStore.foreground) }
    }

    override fun setProtectedScope(
        enabled: Boolean,
        remainingMillis: Double,
        lease: String,
        promise: Promise,
    ) {
        context.runOnUiQueueThread {
            try {
                val origin = sessionOrigin
                val authorization = sessionAuthorization
                require(!enabled || origin == selectedOrigin && authorization != null)
                require(remainingMillis.isFinite())
                ProtectedScope.set(enabled, remainingMillis.toLong(), lease) {
                    if (origin != null && authorization != null)
                        network.execute {
                            try {
                                val request =
                                    Request.Builder()
                                        .url("$origin/api/v1/protected-libraries/lock")
                                        .header("Authorization", authorization)
                                        .post("{}".toRequestBody("application/json".toMediaType()))
                                        .build()
                                http.newCall(request).execute().use { response ->
                                    require(response.isSuccessful)
                                }
                            } catch (_: Exception) {
                                android.util.Log.w(NAME, "Protected session lock failed")
                            }
                        }
                }
                promise.resolve(null)
            } catch (_: Exception) {
                promise.reject("privacy_failed", "Protected screen could not be secured")
            }
        }
    }

    override fun capabilities(promise: Promise) {
        try {
            promise.resolve(playerCapabilities(reactApplicationContext).toString())
        } catch (_: Exception) {
            promise.reject("capability_failed", "Decoder capabilities could not be read")
        }
    }

    override fun authorizationSecrets(promise: Promise) {
        promise.resolve(AuthorizationSecrets.create().toString())
    }

    override fun prepareCredential(serverId: String, origin: String, token: String, promise: Promise) {
        network.execute {
            try {
                require(origin == selectedOrigin && serverId == selectedServerId)
                val session = DeviceCredentialSessions.prepare(serverId, origin, token)
                promise.resolve(session.preparedCredential())
            } catch (_: Exception) {
                promise.reject("credential_failed", "Device sign-in could not be prepared. Try again.")
            }
        }
    }

    override fun saveCredential(serverId: String, origin: String, token: String, name: String, promise: Promise) {
        network.execute {
            try {
                require(origin == selectedOrigin && serverId == selectedServerId)
                DeviceCredentialSessions.prepare(serverId, origin, token).persist(credentials, name)
                promise.resolve(null)
            } catch (_: Exception) {
                promise.reject("credential_failed", "Credential could not be stored")
            }
        }
    }

    override fun disconnect(promise: Promise) {
        clearConnection()
        promise.resolve(null)
    }

    override fun listCredentials(serverId: String, origin: String, promise: Promise) {
        try {
            promise.resolve(credentials.accounts(serverId, origin))
        } catch (_: Exception) {
            promise.reject("credential_failed", "Saved accounts could not be read")
        }
    }

    override fun labelCredential(serverId: String, origin: String, sessionId: String, name: String, promise: Promise) {
        try {
            credentials.label(serverId, origin, sessionId, name)
            promise.resolve(null)
        } catch (_: Exception) {
            promise.reject("credential_failed", "Account name could not be saved")
        }
    }

    override fun readCredential(serverId: String, origin: String, sessionId: String?, promise: Promise) {
        try {
            require(serverAddress(origin).toString().removeSuffix("/") == origin)
            val saved = sessionId?.let { credentials.use(serverId, origin, it) }
            DeviceCredentialSessions.select(serverId, origin, saved, credentials)
            nextPlayback()
            context.runOnUiQueueThread { PlayerStore.stop() }
            selectedOrigin = origin
            selectedServerId = serverId
            sessionOrigin = null
            sessionAuthorization = null
            promise.resolve(saved)
        } catch (_: Exception) {
            promise.reject("credential_failed", "Credential could not be read")
        }
    }

    override fun forgetCredential(serverId: String, sessionId: String, promise: Promise) {
        try {
            credentials.forget(serverId, sessionId)
            (context.applicationContext as MainApplication).notifications?.forget(serverId, sessionId)
            if (DeviceCredentialSessions.selects(serverId, sessionId)) clearConnection()
            promise.resolve(null)
        } catch (_: Exception) {
            promise.reject("credential_failed", "Credential could not be removed")
        }
    }

    private fun clearConnection() {
        DeviceCredentialSessions.clear()
        nextPlayback()
        selectedOrigin = null
        selectedServerId = null
        sessionOrigin = null
        sessionAuthorization = null
        ArtworkCache.forgetAll()
        context.runOnUiQueueThread {
            ProtectedScope.close()
            PlayerStore.stop()
        }
    }

    override fun listServers(promise: Promise) {
        try {
            promise.resolve(servers.list())
        } catch (_: Exception) {
            promise.reject("server_store_failed", "Saved servers could not be read. Retry or reset the saved servers.")
        }
    }

    override fun rememberServer(serverId: String, origin: String, name: String, promise: Promise) {
        try {
            servers.remember(serverId, origin, name)
            promise.resolve(null)
        } catch (_: Exception) {
            promise.reject("server_store_failed", "Server could not be saved. Check its address or forget the saved server.")
        }
    }

    override fun renameServer(serverId: String, origin: String, name: String, promise: Promise) {
        try {
            servers.rename(serverId, origin, name)
            promise.resolve(null)
        } catch (_: Exception) {
            promise.reject("server_store_failed", "Server name could not be saved. Reload saved servers and try again.")
        }
    }

    override fun forgetServer(serverId: String, promise: Promise) {
        try {
            val saved = org.json.JSONArray(servers.list())
            val origins = (0 until saved.length()).map { saved.getJSONObject(it) }
                .filter { it.getString("server_id") == serverId }.map { it.getString("origin") }.toSet()
            credentials.forget(serverId)
            servers.forget(serverId)
            if (serverId == selectedServerId) clearConnection()
            else context.runOnUiQueueThread {
                val playingOrigin = PlayerStore.music?.apiOrigin
                if (playingOrigin != null && playingOrigin in origins) PlayerStore.stop()
            }
            promise.resolve(null)
        } catch (_: Exception) {
            promise.reject("server_store_failed", "Server could not be forgotten. Try again.")
        }
    }

    override fun resetServers(promise: Promise) {
        try {
            credentials.clear()
            servers.clear()
            clearConnection()
            promise.resolve(null)
        } catch (_: Exception) {
            promise.reject("server_store_failed", "Saved servers could not be reset. Try again.")
        }
    }

    private val networkReturn = NetworkReturn(context)

    override fun initialize() {
        super.initialize()
        networkReturn.start()
    }

    override fun invalidate() {
        networkReturn.close()
        serverDiscovery.close()
        nzbPicker.close()
        documents.close()
        uploadDocuments.close()
        serverCodes.close()
        nextPlayback()
        context.runOnUiQueueThread {
            ProtectedScope.close()
            if (PlayerStore.music == null) PlayerStore.stop()
            network.shutdown()
            artworkNetwork.shutdown()
        }
        super.invalidate()
    }
}
