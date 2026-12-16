package net.foxytail.media

import android.content.Context
import android.util.Base64
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.security.KeyStore
import java.security.SecureRandom
import java.time.Instant
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.SecretKey

@RunWith(AndroidJUnit4::class)
class CredentialStoreTest {
    private val context: Context get() = InstrumentationRegistry.getInstrumentation().targetContext
    private val preferences get() = context.getSharedPreferences("foxytail-accounts", Context.MODE_PRIVATE)

    @Test
    fun keystoreCiphertextIsBoundToServerIdentityAndOrigin() {
        val store = CredentialStore(context)
        val first = UUID.randomUUID().toString()
        val second = UUID.randomUUID().toString()
        val origin = "https://media.example"
        val token = credential(first)
        try {
            store.save(first, origin, token, "Ada")
            store.save(second, origin, credential(second), "Grace")
            assertEquals(token, store.read(first, origin, session(token)))
            val ciphertext = requireNotNull(preferences.getString(first, null))
            assertFalse(ciphertext.contains(token))
            assertFalse(ciphertext.contains(JSONObject(token).getString("access_token")))
            assertFalse(ciphertext.contains(JSONObject(token).getString("refresh_token")))
            assertNull(store.read(first, "https://other.example", session(token)))
            check(preferences.edit().putString(second, ciphertext).commit())
            assertEquals("[]", store.accounts(second, origin))
            assertNull(preferences.getString(second, null))
            assertEquals(token, store.read(first, origin, session(token)))
            store.forget(first)
            assertNull(store.read(first, origin, session(token)))
        } finally {
            store.forget(first)
            store.forget(second)
        }
    }

    @Test
    fun distinctServerAddressesKeepSeparateEncryptedCredentials() {
        val store = CredentialStore(context)
        val id = UUID.randomUUID().toString()
        val first = credential(id)
        val second = credential(id)
        try {
            store.save(id, "https://home.example", first, "Ada")
            store.save(id, "https://lan.example:8443", second, "Ada")
            assertEquals(first, store.read(id, "https://home.example", session(first)))
            assertEquals(second, store.read(id, "https://lan.example:8443", session(second)))
            assertNull(store.read(id, "https://home.example", session(second)))
            assertEquals("[]", store.accounts(id, "https://unknown.example"))
            val ciphertext = requireNotNull(preferences.getString(id, null))
            assertFalse(ciphertext.contains(first))
            assertFalse(ciphertext.contains(second))
            store.forget(id)
            assertNull(store.read(id, "https://home.example", session(first)))
            assertNull(store.read(id, "https://lan.example:8443", session(second)))
        } finally {
            store.forget(id)
        }
    }

    @Test
    fun accountsAreOrderedByUseRenamedAndForgottenIndividually() {
        val store = CredentialStore(context)
        val id = UUID.randomUUID().toString()
        val origin = "https://media.example"
        val ada = credential(id)
        val grace = credential(id)
        try {
            store.save(id, origin, ada, "Ada")
            store.save(id, origin, grace, "Grace")
            assertEquals(listOf(session(grace) to "Grace", session(ada) to "Ada"), accounts(store, id, origin))
            assertEquals(ada, store.use(id, origin, session(ada)))
            assertEquals(listOf(session(ada) to "Ada", session(grace) to "Grace"), accounts(store, id, origin))
            assertNull(store.use(id, origin, UUID.randomUUID().toString()))
            store.label(id, origin, session(grace), "Grace Hopper")
            assertEquals(listOf(session(ada) to "Ada", session(grace) to "Grace Hopper"), accounts(store, id, origin))
            for (name in listOf("", " ", "a".repeat(65), "Line\nbreak"))
                assertThrows(name, IllegalArgumentException::class.java) { store.label(id, origin, session(grace), name) }
            val refreshed = JSONObject(ada).put("access_token", randomToken()).toString()
            store.save(id, origin, refreshed, "Ada")
            assertEquals(listOf(session(ada) to "Ada", session(grace) to "Grace Hopper"), accounts(store, id, origin))
            assertEquals(refreshed, store.read(id, origin, session(ada)))
            store.forget(id, session(ada))
            assertEquals(listOf(session(grace) to "Grace Hopper"), accounts(store, id, origin))
            assertNull(store.read(id, origin, session(ada)))
            repeat(15) { store.save(id, origin, credential(id), "Member $it") }
            assertEquals(16, accounts(store, id, origin).size)
            val ciphertext = preferences.getString(id, null)
            assertThrows(IllegalArgumentException::class.java) { store.save(id, origin, credential(id), "Overflow") }
            assertEquals(ciphertext, preferences.getString(id, null))
        } finally {
            store.forget(id)
        }
    }

