package net.foxytail.media

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.uimanager.ViewManager
import net.foxytail.media.ambient.AmbientModule

class MediaPackage : BaseReactPackage() {
    override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? = when (name) {
        MediaModule.NAME -> MediaModule(reactContext)
        SpeechModule.NAME -> SpeechModule(reactContext)
        AmbientModule.NAME -> AmbientModule(reactContext)
        NotificationsModule.NAME -> NotificationsModule(reactContext)
        else -> null
    }
    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = listOf(ReaderPageViewManager(), ThemeBackdropViewManager())
    override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
        listOf(MediaModule.NAME, SpeechModule.NAME, AmbientModule.NAME, NotificationsModule.NAME).associateWith { ReactModuleInfo(it, it, false, false, false, true) }
    }
}
