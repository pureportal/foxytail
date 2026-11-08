package net.foxytail.media

import android.content.Context
import org.json.JSONArray

internal fun storedCredential(context: Context, serverId: String, origin: String): String? {
    val store = CredentialStore(context)
    val accounts = JSONArray(store.accounts(serverId, origin))
    return if (accounts.length() == 0) null
    else store.read(serverId, origin, accounts.getJSONObject(0).getString("session_id"))
}

internal fun storedDeviceCredential(context: Context, serverId: String, origin: String): DeviceCredential =
    DeviceCredential.parse(requireNotNull(storedCredential(context, serverId, origin)), serverId)
