package net.foxytail.media

import android.app.Application
import android.util.Base64
import java.io.File
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class ArtworkCacheTest {
    private val origin = "https://media.example"
    private val authorization = "Bearer token"
    private val fingerprint = "a".repeat(64)
    private val jpeg = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 1, 2, 3)
    private val requests = mutableListOf<String>()
    private var servedType = "image/jpeg"
    private var failing = false
    private lateinit var root: File

    private val http =
        OkHttpClient.Builder()
            .addInterceptor { chain ->
                val request = chain.request()
                requests += request.url.encodedPath + (request.url.encodedQuery?.let { "?$it" } ?: "")
                if (failing) {
                    return@addInterceptor Response.Builder()
                        .request(request)
                        .protocol(Protocol.HTTP_1_1)
                        .code(503)
                        .message("Unavailable")
                        .body("{}".toResponseBody("application/json".toMediaType()))
                        .build()
                }
                val body =
                    if (request.url.encodedPath.startsWith("/api/v1/discover/")) {
                        JSONObject()
                            .put("data_url", "data:image/png;base64,${Base64.encodeToString(jpeg, Base64.NO_WRAP)}")
                            .toString()
                            .toResponseBody("application/json".toMediaType())
                    } else {
                        jpeg.toResponseBody(servedType.toMediaType())
                    }
                Response.Builder()
                    .request(request)
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body(body)
                    .build()
            }
            .build()

    private fun artwork(profile: String = "profile-a", unlocked: Boolean = false, backdrop: Boolean = false) =
        ArtworkRequest("item", "0f5a2c1e-6f5e-4a53-9c61-1d1a1b2c3d4e", backdrop, fingerprint, profile, "7", unlocked)

    @Before
    fun install() {
        root = File(RuntimeEnvironment.getApplication().cacheDir, "artwork-test")
        ArtworkCache.install(root)
        ArtworkCache.forgetAll()
    }

    @After
    fun cleanUp() {
        ArtworkCache.forgetAll()
        ProtectedScope.close()
    }

    @Test
    fun cachedArtworkIsReusedWithoutAnotherRequest() {
        val first = ArtworkCache.file(http, origin, authorization, artwork())
        val second = ArtworkCache.file(http, origin, authorization, artwork())
        assertEquals(first, second)
        assertArrayEquals(jpeg, first.readBytes())
        assertEquals(listOf("/api/v1/artwork/item/0f5a2c1e-6f5e-4a53-9c61-1d1a1b2c3d4e?fingerprint=$fingerprint"), requests)
        ArtworkCache.file(http, origin, authorization, artwork(backdrop = true))
        assertEquals(
            "/api/v1/artwork/item/0f5a2c1e-6f5e-4a53-9c61-1d1a1b2c3d4e?variant=backdrop&fingerprint=$fingerprint",
            requests.last(),
        )
    }

    @Test
    fun outdatedImagesAreRefreshedAndKeptWhenTheServerIsUnreachable() {
        val cached = ArtworkCache.file(http, origin, authorization, artwork())
        val outdated = System.currentTimeMillis() - 31L * 24 * 60 * 60 * 1000
        cached.setLastModified(outdated)
        val refreshed = ArtworkCache.file(http, origin, authorization, artwork())
        assertEquals(2, requests.size)
        assertTrue(refreshed.lastModified() > outdated)
        refreshed.setLastModified(outdated)
        failing = true
        val stale = ArtworkCache.file(http, origin, authorization, artwork())
        assertEquals(3, requests.size)
        assertArrayEquals(jpeg, stale.readBytes())
        failing = false
        ArtworkCache.file(http, origin, authorization, artwork())
        assertEquals(4, requests.size)
    }

    @Test
    fun anotherProfileStartsWithoutThePreviousProfilesArtwork() {
        val first = ArtworkCache.file(http, origin, authorization, artwork("profile-a"))
        val second = ArtworkCache.file(http, origin, authorization, artwork("profile-b"))
        assertFalse(first.exists())
        assertTrue(second.isFile)
        assertEquals(2, requests.size)
    }

    @Test
    fun unlockedArtworkIsForgottenWhenProtectedLibrariesLock() {
        val shared = ArtworkCache.file(http, origin, authorization, artwork())
        val sensitive = ArtworkCache.file(http, origin, authorization, artwork(unlocked = true, backdrop = true))
        assertEquals("sensitive", sensitive.parentFile?.name)
        ProtectedScope.set(true, 10_000, "lease", null)
        ProtectedScope.close()
        assertFalse(sensitive.exists())
        assertTrue(shared.isFile)
    }

    @Test
    fun disconnectingForgetsEveryCachedImage() {
        val shared = ArtworkCache.file(http, origin, authorization, artwork())
        val discover = ArtworkCache.file(http, origin, authorization, DiscoverImageRequest("w342", "poster_1.png", "profile-a", "7", false))
        assertEquals("/api/v1/discover/images/w342/poster_1.png", requests.last())
        ArtworkCache.forgetAll()
        assertFalse(shared.exists())
        assertFalse(discover.exists())
    }

    @Test
    fun invalidArtworkIsRejected() {
        servedType = "image/svg+xml"
        assertThrows(IllegalArgumentException::class.java) { ArtworkCache.file(http, origin, authorization, artwork()) }
        assertTrue(root.walkTopDown().none { it.isFile })
        assertThrows(IllegalArgumentException::class.java) { artwork(profile = "../other") }
        assertThrows(IllegalArgumentException::class.java) {
            DiscoverImageRequest("w342", "../poster.jpg", "profile-a", "7", false)
        }
        assertThrows(IllegalArgumentException::class.java) {
            ArtworkRequest("library", "id", false, fingerprint, "profile-a", "7", false)
        }
    }
}
