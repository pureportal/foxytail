package net.foxytail.media.ambient

import android.content.Context
import android.net.wifi.WifiManager
import android.os.Build

internal class FastWifi(context: Context) {
    private val lock =
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) null
        else
            context.applicationContext
                .getSystemService(WifiManager::class.java)
                ?.createWifiLock(WifiManager.WIFI_MODE_FULL_LOW_LATENCY, "foxytail:ambient")
                ?.apply { setReferenceCounted(false) }

    fun hold() {
        if (lock?.isHeld == false) lock.acquire()
    }

    fun release() {
        if (lock?.isHeld == true) lock.release()
    }
}
