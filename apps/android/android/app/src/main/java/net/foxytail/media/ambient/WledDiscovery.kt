package net.foxytail.media.ambient

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import java.net.Inet4Address
import java.net.InetAddress
import java.util.concurrent.Executor
import net.foxytail.media.resolveDiscoveredService
import org.json.JSONArray
import org.json.JSONObject

internal class WledDiscovery(context: Context, private val done: (JSONArray) -> Unit) {
    private val handler = Handler(Looper.getMainLooper())
    private val executor = Executor { handler.post(it) }
    private val manager = context.getSystemService(NsdManager::class.java)
    private val found = linkedMapOf<String, JSONObject>()
    private val queued = ArrayDeque<NsdServiceInfo>()
    private val seen = mutableSetOf<String>()
    private var resolving: AutoCloseable? = null
    private var finished = false
    private var searching = false
    private val listener =
        object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(serviceType: String) {
                handler.post { if (finished) manager.stopServiceDiscovery(this) else searching = true }
            }
            override fun onDiscoveryStopped(serviceType: String) = Unit
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
                handler.post { finish() }
            }
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
            override fun onServiceFound(serviceInfo: NsdServiceInfo) {
                handler.post {
                    if (finished || !seen.add(serviceInfo.serviceName)) return@post
                    queued.addLast(serviceInfo)
                    next()
                }
            }
            override fun onServiceLost(serviceInfo: NsdServiceInfo) = Unit
        }

    fun start() {
        handler.post {
            try {
                manager.discoverServices(SERVICE, NsdManager.PROTOCOL_DNS_SD, listener)
                handler.postDelayed({ finish() }, SEARCH_MS)
            } catch (_: RuntimeException) {
                finish()
            }
        }
    }

    private fun next() {
        if (resolving != null || finished) return
        val service = queued.removeFirstOrNull() ?: return
        var closed: AutoCloseable? = null
        closed =
            resolveDiscoveredService(
                manager,
                service,
                executor,
                { resolved ->
                    address(resolved)?.let { host ->
                        found[host] = JSONObject().put("name", resolved.serviceName).put("host", host)
                    }
                    closed?.close()
                    resolving = null
                    next()
                },
                {
                    closed?.close()
                    resolving = null
                    next()
                },
            )
        resolving = closed
    }

    @Suppress("DEPRECATION")
    private fun address(service: NsdServiceInfo): String? {
        val addresses: List<InetAddress> =
            if (Build.VERSION.SDK_INT >= 34) service.hostAddresses else listOfNotNull(service.host)
        return (addresses.firstOrNull { it is Inet4Address } ?: addresses.firstOrNull())?.hostAddress
    }

    private fun finish() {
        if (finished) return
        finished = true
        resolving?.close()
        resolving = null
        if (searching) manager.stopServiceDiscovery(listener)
        done(JSONArray(found.values))
    }

    private companion object {
        const val SERVICE = "_wled._tcp."
        const val SEARCH_MS = 4000L
    }
}
