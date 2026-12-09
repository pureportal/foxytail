package net.foxytail.media

import android.util.JsonReader
import android.util.JsonToken
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.io.StringReader
import java.time.DateTimeException
import java.time.Instant
import java.time.format.DateTimeFormatter
import java.util.UUID

internal class DeviceCredential private constructor(
    val clientId: String,
    val serverId: String,
    val sessionId: String,
    val accessToken: String,
    val refreshToken: String,
    val accessExpiresAt: Instant,
    val refreshExpiresAt: Instant,
    val serverTime: Instant,
    val refreshRequestId: String?,
) {
    fun encode(): String = JSONObject()
        .put("client_id", clientId)
        .put("server_id", serverId)
        .put("session_id", sessionId)
        .put("access_token", accessToken)
        .put("refresh_token", refreshToken)
        .put("access_expires_at", accessExpiresAt.toString())
        .put("refresh_expires_at", refreshExpiresAt.toString())
        .put("server_time", serverTime.toString())
        .apply { refreshRequestId?.let { put("refresh_request_id", it) } }
        .toString()

    companion object {
        private val clients = setOf("foxytail-tv", "foxytail-android")
        private val requiredFields = setOf(
            "client_id",
            "server_id",
            "session_id",
            "access_token",
            "refresh_token",
            "access_expires_at",
            "refresh_expires_at",
            "server_time",
        )
        private val tokenPattern = Regex("[0-9a-f]{64}")
        private val timestampPattern = Regex(
            "[0-9]{4}-[0-9]{2}-[0-9]{2}[Tt][0-9]{2}:[0-9]{2}:[0-9]{2}" +
                "(?:\\.[0-9]{1,9})?(?:[Zz]|[+-][0-9]{2}:[0-9]{2})",
        )

        fun parse(value: String, serverId: String): DeviceCredential {
            require(value.length in 1..4096)
            canonicalUuid(serverId)
            val fields = readFields(value)
            require(fields.keys.containsAll(requiredFields))
            val clientId = fields.getValue("client_id")
            require(clientId in clients)
            require(fields.getValue("server_id") == serverId)
            val sessionId = canonicalUuid(fields.getValue("session_id"))
            val accessToken = fields.getValue("access_token")
            val refreshToken = fields.getValue("refresh_token")
            require(accessToken.matches(tokenPattern))
            require(refreshToken.matches(tokenPattern))
            val accessExpiresAt = timestamp(fields.getValue("access_expires_at"))
            val refreshExpiresAt = timestamp(fields.getValue("refresh_expires_at"))
            val serverTime = timestamp(fields.getValue("server_time"))
            require(accessExpiresAt > serverTime)
            require(refreshExpiresAt >= accessExpiresAt)
            val refreshRequestId = fields["refresh_request_id"]?.let { canonicalUuid(it) }
            return DeviceCredential(
                clientId,
                serverId,
                sessionId,
                accessToken,
                refreshToken,
                accessExpiresAt,
                refreshExpiresAt,
                serverTime,
                refreshRequestId,
            )
        }

        fun fromTokens(value: String, clientId: String, serverId: String, now: Instant = Instant.now()): DeviceCredential {
            require(clientId in clients)
            val tokens = try { JSONObject(value) } catch (error: JSONException) {
                throw IllegalArgumentException("Invalid token response", error)
            }
            require(tokens.optString("token_type") == "Bearer")
            require(tokens.optString("server_id") == serverId)
            val expiresIn = tokens.optLong("expires_in", 0)
            val refreshExpiresIn = tokens.optLong("refresh_expires_in", 0)
            require(expiresIn >= 1 && refreshExpiresIn >= expiresIn)
            val serverTime = Instant.ofEpochMilli(now.toEpochMilli())
            return parse(
                JSONObject()
                    .put("client_id", clientId)
                    .put("server_id", serverId)
                    .put("session_id", tokens.optString("session_id"))
                    .put("access_token", tokens.optString("access_token"))
                    .put("refresh_token", tokens.optString("refresh_token"))
                    .put("access_expires_at", serverTime.plusSeconds(expiresIn).toString())
                    .put("refresh_expires_at", serverTime.plusSeconds(refreshExpiresIn).toString())
                    .put("server_time", serverTime.toString())
                    .toString(),
                serverId,
            )
        }

        private fun readFields(value: String): Map<String, String> {
            validateJsonStrings(value)
            val fields = mutableMapOf<String, String>()
            try {
                JsonReader(StringReader(value)).use { reader ->
                    reader.isLenient = false
                    reader.beginObject()
                    while (reader.hasNext()) {
                        val name = reader.nextName()
                        require(name in requiredFields || name == "refresh_request_id")
                        require(name !in fields)
                        require(reader.peek() == JsonToken.STRING)
                        fields[name] = reader.nextString()
                    }
                    reader.endObject()
                    require(reader.peek() == JsonToken.END_DOCUMENT)
                }
            } catch (error: IOException) {
                throw IllegalArgumentException("Invalid device credential JSON", error)
            } catch (error: IllegalStateException) {
                throw IllegalArgumentException("Invalid device credential JSON", error)
            }
            return fields
        }

        private fun validateJsonStrings(value: String) {
            var inString = false
            var index = 0
            while (index < value.length) {
                val character = value[index++]
                if (character == '"') {
                    inString = !inString
                    continue
                }
                if (!inString) continue
                require(character >= ' ')
                if (character != '\\') continue
                require(index < value.length)
                when (value[index++]) {
                    '"', '\\', '/', 'b', 'f', 'n', 'r', 't' -> Unit
                    'u' -> {
                        require(index + 4 <= value.length)
                        require(value.substring(index, index + 4).all {
                            it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F'
                        })
                        index += 4
                    }
                    else -> throw IllegalArgumentException("Invalid device credential JSON escape")
                }
            }
            require(!inString)
        }

        private fun canonicalUuid(value: String): String {
            require(UUID.fromString(value).toString() == value)
            return value
        }

        private fun timestamp(value: String): Instant {
            require(value.matches(timestampPattern))
            return try {
                val instant = Instant.from(DateTimeFormatter.ISO_OFFSET_DATE_TIME.parse(value))
                require(instant.toString().matches(timestampPattern))
                instant
            } catch (error: DateTimeException) {
                throw IllegalArgumentException("Invalid device credential timestamp", error)
            }
        }
    }
}
