package net.foxytail.media

import android.util.Base64
import java.security.MessageDigest
import java.security.SecureRandom
import org.json.JSONObject

internal object AuthorizationSecrets {
    private val random = SecureRandom()
    private const val ENCODING = Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP

    private fun randomValue(length: Int): String =
        Base64.encodeToString(ByteArray(length).also(random::nextBytes), ENCODING)

    fun challenge(verifier: String): String =
        Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII)), ENCODING)

    fun create(): JSONObject {
        val verifier = randomValue(32)
        return JSONObject()
            .put("verifier", verifier)
            .put("challenge", challenge(verifier))
            .put("state", randomValue(16))
    }
}