    @Test
    fun credentialRoundTripsAllFieldsAndOptionalRefreshRequest() {
        val id = UUID.randomUUID().toString()
        val token = credential(id)
        val fields = JSONObject(token)
        val parsed = DeviceCredential.parse(token, id)
        assertEquals(id, parsed.serverId)
        assertEquals(fields.getString("session_id"), parsed.sessionId)
        assertEquals(fields.getString("access_token"), parsed.accessToken)
        assertEquals(fields.getString("refresh_token"), parsed.refreshToken)
        assertEquals(Instant.parse("2026-10-20T12:15:00Z"), parsed.accessExpiresAt)
        assertEquals(Instant.parse("2026-11-20T12:00:00Z"), parsed.refreshExpiresAt)
        assertEquals(Instant.parse("2026-10-20T12:00:00Z"), parsed.serverTime)
        assertNull(parsed.refreshRequestId)
        assertEquals(token, parsed.encode())
        assertEquals(token, DeviceCredential.parse(token.padEnd(4096), id).encode())
        val requestId = UUID.randomUUID().toString()
        val pending = fields.put("refresh_request_id", requestId).toString()
        val pendingCredential = DeviceCredential.parse(pending, id)
        assertEquals(requestId, pendingCredential.refreshRequestId)
        assertEquals(pending, pendingCredential.encode())
    }

    @Test
    fun saveNormalizesJsonAndTimestampOffsetsForExactReplacement() {
        val store = CredentialStore(context)
        val id = UUID.randomUUID().toString()
        val origin = "https://media.example"
        val fields = JSONObject(credential(id))
            .put("access_expires_at", "2026-10-20T14:15:00+02:00")
            .put("refresh_expires_at", "2026-10-20T12:15:00.000Z")
        val canonical = JSONObject(fields.toString())
            .put("access_expires_at", "2026-10-20T12:15:00Z")
            .put("refresh_expires_at", "2026-10-20T12:15:00Z")
            .toString()
        val reordered = JSONObject()
        for (name in fields.keys().asSequence().toList().reversed()) {
            reordered.put(name, fields.get(name))
        }
        val formatted = reordered.toString(2)
        val sessionId = fields.getString("session_id")
        try {
            store.save(id, origin, formatted, "Ada")
            assertEquals(canonical, store.read(id, origin, sessionId))
            assertFalse(store.replace(id, origin, formatted, rotated(canonical)))
            assertEquals(canonical, store.read(id, origin, sessionId))
            val replacement = rotated(canonical)
            assertTrue(store.replace(id, origin, canonical, replacement))
            assertEquals(replacement, store.read(id, origin, sessionId))
        } finally {
            store.forget(id)
        }
    }

    @Test
    fun staleReplacementCannotOverwriteRotatedCredentialOrOtherOrigins() {
        val first = CredentialStore(context)
        val second = CredentialStore(context)
        val id = UUID.randomUUID().toString()
        val origin = "https://media.example"
        val original = credential(id)
        val rotated = rotated(original)
        val pending = JSONObject(original).put("refresh_request_id", UUID.randomUUID().toString()).toString()
        val other = credential(id)
        try {
            first.save(id, origin, original, "Ada")
            first.save(id, "https://other.example", other, "Ada")
            assertTrue(second.replace(id, origin, original, pending))
            assertEquals(pending, first.read(id, origin, session(original)))
            assertTrue(first.replace(id, origin, pending, rotated))
            val ciphertext = preferences.getString(id, null)
            assertFalse(second.replace(id, origin, original, pending))
            assertFalse(second.replace(id, origin, pending, rotated(original)))
            assertEquals(ciphertext, preferences.getString(id, null))
            assertEquals(rotated, second.read(id, origin, session(original)))
            assertEquals(other, second.read(id, "https://other.example", session(other)))
        } finally {
            first.forget(id)
        }
    }

    @Test
    fun replacementNeverCreatesMissingOriginsOrDeletedRecords() {
        val first = CredentialStore(context)
        val second = CredentialStore(context)
        val id = UUID.randomUUID().toString()
        val origin = "https://media.example"
        val original = credential(id)
        val replacement = rotated(original)
        try {
            assertFalse(first.replace(id, origin, original, replacement))
            assertNull(preferences.getString(id, null))
            first.save(id, "https://other.example", original, "Ada")
            val ciphertext = preferences.getString(id, null)
            assertFalse(second.replace(id, origin, original, replacement))
            assertEquals(ciphertext, preferences.getString(id, null))
            assertEquals(original, first.read(id, "https://other.example", session(original)))
            first.save(id, origin, original, "Ada")
            second.forget(id, session(original))
            assertFalse(first.replace(id, origin, original, replacement))
            assertNull(second.read(id, origin, session(original)))
            assertEquals("[]", second.accounts(id, "https://other.example"))
        } finally {
            first.forget(id)
        }
    }

