package net.foxytail.media

import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp

class ThemeBackdropViewManager : SimpleViewManager<ThemeBackdropView>() {
    override fun getName() = NAME

    override fun createViewInstance(context: ThemedReactContext) = ThemeBackdropView(context)

    @ReactProp(name = "base", defaultInt = 0)
    fun setBase(view: ThemeBackdropView, value: Int) {
        view.base = value
    }

    @ReactProp(name = "glow", defaultInt = 0)
    fun setGlow(view: ThemeBackdropView, value: Int) {
        view.glow = value
    }

    @ReactProp(name = "sheen", defaultInt = 0)
    fun setSheen(view: ThemeBackdropView, value: Int) {
        view.sheen = value
    }

    override fun onAfterUpdateTransaction(view: ThemeBackdropView) {
        super.onAfterUpdateTransaction(view)
        view.commit()
    }

    companion object {
        const val NAME = "FoxytailThemeBackdrop"
    }
}
