package net.foxytail.media

import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp

class ReaderPageViewManager : SimpleViewManager<ReaderPageView>() {
    override fun getName() = NAME

    override fun createViewInstance(context: ThemedReactContext) = ReaderPageView(context)

    @ReactProp(name = "content")
    fun setContent(view: ReaderPageView, value: String?) = view.setContent(value ?: "[]")

    @ReactProp(name = "appearance")
    fun setAppearance(view: ReaderPageView, value: String?) {
        if (value != null) view.setAppearance(value)
    }

    @ReactProp(name = "language")
    fun setLanguage(view: ReaderPageView, value: String?) = view.setLanguage(value ?: "")

    @ReactProp(name = "page", defaultInt = 0)
    fun setPage(view: ReaderPageView, value: Int) = view.setPage(value)

    @ReactProp(name = "anchor", defaultInt = -1)
    fun setAnchor(view: ReaderPageView, value: Int) = view.setAnchor(value)

    @ReactProp(name = "selectable")
    fun setSelectable(view: ReaderPageView, value: Boolean) = view.setSelectable(value)

    @ReactProp(name = "assistant")
    fun setAssistant(view: ReaderPageView, value: Boolean) = view.setAssistant(value)

    @ReactProp(name = "active")
    fun setActive(view: ReaderPageView, value: Boolean) = view.setActive(value)

    override fun onAfterUpdateTransaction(view: ReaderPageView) {
        super.onAfterUpdateTransaction(view)
        view.commit()
    }

    override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any> =
        mapOf(
            "topPages" to mapOf("registrationName" to "onPages"),
            "topCommand" to mapOf("registrationName" to "onCommand"),
            "topSelect" to mapOf("registrationName" to "onSelect"),
        )

    companion object {
        const val NAME = "FoxytailReaderPage"
    }
}
