package net.foxytail.media

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class CredentialStore(context: Context) {
    private val preferences = context.getSharedPreferences("foxytail-credentials", Context.MODE_PRIVATE)
    private companion object {
        val lock = Any()
    }
    private fun validateOrigin(origin: String) {
        val address = serverAddress(origin)
        require(address.scheme == "https" && address.toString().removeSuffix("/") == origin)
    }
    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = store.getKey("foxytail", null)
        if (existing != null) return existing as SecretKey
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder("foxytail", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        return generator.generateKey()
    }
    private fun readEntries(serverId: String): JSONObject {
        require(UUID.fromString(serverId).toString() == serverId)
        val encrypted = preferences.getString(serverId, null) ?: return JSONObject()
        require(encrypted.length <= 1024 * 1024)
        val bytes = Base64.decode(encrypted, Base64.NO_WRAP)
        require(bytes.size >= 28)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply {
            init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
        }
        cipher.updateAAD("Foxytail credentials|$serverId".toByteArray(Charsets.UTF_8))
        return JSONObject(String(cipher.doFinal(bytes.copyOfRange(12, bytes.size)), Charsets.UTF_8)).also { entries ->
            require(entries.length() <= 64)
            for (origin in entries.keys()) {
                validateOrigin(origin)
                val token = entries.get(origin)
                require(token is String)
                require(DeviceCredential.parse(token, serverId).encode() == token)
            }
        }
    }
    private fun writeEntries(serverId: String, entries: JSONObject) {
        require(entries.length() <= 64)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        cipher.updateAAD("Foxytail credentials|$serverId".toByteArray(Charsets.UTF_8))
        val clear = entries.toString().toByteArray(Charsets.UTF_8)
        val value = Base64.encodeToString(cipher.iv + cipher.doFinal(clear), Base64.NO_WRAP)
        val update = preferences.edit()
        update.putString(serverId, value)
        preferences.commitOrRestore(update)
    }
    fun save(serverId: String, origin: String, token: String) = synchronized(lock) {
        validateOrigin(origin)
        val credential = DeviceCredential.parse(token, serverId).encode()
        writeEntries(serverId, readEntries(serverId).put(origin, credential))
    }
    fun replace(serverId: String, origin: String, expected: String, token: String): Boolean = synchronized(lock) {
        validateOrigin(origin)
        val credential = DeviceCredential.parse(token, serverId).encode()
        val entries = readEntries(serverId)
        if (!entries.has(origin) || entries.getString(origin) != expected) return@synchronized false
        writeEntries(serverId, entries.put(origin, credential))
        true
    }
    fun read(serverId: String, origin: String): String? = synchronized(lock) {
        validateOrigin(origin)
        val entries = readEntries(serverId)
        if (entries.has(origin)) entries.getString(origin) else null
    }
    fun forget(serverId: String) = synchronized(lock) {
        require(UUID.fromString(serverId).toString() == serverId)
        val update = preferences.edit()
        update.remove(serverId)
        preferences.commitOrRestore(update)
    }
    fun clear() = synchronized(lock) {
        preferences.commitOrRestore(preferences.edit().clear())
    }
}
