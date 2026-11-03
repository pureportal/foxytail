package net.foxytail.media

import android.content.Context

internal fun storedDeviceCredential(context: Context, serverId: String, origin: String): DeviceCredential =
    DeviceCredential.parse(requireNotNull(CredentialStore(context).read(serverId, origin)), serverId)
