package net.foxytail.media

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate
import androidx.activity.result.contract.ActivityResultContracts
import android.content.pm.PackageManager
import android.content.Intent
import android.app.Activity
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.EditText
import android.widget.ScrollView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import net.foxytail.media.ambient.AmbientEngine

class MainActivity : ReactActivity() {
    private var activeServerCode: String? = null
    private val serverScanner = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val selection = activeServerCode
        activeServerCode = null
        (application as MainApplication).reactHost.currentReactContext
            ?.getNativeModule(MediaModule::class.java)?.scannedServerCode(selection,
                if (result.resultCode == Activity.RESULT_OK) result.data?.getStringExtra(ServerCodePicker.VALUE) else null)
    }
    internal fun scanServerCode(selection: String) {
        check(activeServerCode == null)
        activeServerCode = selection
        try {
            serverScanner.launch(Intent().setClassName(this, ServerCodePicker.ACTIVITY).putExtra(ServerCodePicker.SELECTION, selection))
        } catch (error: Exception) {
            activeServerCode = null
            throw error
        }
    }
    private val television by lazy { packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK) }
    private val nzbDocument = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        (application as MainApplication).reactHost.currentReactContext
            ?.getNativeModule(MediaModule::class.java)?.selectedNzb(uri)
    }
    internal fun chooseNzb() {
        nzbDocument.launch(arrayOf("application/x-nzb", "application/xml", "text/xml", "application/octet-stream"))
    }
    private val document = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        (application as MainApplication).reactHost.currentReactContext
            ?.getNativeModule(MediaModule::class.java)?.selectedDocument(uri)
    }
    internal fun chooseDocument(types: Array<String>) {
        document.launch(types)
    }
    private val uploadDocuments = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        (application as MainApplication).reactHost.currentReactContext
            ?.getNativeModule(MediaModule::class.java)?.selectedUploads(uris)
    }
    internal fun chooseUploads(types: Array<String>) {
        uploadDocuments.launch(types)
    }
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val direction = when (event.keyCode) {
            KeyEvent.KEYCODE_DPAD_UP -> View.FOCUS_UP
            KeyEvent.KEYCODE_DPAD_DOWN -> View.FOCUS_DOWN
            else -> null
        }
        val focused = currentFocus
        if (television && event.keyCode in menuKeys && event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0 &&
            focused?.performAccessibilityAction(AccessibilityNodeInfo.ACTION_LONG_CLICK, null) == true
        ) return true
        if (television && event.action == KeyEvent.ACTION_DOWN && direction != null && focused is EditText) {
            val insets = ViewCompat.getRootWindowInsets(window.decorView)
            if (insets != null && !insets.isVisible(WindowInsetsCompat.Type.ime())) {
                var parent = focused.parent
                while (parent != null && parent !is ScrollView) parent = parent.parent
                if (parent is ScrollView && parent.arrowScroll(direction)) return true
                val next = focused.focusSearch(direction)
                if (next != null && next !== focused && next.requestFocus(direction)) return true
            }
        }
        return super.dispatchKeyEvent(event)
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) OpenedNotification.accept(intent)
    }
    override fun onResume() {
        super.onResume()
        AmbientEngine.resumeScreenCapture(this)
    }
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val event = when {
            OpenedNotification.accept(intent) -> "foxytailNotification"
            intent.hasCategory(Intent.CATEGORY_HOME) -> "foxytailHome"
            else -> return
        }
        val react = (application as MainApplication).reactHost.currentReactContext
        if (react?.hasActiveReactInstance() == true) react.emitDeviceEvent(event)
    }
    override fun invokeDefaultOnBackPressed() {
        if (!LauncherApps(this).isDefaultHome()) super.invokeDefaultOnBackPressed()
    }
    private companion object {
        val menuKeys = setOf(KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_INFO)
    }
    override fun getMainComponentName() = "Foxytail"
    override fun createReactActivityDelegate(): ReactActivityDelegate = DefaultReactActivityDelegate(this, mainComponentName)
}
