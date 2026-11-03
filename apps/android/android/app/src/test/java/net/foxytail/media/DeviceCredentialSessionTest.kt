package net.foxytail.media

import java.io.IOException
import java.time.Instant
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class, manifest = Config.NONE)
class DeviceCredentialSessionTest {
    private val server = "00000000-0000-4000-8000-000000000001"
    private val origin = "https://media.example"
    private fun credential(access: String = "a", refresh: String = "c"): String {
        val now = Instant.now()
        return DeviceCredential.parse(JSONObject()
            .put("server_id", server).put("session_id", "00000000-0000-4000-8000-000000000002")
            .put("access_token", access.repeat(64)).put("refresh_token", refresh.repeat(64))
            .put("access_expires_at", now.plusSeconds(900).toString())
            .put("refresh_expires_at", now.plusSeconds(2592000).toString())
            .put("server_time", now.toString()).toString(), server).encode()
    }

    private class Vault(initial: String) {
        private var value: String? = initial
        val writes = mutableListOf<String>()
        @Synchronized fun read(): String? = value
        @Synchronized fun remove() { value = null }
        @Synchronized fun replace(expected: String, next: String): Boolean {
            if (value != expected) return false
            value = next
            writes.add(next)
            return true
        }
    }

    private fun client(serverId: String = server, reply: (String) -> String): OkHttpClient = OkHttpClient.Builder()
        .followRedirects(false).followSslRedirects(false)
        .addInterceptor { chain ->
            val request = chain.request()
            if (request.url.encodedPath == "/.well-known/media-platform")
                return@addInterceptor Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                    .body(JSONObject().put("server_id", serverId).put("api_version", "1").toString().toResponseBody("application/json".toMediaType())).build()
            assertEquals("$origin/api/v1/auth/device/refresh", request.url.toString())
            assertNull(request.header("Authorization"))
            val body = Buffer().also { requireNotNull(request.body).writeTo(it) }.readUtf8()
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body(reply(body).toResponseBody("application/json".toMediaType())).build()
        }.build()

    @Test fun concurrentForegroundAndBackgroundCallsShareOneDurableRotation() {
        val initial = credential()
        val vault = Vault(initial)
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        var calls = 0
        val session = DeviceCredentialSession(server, origin, initial, vault::read, vault::replace, client { body ->
            calls++
            assertEquals(JSONObject(vault.read()!!).getString("refresh_request_id"), JSONObject(body).getString("request_id"))
            entered.countDown()
            assertTrue(release.await(5, TimeUnit.SECONDS))
            credential("b", "d")
        })
        val executor = Executors.newFixedThreadPool(2)
        try {
            val first = executor.submit<String> { session.authorization("a".repeat(64)) }
            assertTrue(entered.await(5, TimeUnit.SECONDS))
            val second = executor.submit<String> { session.authorization("a".repeat(64)) }
            release.countDown()
            assertEquals("Bearer ${"b".repeat(64)}", first.get(5, TimeUnit.SECONDS))
            assertEquals(first.get(), second.get(5, TimeUnit.SECONDS))
            assertEquals(1, calls)
            assertEquals(2, vault.writes.size)
            assertNull(DeviceCredential.parse(vault.read()!!, server).refreshRequestId)
        } finally { release.countDown(); executor.shutdownNow() }
    }

    @Test fun aLostReplyKeepsItsRecoveryKeyAcrossNativeSessionRecreation() {
        val initial = credential()
        val vault = Vault(initial)
        val requests = mutableListOf<String>()
        val http = client { body ->
            requests.add(body)
            if (requests.size == 1) throw IOException("Lost reply")
            credential("b", "d")
        }
        val first = DeviceCredentialSession(server, origin, initial, vault::read, vault::replace, http)
        assertThrows(IOException::class.java) { first.authorization("a".repeat(64)) }
        assertTrue(DeviceCredential.parse(vault.read()!!, server).refreshRequestId != null)
        val restored = DeviceCredentialSession(server, origin, vault.read()!!, vault::read, vault::replace, http)
        assertEquals("Bearer ${"b".repeat(64)}", restored.authorization())
        assertEquals(JSONObject(requests[0]).toString(), JSONObject(requests[1]).toString())
    }

    @Test fun deletingTheVaultDuringRotationCannotRecreateTheCredential() {
        val initial = credential()
        val vault = Vault(initial)
        val session = DeviceCredentialSession(server, origin, initial, vault::read, vault::replace, client {
            vault.remove()
            credential("b", "d")
        })
        val failure = assertThrows(DeviceCredentialFailure::class.java) { session.authorization("a".repeat(64)) }
        assertEquals(401, failure.status)
        assertNull(vault.read())
        assertEquals(1, vault.writes.size)
    }

    @Test fun aClosedNativeSessionCannotPersistALateRefreshReply() {
        val initial = credential()
        val vault = Vault(initial)
        lateinit var session: DeviceCredentialSession
        session = DeviceCredentialSession(server, origin, initial, vault::read, vault::replace, client {
            session.close()
            credential("b", "d")
        })
        assertThrows(DeviceCredentialFailure::class.java) { session.authorization("a".repeat(64)) }
        assertEquals(1, vault.writes.size)
        assertEquals("a".repeat(64), DeviceCredential.parse(vault.read()!!, server).accessToken)
    }

    @Test fun parsingRejectsDuplicateFieldsAndUnknownAndInvalidCredentialData() {
        val initial = credential()
        for (invalid in listOf(
            initial.replaceFirst("{", "{\"server_id\":\"$server\","),
            JSONObject(initial).put("refresh_request_id", JSONObject()).toString(),
            JSONObject(initial).put("server_time", "2026-02-30T10:00:00Z").toString(),
            JSONObject(initial).put("extra", "value").toString(),
            "a".repeat(64),
        )) assertThrows(IllegalArgumentException::class.java) { DeviceCredential.parse(invalid, server) }
        assertFalse(initial.contains("refresh_request_id"))
    }

    @Test fun anInstallationChangeCannotReceiveTheRefreshCredential() {
        val initial = credential()
        val vault = Vault(initial)
        var sent = false
        val session = DeviceCredentialSession(server, origin, initial, vault::read, vault::replace,
            client("00000000-0000-4000-8000-000000000003") { sent = true; credential("b", "d") })
        val failure = assertThrows(DeviceCredentialFailure::class.java) { session.authorization("a".repeat(64)) }
        assertEquals("server_mismatch", failure.code)
        assertFalse(sent)
    }
}
