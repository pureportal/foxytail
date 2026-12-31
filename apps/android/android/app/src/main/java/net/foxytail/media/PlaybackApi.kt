package net.foxytail.media

import java.io.File
import java.util.UUID
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okio.Buffer
import org.json.JSONObject

internal class PlaybackApi(
    val origin: String,
    private val authorization: String,
    private val profileId: String,
    private val sessionId: String,
    private val permissionsVersion: String,
    private val http: OkHttpClient =
        OkHttpClient.Builder()
            .followRedirects(false)
            .followSslRedirects(false)
            .callTimeout(20, TimeUnit.SECONDS)
            .addInterceptor(DeviceAuthorizationInterceptor())
            .build(),
) {
    private val credential = DeviceCredentialSessions.current(origin, authorization)
    private val covers = http.newBuilder().callTimeout(3, TimeUnit.SECONDS).build()

    init {
        require(serverAddress(origin).toString().removeSuffix("/") == origin)
        require(authorization.startsWith("Bearer ") && authorization.length <= 4096)
        require(
            UUID.fromString(profileId).toString() == profileId &&
                UUID.fromString(sessionId).toString() == sessionId &&
                UUID.fromString(permissionsVersion).toString() == permissionsVersion
        )
    }

    fun request(
        path: String,
        method: String = "GET",
        body: JSONObject? = null,
        scope: PlaybackRequestScope? = null,
    ): JSONObject {
        val text = response(path, method, body, scope)
        return if (text.isEmpty()) JSONObject() else JSONObject(text)
    }

    private fun response(
        path: String,
        method: String,
        body: JSONObject?,
        scope: PlaybackRequestScope?,
    ): String {
        scope?.check()
        require(method in listOf("GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"))
        val address = apiAddress("$origin$path", origin)
        val request =
            Request.Builder()
                .url(address)
                .header("Authorization", authorization)
                .tag(DeviceCredentialSession::class.java, credential)
                .header("Cache-Control", "no-store")
                .header("X-Foxytail-Profile", profileId)
                .header("X-Foxytail-Permissions", permissionsVersion)
        val content =
            if (method in listOf("GET", "HEAD")) null
            else (body?.toString() ?: "{}").toRequestBody("application/json".toMediaType())
        val call = http.newCall(request.method(method, content).build())
        scope?.register(call)
        try {
            val response =
                try {
                    call.execute()
                } catch (error: DeviceCredentialFailure) {
                    throw PlaybackApiError.response(
                        error.status,
                        "{}",
                        path.startsWith("/api/v1/video-queues"),
                    )
                }
            response.use { response ->
                val buffer = Buffer()
                response.body?.source()?.let { source ->
                    val limit = if (response.isSuccessful) 4L * 1024 * 1024 else 4096L
                    while (buffer.size <= limit) {
                        if (source.read(buffer, minOf(8192L, limit + 1 - buffer.size)) == -1L) break
                    }
                    if (buffer.size > limit) throw PlaybackApiError("playback_response_invalid")
                }
                val text = buffer.readUtf8()
                if (!response.isSuccessful)
                    throw PlaybackApiError.response(
                        response.code,
                        text,
                        path.startsWith("/api/v1/video-queues"),
                    )
                return text
            }
        } finally {
            scope?.release(call)
        }
    }

    fun cover(artwork: JSONObject): File =
        ArtworkCache.file(
            covers,
            origin,
            authorization,
            ArtworkRequest(
                artwork.getString("kind"),
                artwork.getString("id"),
                false,
                artwork.getString("fingerprint"),
                profileId,
                permissionsVersion,
                false,
            ),
        )

    fun verify(scope: PlaybackRequestScope? = null) {
        val identity = request("/api/v1/me", scope = scope)
        if (
            identity.getString("profileId") != profileId ||
                identity.getString("sessionId") != sessionId ||
                identity.getString("permissionsVersion") != permissionsVersion
        )
            throw PlaybackApiError("playback_session_changed")
    }
}
