package net.foxytail.media

import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.common.LifecycleState
import java.util.concurrent.Executor
import org.json.JSONArray
import org.json.JSONObject

internal class LocalServerDiscovery(private val context: ReactApplicationContext) : LifecycleEventListener {
    private val handler = Handler(Looper.getMainLooper())
    private val executor = Executor { handler.post(it) }
    private val manager by lazy { context.getSystemService(NsdManager::class.java) }
    private var active: Search? = null
    private var closed = false

    init { context.addLifecycleEventListener(this) }

    fun start(promise: Promise) { handler.post {
        if (closed || context.lifecycleState != LifecycleState.RESUMED || manager == null) {
            promise.reject("discovery_unavailable", "Local discovery is unavailable")
            return@post
        }
        if (active != null) { promise.reject("discovery_busy", "Local discovery is already active"); return@post }
        val search = Search(promise)
        active = search
        try {
            manager.discoverServices("_foxytail._tcp.", NsdManager.PROTOCOL_DNS_SD, search.listener)
            handler.postDelayed(search.deadline, 12000)
        } catch (error: SecurityException) { finish(search, "local_network_permission_required", false) }
        catch (error: RuntimeException) { finish(search, "discovery_unavailable", false) }
    } }

    fun cancel(promise: Promise? = null) { handler.post {
        val search = active
        if (search == null) promise?.resolve(null)
        else {
            if (promise != null) search.cancelWaiters.add(promise)
            finish(search, "discovery_cancelled")
        }
    } }

    fun close() { handler.post { closed = true; active?.let { finish(it, "discovery_cancelled") }; context.removeLifecycleEventListener(this) } }
    override fun onHostResume() = Unit
    override fun onHostPause() { cancel() }
    override fun onHostDestroy() { cancel() }

    private inner class Search(val promise: Promise) {
        val candidates = linkedMapOf<String, JSONObject>()
        val queued = linkedMapOf<String, NsdServiceInfo>()
        val seen = mutableSetOf<String>()
        var resolution: AutoCloseable? = null
        var resolving: String? = null
        var closing = false
        var completionCode: String? = null
        var closeFailure: Exception? = null
        val cancelWaiters = mutableListOf<Promise>()
        val deadline = Runnable { finish(this) }
        val resolutionDeadline = Runnable { completeResolution(this, null) }
        val stopDeadline = Runnable { settle(this, IllegalStateException("Local discovery stop timed out")) }
        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(serviceType: String) = Unit
            override fun onDiscoveryStopped(serviceType: String) { handler.post {
                if (active !== this@Search) return@post
                if (closing) settle(this@Search, closeFailure) else finish(this@Search, "discovery_unavailable", false)
            } }
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) { handler.post { finish(this@Search, "discovery_unavailable", false) } }
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) { handler.post { settle(this@Search, IllegalStateException("Local discovery stop failed")) } }
            override fun onServiceFound(serviceInfo: NsdServiceInfo) { handler.post {
                if (active !== this@Search || closing || serviceInfo.serviceType.trimEnd('.') != "_foxytail._tcp" || seen.size >= 32 || !seen.add(serviceInfo.serviceName)) return@post
                queued[serviceInfo.serviceName] = serviceInfo
                next(this@Search)
            } }
            override fun onServiceLost(serviceInfo: NsdServiceInfo) { handler.post {
                if (active !== this@Search || closing) return@post
                queued.remove(serviceInfo.serviceName)
                candidates.remove(serviceInfo.serviceName)
                if (resolving == serviceInfo.serviceName) completeResolution(this@Search, null)
            } }
        }
    }

    private fun next(search: Search) {
        if (active !== search || search.closing || search.resolving != null) return
        val entry = search.queued.entries.firstOrNull() ?: return
        val name = entry.key
        val service = entry.value
        search.queued.remove(name)
        search.resolving = name
        try {
            search.resolution = resolveDiscoveredService(manager, service, executor,
                { info -> completeResolution(search, info) }, { completeResolution(search, null) })
            handler.postDelayed(search.resolutionDeadline, 2000)
        } catch (error: SecurityException) { finish(search, "local_network_permission_required") }
        catch (error: RuntimeException) { finish(search, "discovery_unavailable") }
    }

    private fun completeResolution(search: Search, service: NsdServiceInfo?) {
        if (active !== search || search.closing) return
        val name = search.resolving ?: return
        handler.removeCallbacks(search.resolutionDeadline)
        try { search.resolution?.close() }
        catch (error: Exception) { finish(search, "discovery_unavailable"); return }
        search.resolution = null
        search.resolving = null
        if (service != null) {
            try { search.candidates[name] = discoveredServer(service) }
            catch (error: IllegalArgumentException) { search.candidates.remove(name) }
            catch (error: java.nio.charset.CharacterCodingException) { search.candidates.remove(name) }
        }
        next(search)
    }

    private fun finish(search: Search, error: String? = null, stop: Boolean = true): Exception? {
        if (active !== search) return null
        if (search.closing) {
            if (error == "discovery_cancelled") search.completionCode = error
            return null
        }
        search.closing = true
        search.completionCode = error
        handler.removeCallbacks(search.deadline)
        handler.removeCallbacks(search.resolutionDeadline)
        var failure: Exception? = null
        try { search.resolution?.close() } catch (exception: Exception) { failure = exception }
        search.resolution = null
        search.closeFailure = failure
        if (stop) {
            try {
                manager.stopServiceDiscovery(search.listener)
                handler.postDelayed(search.stopDeadline, 2000)
            } catch (exception: RuntimeException) { failure = exception; settle(search, exception) }
        } else settle(search, failure)
        return failure
    }

    private fun settle(search: Search, failure: Exception?) {
        if (active !== search) return
        active = null
        handler.removeCallbacks(search.stopDeadline)
        if (failure != null) search.promise.reject("discovery_unavailable", "Local discovery did not stop")
        else if (search.completionCode != null) search.promise.reject(search.completionCode, search.completionCode)
        else search.promise.resolve(JSONArray(search.candidates.values.toList()).toString())
        search.cancelWaiters.forEach { waiter ->
            if (failure != null) waiter.reject("discovery_unavailable", "Local discovery did not stop") else waiter.resolve(null)
        }
    }
}
