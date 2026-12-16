package net.foxytail.media

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class CredentialStore(context: Context) {
    private val preferences = context.getSharedPreferences("foxytail-accounts", Context.MODE_PRIVATE)
    private companion object {
        val lock = Any()
        const val ACCOUNTS_PER_ORIGIN = 16
    }
    private fun validateOrigin(origin: String) {
        val address = serverAddress(origin)
        require(address.scheme == "https" && address.toString().removeSuffix("/") == origin)
    }
    private fun validateName(name: String) {
        require(name.isNotBlank() && name.length <= 64 && name.none { it.isISOControl() })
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
        cipher.updateAAD("Foxytail accounts|$serverId".toByteArray(Charsets.UTF_8))
        return JSONObject(String(cipher.doFinal(bytes.copyOfRange(12, bytes.size)), Charsets.UTF_8)).also { entries ->
            require(entries.length() <= 64)
            for (origin in entries.keys()) {
                validateOrigin(origin)
                val accounts = entries.get(origin)
                require(accounts is JSONArray && accounts.length() <= ACCOUNTS_PER_ORIGIN)
                for (index in 0 until accounts.length()) {
                    val account = accounts.get(index)
                    require(account is JSONObject && account.length() == 2)
                    val token = account.get("credential")
                    val name = account.get("name")
                    require(token is String && name is String)
                    require(DeviceCredential.parse(token, serverId).encode() == token)
                    validateName(name)
                }
            }
        }
    }
    private fun writeEntries(serverId: String, entries: JSONObject) {
        require(entries.length() <= 64)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        cipher.updateAAD("Foxytail accounts|$serverId".toByteArray(Charsets.UTF_8))
        val clear = entries.toString().toByteArray(Charsets.UTF_8)
        val value = Base64.encodeToString(cipher.iv + cipher.doFinal(clear), Base64.NO_WRAP)
        val update = preferences.edit()
        update.putString(serverId, value)
        preferences.commitOrRestore(update)
    }
    private fun accountsAt(entries: JSONObject, origin: String): List<JSONObject> {
        val accounts = entries.optJSONArray(origin) ?: return emptyList()
        return (0 until accounts.length()).map { accounts.getJSONObject(it) }
    }
    private fun sessionOf(serverId: String, account: JSONObject): String =
        DeviceCredential.parse(account.getString("credential"), serverId).sessionId
    private fun place(entries: JSONObject, origin: String, accounts: List<JSONObject>): JSONObject {
        require(accounts.size <= ACCOUNTS_PER_ORIGIN)
        if (accounts.isEmpty()) entries.remove(origin) else entries.put(origin, JSONArray(accounts))
        return entries
    }
    fun save(serverId: String, origin: String, token: String, name: String) = synchronized(lock) {
        validateOrigin(origin)
        validateName(name)
        val credential = DeviceCredential.parse(token, serverId)
        val entries = readEntries(serverId)
        val others = accountsAt(entries, origin).filter { sessionOf(serverId, it) != credential.sessionId }
        writeEntries(serverId, place(entries, origin, listOf(JSONObject().put("credential", credential.encode()).put("name", name)) + others))
    }
    fun replace(serverId: String, origin: String, expected: String, token: String): Boolean = synchronized(lock) {
        validateOrigin(origin)
        val credential = DeviceCredential.parse(token, serverId).encode()
        val entries = readEntries(serverId)
        val accounts = accountsAt(entries, origin)
        val account = accounts.firstOrNull { it.getString("credential") == expected } ?: return@synchronized false
        account.put("credential", credential)
        writeEntries(serverId, place(entries, origin, accounts))
        true
    }
    fun read(serverId: String, origin: String, sessionId: String): String? = synchronized(lock) {
        validateOrigin(origin)
        accountsAt(readEntries(serverId), origin)
            .firstOrNull { sessionOf(serverId, it) == sessionId }
            ?.getString("credential")
    }
    fun use(serverId: String, origin: String, sessionId: String): String? = synchronized(lock) {
        validateOrigin(origin)
        val entries = readEntries(serverId)
        val accounts = accountsAt(entries, origin)
        val account = accounts.firstOrNull { sessionOf(serverId, it) == sessionId } ?: return@synchronized null
        writeEntries(serverId, place(entries, origin, listOf(account) + accounts.filter { it !== account }))
        account.getString("credential")
    }
    fun accounts(serverId: String, origin: String): String = synchronized(lock) {
        validateOrigin(origin)
        val entries = runCatching { readEntries(serverId) }.getOrElse {
            forget(serverId)
            JSONObject()
        }
        JSONArray(accountsAt(entries, origin).map {
            JSONObject().put("session_id", sessionOf(serverId, it)).put("name", it.getString("name"))
        }).toString()
    }
    fun label(serverId: String, origin: String, sessionId: String, name: String) = synchronized(lock) {
        validateOrigin(origin)
        validateName(name)
        val entries = readEntries(serverId)
        val accounts = accountsAt(entries, origin)
        accounts.firstOrNull { sessionOf(serverId, it) == sessionId }?.let {
            it.put("name", name)
            writeEntries(serverId, place(entries, origin, accounts))
        }
    }
    fun forget(serverId: String, sessionId: String) = synchronized(lock) {
        val entries = readEntries(serverId)
        for (origin in entries.keys().asSequence().toList())
            place(entries, origin, accountsAt(entries, origin).filter { sessionOf(serverId, it) != sessionId })
        writeEntries(serverId, entries)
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
