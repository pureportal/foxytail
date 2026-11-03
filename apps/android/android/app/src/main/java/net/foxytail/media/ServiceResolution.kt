package net.foxytail.media

import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import androidx.annotation.RequiresApi
import java.util.concurrent.Executor
import java.util.concurrent.atomic.AtomicBoolean

internal fun resolveDiscoveredService(
    manager: NsdManager,
    service: NsdServiceInfo,
    executor: Executor,
    resolved: (NsdServiceInfo) -> Unit,
    failed: () -> Unit,
): AutoCloseable = if (Build.VERSION.SDK_INT >= 34) {
    ObservedService(manager, service, executor, resolved, failed)
} else {
    OneShotService(manager, service, executor, resolved, failed)
}

@RequiresApi(34)
private class ObservedService(
    private val manager: NsdManager,
    service: NsdServiceInfo,
    executor: Executor,
    resolved: (NsdServiceInfo) -> Unit,
    failed: () -> Unit,
) : AutoCloseable {
    private val closed = AtomicBoolean()
    private val registered = AtomicBoolean(true)
    private val callback = object : NsdManager.ServiceInfoCallback {
        override fun onServiceInfoCallbackRegistrationFailed(errorCode: Int) { registered.set(false); if (!closed.get()) failed() }
        override fun onServiceUpdated(serviceInfo: NsdServiceInfo) { if (!closed.get()) resolved(serviceInfo) }
        override fun onServiceLost() { if (!closed.get()) failed() }
        override fun onServiceInfoCallbackUnregistered() { registered.set(false) }
    }
    init { manager.registerServiceInfoCallback(service, executor, callback) }
    override fun close() { if (closed.compareAndSet(false, true) && registered.get()) manager.unregisterServiceInfoCallback(callback) }
}

@Suppress("DEPRECATION")
private class OneShotService(
    manager: NsdManager,
    service: NsdServiceInfo,
    executor: Executor,
    resolved: (NsdServiceInfo) -> Unit,
    failed: () -> Unit,
) : AutoCloseable {
    private val closed = AtomicBoolean()
    init {
        manager.resolveService(service, object : NsdManager.ResolveListener {
            override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) { executor.execute { if (!closed.get()) failed() } }
            override fun onServiceResolved(serviceInfo: NsdServiceInfo) { executor.execute { if (!closed.get()) resolved(serviceInfo) } }
        })
    }
    override fun close() { closed.set(true) }
}
