package net.foxytail.media

import android.net.ConnectivityManager
import android.net.Network
import com.facebook.react.bridge.ReactApplicationContext

class NetworkReturn(private val context: ReactApplicationContext) {
    private val connectivity = context.getSystemService(ConnectivityManager::class.java)
    private val callback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            if (context.hasActiveReactInstance()) context.emitDeviceEvent("foxytailNetwork")
        }
    }

    fun start() {
        connectivity.registerDefaultNetworkCallback(callback)
    }

    fun close() {
        connectivity.unregisterNetworkCallback(callback)
    }
}
