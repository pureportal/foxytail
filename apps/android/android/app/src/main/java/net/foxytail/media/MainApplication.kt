package net.foxytail.media

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.common.assets.ReactFontManager
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import net.foxytail.media.ambient.AmbientEngine
import net.foxytail.media.ambient.AmbientStore
import net.foxytail.media.ambient.AppFrames

class MainApplication : Application(), ReactApplication {
    internal val selfUpdater: SelfUpdater? by lazy { distributionSelfUpdater(this) }
    internal val notifications: SystemNotifications? by lazy { flavorNotifications(this) }
    override val reactHost: ReactHost by lazy {
        getDefaultReactHost(applicationContext, PackageList(this).packages.apply { add(MediaPackage()); addAll(distributionPackages()) }, useDevSupport = false)
    }
    override fun onCreate() {
        super.onCreate()
        ProtectedScope.install(this)
        OfflineDownloads.get(this)
        ReactFontManager.getInstance().addCustomFont(this, "Inter", R.font.inter)
        loadReactNative(this)
        AppFrames.install(this)
        AmbientEngine.apply(this, AmbientStore.config(this))
    }
}
