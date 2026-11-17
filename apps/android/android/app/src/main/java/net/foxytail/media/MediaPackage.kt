package net.foxytail.media

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.uimanager.ViewManager

class MediaPackage : BaseReactPackage() {
    override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? = if (name == MediaModule.NAME) MediaModule(reactContext) else null
    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = listOf(ReaderPageViewManager())
    override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
        mapOf(MediaModule.NAME to ReactModuleInfo(MediaModule.NAME, MediaModule.NAME, false, false, false, true))
    }
}
