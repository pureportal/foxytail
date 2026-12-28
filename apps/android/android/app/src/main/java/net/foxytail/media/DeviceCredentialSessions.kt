package net.foxytail.media

import android.os.SystemClock
import java.io.IOException
import java.security.GeneralSecurityException
import java.time.Instant
import java.util.UUID
import java.util.concurrent.TimeUnit
import okhttp3.FormBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okio.Buffer
import org.json.JSONObject
import org.json.JSONException

internal class DeviceCredentialFailure(val status: Int, val code: String) : IOException(code)

internal object DeviceCredentialSessions {
    @Volatile private var selected: DeviceCredentialSession? = null

    @Synchronized fun select(serverId: String, origin: String, value: String?, store: CredentialStore) {
        selected?.close()
        selected = value?.let { stored(serverId, origin, it, store) }
    }

    @Synchronized fun open(
        serverId: String,
        origin: String,
        sessionId: String,
        store: CredentialStore,
    ): DeviceCredentialSession? {
        selected?.takeIf { it.belongsTo(serverId, sessionId) }?.let { return it }
        return store.read(serverId, origin, sessionId)?.let { stored(serverId, origin, it, store) }
    }

    private fun stored(
        serverId: String,
        origin: String,
        value: String,
        store: CredentialStore,
    ): DeviceCredentialSession {
        val sessionId = DeviceCredential.parse(value, serverId).sessionId
        return DeviceCredentialSession(
            serverId,
            origin,
            value,
            { store.read(serverId, origin, sessionId) },
            { expected, replacement -> store.replace(serverId, origin, expected, replacement) },
        )
    }

    fun selects(serverId: String, sessionId: String): Boolean =
        selected?.belongsTo(serverId, sessionId) == true

    @Synchronized fun clear() {
        selected?.close()
        selected = null
    }

    fun current(origin: String, authorization: String): DeviceCredentialSession? =
        selected?.takeIf { it.matches(origin, authorization) }

    @Synchronized fun prepare(serverId: String, origin: String, value: String): DeviceCredentialSession {
        val initial = DeviceCredential.parse(value, serverId).encode()
        selected?.takeIf { it.owns(serverId, origin, initial) }?.let { return it }
        selected?.close()
        var pending: String? = initial
        return DeviceCredentialSession(serverId, origin, initial, { pending }, { expected, replacement ->
            if (pending != expected) false else { pending = replacement; true }
        }).also { selected = it }
    }
}