    @Test
    fun concurrentReplacementsAcrossInstancesHaveOnlyOneWinner() {
        val store = CredentialStore(context)
        val id = UUID.randomUUID().toString()
        val origin = "https://media.example"
        val original = credential(id)
        val replacements = listOf(rotated(original), rotated(original))
        val ready = CountDownLatch(2)
        val start = CountDownLatch(1)
        val executor = Executors.newFixedThreadPool(2)
        try {
            store.save(id, origin, original, "Ada")
            val attempts = replacements.map { replacement ->
                executor.submit<Boolean> {
                    ready.countDown()
                    check(start.await(5, TimeUnit.SECONDS))
                    CredentialStore(context).replace(id, origin, original, replacement)
                }
            }
            assertTrue(ready.await(5, TimeUnit.SECONDS))
            start.countDown()
            val results = attempts.map { it.get(10, TimeUnit.SECONDS) }
            assertEquals(1, results.count { it })
            assertEquals(replacements[results.indexOf(true)], store.read(id, origin, session(original)))
        } finally {
            start.countDown()
            executor.shutdownNow()
            store.forget(id)
        }
    }

    @Test
    fun invalidSchemasCannotBeParsedSavedOrUsedForReplacement() {
        val store = CredentialStore(context)
        val id = UUID.randomUUID().toString()
        val origin = "https://media.example"
        val original = credential(id)
        val fields = JSONObject(original)
        val invalid = mutableListOf(
            "bare token" to fields.getString("access_token"),
            "quoted token" to JSONObject.quote(fields.getString("access_token")),
            "empty object" to "{}",
            "array" to "[]",
            "null document" to "null",
            "unknown field" to JSONObject(original).put("unexpected", "value").toString(),
            "wrong server" to JSONObject(original).put("server_id", UUID.randomUUID().toString()).toString(),
            "duplicate field" to original.dropLast(1) + ",\"session_id\":\"" + fields.getString("session_id") + "\"}",
            "escaped duplicate field" to original.dropLast(1) + ",\"\\u0073erver_id\":\"" + id + "\"}",
            "trailing document" to "$original {}",
            "trailing text" to "$original trailing",
            "comment" to "/* credential */$original",
            "single quotes" to original.replace('"', '\''),
            "unquoted field" to original.replace("\"server_id\":", "server_id:"),
            "trailing comma" to original.dropLast(1) + ",}",
            "oversized" to original.padEnd(4097),
            "unsupported escape" to original.replace(fields.getString("access_token"), "\\a" + "a".repeat(63)),
            "invalid unicode escape" to original.replace(fields.getString("access_token"), "\\u+061" + "a".repeat(63)),
            "unescaped control" to original.replace(fields.getString("session_id"), fields.getString("session_id") + "\n"),
        )
        val invalidTypes = listOf(JSONObject.NULL, 42, true, JSONObject(), JSONArray())
        for (name in fields.keys().asSequence().toList()) {
            invalid += "$name missing" to JSONObject(original).apply { remove(name) }.toString()
            for (value in invalidTypes) {
                invalid += "$name has type ${value.javaClass.simpleName}" to JSONObject(original).put(name, value).toString()
            }
        }
        for (value in invalidTypes + listOf("not-a-uuid", "1-1-1-1-1", "AAAAAAAA-AAAA-4AAA-AAAA-AAAAAAAAAAAA")) {
            invalid += "invalid refresh request $value" to JSONObject(original).put("refresh_request_id", value).toString()
        }
        for (name in listOf("server_id", "session_id")) {
            for (value in listOf("1-1-1-1-1", "not-a-uuid", "AAAAAAAA-AAAA-4AAA-AAAA-AAAAAAAAAAAA")) {
                invalid += "invalid $name $value" to JSONObject(original).put(name, value).toString()
            }
        }
        for (name in listOf("access_token", "refresh_token")) {
            for (value in listOf("a".repeat(63), "a".repeat(65), "A".repeat(64), "g".repeat(64), " " + "a".repeat(64))) {
                invalid += "invalid $name $value" to JSONObject(original).put(name, value).toString()
            }
        }
        for (name in listOf("access_expires_at", "refresh_expires_at", "server_time")) {
            for (value in listOf(
                "not-a-timestamp",
                "2026-10-20",
                "2026-10-20T12:00:00",
                "2026-10-20 12:00:00Z",
                "2026-02-30T12:00:00Z",
                "2026-10-20T24:00:00Z",
                "2026-10-20T12:60:00Z",
                "+10000-10-20T12:00:00Z",
                "0000-01-01T00:00:00+01:00",
                "9999-12-31T23:59:59-01:00",
            )) {
                invalid += "invalid $name $value" to JSONObject(original).put(name, value).toString()
            }
        }
        invalid += "access equals server time" to JSONObject(original).put("access_expires_at", "2026-10-20T12:00:00Z").toString()
        invalid += "access before server time" to JSONObject(original).put("access_expires_at", "2026-10-20T11:59:59Z").toString()
        invalid += "refresh before access" to JSONObject(original).put("refresh_expires_at", "2026-10-20T12:14:59Z").toString()
        try {
            store.save(id, origin, original, "Ada")
            val ciphertext = preferences.getString(id, null)
            for ((label, value) in invalid) {
                assertThrows(label, IllegalArgumentException::class.java) { DeviceCredential.parse(value, id) }
                assertThrows(label, IllegalArgumentException::class.java) { store.save(id, origin, value, "Ada") }
                assertThrows(label, IllegalArgumentException::class.java) { store.replace(id, origin, original, value) }
                assertEquals(label, ciphertext, preferences.getString(id, null))
            }
            for (name in listOf("", " ", "a".repeat(65), "Tab\tname"))
                assertThrows(name, IllegalArgumentException::class.java) { store.save(id, origin, credential(id), name) }
            assertEquals(ciphertext, preferences.getString(id, null))
            assertThrows(IllegalArgumentException::class.java) { DeviceCredential.parse(original, "1-1-1-1-1") }
            assertEquals(original, store.read(id, origin, session(original)))
        } finally {
            store.forget(id)
        }
    }

