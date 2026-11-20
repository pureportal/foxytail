package net.foxytail.media

import android.util.Base64
import java.io.File
import java.security.MessageDigest
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

private val IDENTIFIER = Regex("[A-Za-z0-9-]{1,128}")

internal sealed interface ImageRequest {
    val name: String
    val path: String
    val profile: String
    val permissions: String
    val unlocked: Boolean
    val responseLimit: Long

    fun decode(body: ByteArray, contentType: String): ByteArray
}

private fun decodeData(value: String, types: Set<String>): ByteArray {
    val separator = value.indexOf(";base64,")
    require(separator > 0 && value.substring(0, separator) in types.map { "data:$it" }) { "image_unavailable" }
    val bytes = Base64.decode(value.substring(separator + 8), Base64.DEFAULT)
    require(bytes.size > 2) { "image_unavailable" }
    return bytes
}

internal data class ArtworkRequest(
    val kind: String,
    val id: String,
    val backdrop: Boolean,
    val fingerprint: String,
    override val profile: String,
    override val permissions: String,
    override val unlocked: Boolean,
) : ImageRequest {
    init {
        require(kind in KINDS)
        require(IDENTIFIER.matches(id) && IDENTIFIER.matches(profile))
        require(FINGERPRINT.matches(fingerprint))
        require(permissions.length <= 128)
    }

    override val name get() = "$fingerprint${if (backdrop) "-backdrop" else ""}.jpg"
    override val path
        get() = "/api/v1/artwork/$kind/$id?${if (backdrop) "variant=backdrop&" else ""}fingerprint=$fingerprint"
    override val responseLimit get() = 2L * 1024 * 1024

    override fun decode(body: ByteArray, contentType: String): ByteArray {
        require(contentType.substringBefore(';').trim() == "image/jpeg") { "image_unavailable" }
        require(body.size > 2 && body[0] == 0xFF.toByte() && body[1] == 0xD8.toByte()) { "image_unavailable" }
        return body
    }

    private companion object {
        val KINDS = setOf("item", "movie", "series", "release", "artist")
        val FINGERPRINT = Regex("[a-f0-9]{64}")
    }
}

internal data class DiscoverImageRequest(
    val size: String,
    val file: String,
    override val profile: String,
    override val permissions: String,
    override val unlocked: Boolean,
) : ImageRequest {
    init {
        require(size in SIZES)
        require(FILE.matches(file))
        require(IDENTIFIER.matches(profile) && permissions.length <= 128)
    }

    override val name get() = "discover-$size-$file"
    override val path get() = "/api/v1/discover/images/$size/$file"
    override val responseLimit get() = 12L * 1024 * 1024

    override fun decode(body: ByteArray, contentType: String): ByteArray =
        decodeData(JSONObject(body.decodeToString()).getString("data_url"), setOf("image/jpeg", "image/png", "image/webp"))

    private companion object {
        val SIZES = setOf("w185", "w342", "w500", "w780", "w1280")
        val FILE = Regex("[A-Za-z0-9_-]{1,80}\\.(jpg|png|webp)")
    }
}

internal object ArtworkCache {
    private const val SENSITIVE = "sensitive"
    private const val BUDGET = 192L * 1024 * 1024
    private const val PARTIAL = ".partial"
    private const val REFRESH_MILLIS = 30L * 24 * 60 * 60 * 1000

    @Volatile private var root: File? = null
    private var shared: String? = null
    private var generation = 0L

    @Synchronized
    fun install(cacheDirectory: File) {
        val directory = File(cacheDirectory, "artwork")
        root = directory
        File(directory, SENSITIVE).deleteRecursively()
    }

    @Synchronized
    fun forgetSensitive() {
        generation++
        root?.let { File(it, SENSITIVE).deleteRecursively() }
    }

    @Synchronized
    fun forgetAll() {
        generation++
        shared = null
        root?.deleteRecursively()
    }

    fun file(http: OkHttpClient, origin: String, authorization: String, request: ImageRequest): File {
        val sensitive = request.unlocked || ProtectedScope.unlocked
        val (sharedDirectory, sensitiveDirectory, started) = scope(origin, request.profile)
        val candidates =
            listOfNotNull(
                File(sharedDirectory, request.name),
                if (sensitive) File(sensitiveDirectory, request.name) else null,
            )
        val cached = candidates.firstOrNull { it.isFile && it.length() > 0 }
        if (cached != null && System.currentTimeMillis() - cached.lastModified() < REFRESH_MILLIS) return cached
        val bytes =
            try {
                download(http, origin, authorization, request)
            } catch (error: Exception) {
                if (cached != null) return cached
                throw error
            }
        val directory = if (sensitive) sensitiveDirectory else sharedDirectory
        directory.mkdirs()
        val partial = File.createTempFile("image", PARTIAL, directory)
        try {
            partial.writeBytes(bytes)
            synchronized(this) {
                require(generation == started && (sensitive || shared == sharedDirectory.name)) { "image_scope_changed" }
                val target = File(directory, request.name)
                target.delete()
                require(partial.renameTo(target)) { "image_unavailable" }
                trim(directory)
                return target
            }
        } finally {
            partial.delete()
        }
    }

    @Synchronized
    private fun scope(origin: String, profile: String): Triple<File, File, Long> {
        val directory = requireNotNull(root) { "image_unavailable" }
        val partition = digest("$origin|$profile")
        if (shared != partition) {
            directory.listFiles()
                ?.filter { it.name != partition && it.name != SENSITIVE }
                ?.forEach { it.deleteRecursively() }
            shared = partition
        }
        return Triple(File(directory, partition), File(directory, SENSITIVE), generation)
    }

    private fun download(http: OkHttpClient, origin: String, authorization: String, request: ImageRequest): ByteArray {
        val call =
            Request.Builder()
                .url(apiAddress("${origin.removeSuffix("/")}${request.path}", origin))
                .header("Authorization", authorization)
                .header("X-Foxytail-Profile", request.profile)
                .header("X-Foxytail-Permissions", request.permissions)
                .tag(DeviceCredentialSession::class.java, DeviceCredentialSessions.current(origin, authorization))
                .build()
        return http.newCall(call).execute().use { response ->
            require(response.isSuccessful) { "image_unavailable" }
            val body = requireNotNull(response.body) { "image_unavailable" }
            val source = body.source()
            require(!source.request(request.responseLimit + 1)) { "image_unavailable" }
            request.decode(source.buffer.readByteArray(), body.contentType()?.toString().orEmpty())
        }
    }

    private fun trim(directory: File) {
        val files =
            directory.listFiles()?.filter { it.isFile && !it.name.endsWith(PARTIAL) }?.sortedBy { it.lastModified() }
                ?: return
        var total = files.sumOf { it.length() }
        for (file in files) {
            if (total <= BUDGET) break
            total -= file.length()
            file.delete()
        }
    }

    private fun digest(value: String): String =
        MessageDigest.getInstance("SHA-256").digest(value.toByteArray()).take(16).joinToString("") { "%02x".format(it) }
}