internal class DeviceCredentialSession(
    private val serverId: String,
    private val origin: String,
    initial: String,
    private var read: () -> String?,
    private var replace: (String, String) -> Boolean,
    private val http: OkHttpClient = OkHttpClient.Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        .callTimeout(20, TimeUnit.SECONDS)
        .build(),
) {
    private var serialized = initial
    private val initialCredential = initial
    @Volatile private var credential = DeviceCredential.parse(initial, serverId)
    @Volatile private var bridgeAuthorization = "Bearer ${credential.accessToken}"
    @Volatile private var active = true
    private var deadline = 0L

    init {
        require(serverAddress(origin).toString().removeSuffix("/") == origin)
        require(!http.followRedirects && !http.followSslRedirects)
        accept(initial, false)
    }

    fun matches(origin: String, authorization: String): Boolean =
        active && origin == this.origin &&
            (authorization == bridgeAuthorization || authorization == "Bearer ${credential.accessToken}")

    fun owns(serverId: String, origin: String, initial: String): Boolean =
        active && this.serverId == serverId && this.origin == origin && initial == initialCredential

    fun belongsTo(serverId: String, sessionId: String): Boolean =
        active && this.serverId == serverId && credential.sessionId == sessionId

    @Synchronized fun preparedCredential(): String {
        requireActive()
        bridgeAuthorization = "Bearer ${credential.accessToken}"
        return serialized
    }

    @Synchronized fun persist(store: CredentialStore, name: String) {
        requireActive()
        val sessionId = credential.sessionId
        store.save(serverId, origin, serialized, name)
        requireActive()
        val saved = store.read(serverId, origin, sessionId) ?: throw DeviceCredentialFailure(401, "sign_in_required")
        accept(saved, false)
        read = { store.read(serverId, origin, sessionId) }
        replace = { expected, value -> store.replace(serverId, origin, expected, value) }
    }

    fun close() { active = false }

    private fun requireActive() {
        if (!active) throw DeviceCredentialFailure(409, "session_changed")
    }

    private fun stored(): String? = try { read() }
        catch (_: IllegalArgumentException) { throw DeviceCredentialFailure(401, "sign_in_required") }
        catch (_: GeneralSecurityException) { throw DeviceCredentialFailure(401, "sign_in_required") }

    private fun accept(value: String, received: Boolean) {
        val next = DeviceCredential.parse(value, serverId)
        if (next.sessionId != credential.sessionId)
            throw DeviceCredentialFailure(409, "session_changed")
        serialized = value
        credential = next
        val duration = minOf(
            86_400_000L,
            next.accessExpiresAt.toEpochMilli() - next.serverTime.toEpochMilli(),
            if (received) Long.MAX_VALUE else next.accessExpiresAt.toEpochMilli() - Instant.now().toEpochMilli(),
        )
        val margin = minOf(30000L, maxOf(0, (next.refreshExpiresAt.toEpochMilli() - next.accessExpiresAt.toEpochMilli()) / 2))
        deadline = SystemClock.elapsedRealtime() + maxOf(0, duration - margin)
    }

    @Synchronized fun authorization(failedToken: String? = null): String {
        requireActive()
        if (credential.refreshRequestId == null &&
            (failedToken == null || failedToken != credential.accessToken) &&
            SystemClock.elapsedRealtime() < deadline
        ) return "Bearer ${credential.accessToken}"
        val failed = failedToken ?: credential.accessToken
        repeat(3) {
            val latest = stored() ?: throw DeviceCredentialFailure(401, "sign_in_required")
            requireActive()
            if (latest != serialized) accept(latest, false)
            if (credential.refreshRequestId == null && failed != credential.accessToken &&
                SystemClock.elapsedRealtime() < deadline
            ) return "Bearer ${credential.accessToken}"
            val previous = serialized
            val pending = DeviceCredential.parse(
                JSONObject(credential.encode())
                    .put("refresh_request_id", credential.refreshRequestId ?: UUID.randomUUID().toString())
                    .toString(),
                serverId,
            ).encode()
            if (previous != pending && !replace(previous, pending)) return@repeat
            requireActive()
            accept(pending, false)
            val next = try { exchange() } catch (error: DeviceCredentialFailure) {
                if (error.code != "invalid_grant") throw error
                val newer = stored()
                if (newer == null || newer == serialized) throw DeviceCredentialFailure(401, "sign_in_required")
                accept(newer, false)
                return@repeat
            }
            requireActive()
            val replacement = next.encode()
            if (!replace(pending, replacement)) return@repeat
            requireActive()
            accept(replacement, true)
            return "Bearer ${next.accessToken}"
        }
        throw DeviceCredentialFailure(409, "session_changed")
    }

    private fun exchange(): DeviceCredential {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20)
        val discovery = try { JSONObject(response(Request.Builder()
            .url(apiAddress("$origin/.well-known/media-platform", origin))
            .header("Cache-Control", "no-store").get().build(), deadline)) }
            catch (error: DeviceCredentialFailure) { throw error }
            catch (_: JSONException) { throw DeviceCredentialFailure(502, "invalid_refresh_response") }
        if (discovery.opt("server_id") != serverId || discovery.opt("api_version") != "1")
            throw DeviceCredentialFailure(409, "server_mismatch")
        val body = FormBody.Builder()
            .add("grant_type", "refresh_token")
            .add("client_id", credential.clientId)
            .add("refresh_token", credential.refreshToken)
            .add("request_id", requireNotNull(credential.refreshRequestId))
            .build()
        val request = Request.Builder()
            .url(apiAddress("$origin/oauth/token", origin))
            .header("Cache-Control", "no-store")
            .post(body)
            .build()
        val next = try { DeviceCredential.fromTokens(response(request, deadline), credential.clientId, serverId) }
            catch (error: DeviceCredentialFailure) { throw error }
            catch (_: IllegalArgumentException) { throw DeviceCredentialFailure(502, "invalid_refresh_response") }
        if (next.sessionId != credential.sessionId || next.refreshRequestId != null ||
            next.accessToken == credential.accessToken || next.refreshToken == credential.refreshToken
        ) throw DeviceCredentialFailure(502, "invalid_refresh_response")
        return next
    }

    private fun response(request: Request, deadline: Long): String {
        requireActive()
        val call = http.newCall(request)
        call.timeout().deadlineNanoTime(deadline)
        call.execute().use { response ->
            requireActive()
            val buffer = Buffer()
            response.body?.source()?.let { source ->
                while (buffer.size <= 8192L) {
                    if (source.read(buffer, minOf(8192L, 8193L - buffer.size)) == -1L) break
                }
            }
            if (buffer.size > 8192) throw DeviceCredentialFailure(502, "invalid_refresh_response")
            val text = buffer.readUtf8()
            if (!response.isSuccessful) {
                val error = try { JSONObject(text).optString("error") } catch (_: Exception) { "request_failed" }
                val code = when (error) {
                    "invalid_grant", "server_mismatch", "try_again_later" -> error
                    "invalid_client", "unauthorized_client", "sign_in_required" -> "sign_in_required"
                    else -> "request_failed"
                }
                throw DeviceCredentialFailure(if (code == "sign_in_required") 401 else response.code, code)
            }
            return text
        }
    }
}