    @Test
    fun readRejectsEncryptedRecordsOutsideCanonicalAccountSchema() {
        val store = CredentialStore(context)
        val id = UUID.randomUUID().toString()
        val origin = "https://media.example"
        val original = credential(id)
        try {
            store.save(id, origin, original, "Ada")
            val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            val key = keyStore.getKey("foxytail", null) as SecretKey
            fun account(credential: Any, name: Any = "Ada") = JSONObject().put("credential", credential).put("name", name)
            val invalidRecords = listOf<Any>(
                original,
                account(original),
                JSONArray().put(account(JSONObject(original).getString("access_token"))),
                JSONArray().put(account(JSONObject(original).put("server_id", UUID.randomUUID().toString()).toString())),
                JSONArray().put(account(JSONObject(original).put("refresh_token", true).toString())),
                JSONArray().put(account(JSONObject(original).toString(2))),
                JSONArray().put(account(original, "")),
                JSONArray().put(account(original, 42)),
                JSONArray().put(JSONObject().put("credential", original)),
                JSONArray().apply { repeat(17) { put(account(credential(id))) } },
                42,
            )
            for (record in invalidRecords) {
                val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key) }
                cipher.updateAAD("Foxytail accounts|$id".toByteArray(Charsets.UTF_8))
                val clear = JSONObject().put(origin, record).toString().toByteArray(Charsets.UTF_8)
                val ciphertext = Base64.encodeToString(cipher.iv + cipher.doFinal(clear), Base64.NO_WRAP)
                check(preferences.edit().putString(id, ciphertext).commit())
                assertThrows(record.toString().take(64), Exception::class.java) { store.read(id, origin, session(original)) }
                assertEquals(record.toString().take(64), "[]", store.accounts(id, origin))
                assertNull(preferences.getString(id, null))
            }
        } finally {
            store.forget(id)
        }
    }

    private fun accounts(store: CredentialStore, serverId: String, origin: String): List<Pair<String, String>> {
        val accounts = JSONArray(store.accounts(serverId, origin))
        return (0 until accounts.length()).map {
            accounts.getJSONObject(it).let { account -> account.getString("session_id") to account.getString("name") }
        }
    }

    private fun session(credential: String): String = JSONObject(credential).getString("session_id")

    private fun rotated(credential: String): String = JSONObject(credential)
        .put("access_token", randomToken())
        .put("refresh_token", randomToken())
        .toString()

    private fun credential(serverId: String): String = JSONObject()
        .put("client_id", "foxytail-android")
        .put("server_id", serverId)
        .put("session_id", UUID.randomUUID().toString())
        .put("access_token", randomToken())
        .put("refresh_token", randomToken())
        .put("access_expires_at", "2026-10-20T12:15:00Z")
        .put("refresh_expires_at", "2026-11-20T12:00:00Z")
        .put("server_time", "2026-10-20T12:00:00Z")
        .toString()

    private fun randomToken(): String = ByteArray(32)
        .also { SecureRandom().nextBytes(it) }
        .joinToString("") { "%02x".format(it) }
}
