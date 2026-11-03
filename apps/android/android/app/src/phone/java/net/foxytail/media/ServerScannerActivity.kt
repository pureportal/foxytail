package net.foxytail.media

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class ServerScannerActivity : ComponentActivity() {
    private lateinit var previewView: PreviewView
    private lateinit var errorPanel: LinearLayout
    private lateinit var errorText: TextView
    private lateinit var recovery: Button
    private var provider: ProcessCameraProvider? = null
    private var analysis: ImageAnalysis? = null
    private var binding = false
    private val closed = AtomicBoolean()
    private val processingStopped = AtomicBoolean()
    private val analyzer = Executors.newSingleThreadExecutor()
    private val decoder = ServerQrDecoder()
    private val permission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) startCamera() else permissionDenied()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setResult(Activity.RESULT_CANCELED)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(21, 18, 24))
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        val header = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(8), dp(16), dp(8))
        }
        header.addView(TextView(this).apply {
            text = "Scan server QR"
            textSize = 22f
            setTextColor(Color.rgb(245, 239, 233))
        }, LinearLayout.LayoutParams(0, dp(56), 1f))
        header.addView(Button(this).apply {
            text = "Close"
            isAllCaps = false
            setTextColor(Color.rgb(245, 239, 233))
            backgroundTintList = ColorStateList.valueOf(Color.rgb(41, 35, 46))
            setOnClickListener { finish() }
        }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, dp(48)))
        root.addView(header)
        val content = FrameLayout(this)
        previewView = PreviewView(this).apply {
            implementationMode = PreviewView.ImplementationMode.PERFORMANCE
            scaleType = PreviewView.ScaleType.FIT_CENTER
        }
        content.addView(previewView, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        errorText = TextView(this).apply {
            textSize = 18f
            gravity = Gravity.CENTER
            setTextColor(Color.rgb(245, 239, 233))
        }
        recovery = Button(this).apply {
            isAllCaps = false
            setTextColor(Color.rgb(33, 21, 14))
            backgroundTintList = ColorStateList.valueOf(Color.rgb(242, 150, 82))
        }
        errorPanel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(24), dp(24), dp(24), dp(24))
            visibility = View.GONE
            addView(errorText)
            addView(recovery, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, dp(56)).apply { topMargin = dp(16) })
        }
        content.addView(errorPanel, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        root.addView(content, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) startCamera()
        else permission.launch(Manifest.permission.CAMERA)
    }

    override fun onResume() {
        super.onResume()
        if (::previewView.isInitialized && ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) startCamera()
    }

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    private fun permissionDenied() {
        previewView.visibility = View.GONE
        errorPanel.visibility = View.VISIBLE
        errorText.text = "Allow camera access to scan a code."
        val canRequest = shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)
        recovery.text = if (canRequest) "Allow camera" else "Open settings"
        recovery.setOnClickListener {
            if (canRequest) permission.launch(Manifest.permission.CAMERA)
            else startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        }
    }

    private fun cameraFailed(message: String) {
        if (closed.get()) return
        binding = false
        analysis?.clearAnalyzer()
        provider?.unbindAll()
        previewView.visibility = View.GONE
        errorPanel.visibility = View.VISIBLE
        errorText.text = message
        recovery.text = "Retry camera"
        recovery.setOnClickListener { startCamera() }
    }

    private fun startCamera() {
        if (closed.get() || binding) return
        binding = true
        processingStopped.set(false)
        errorPanel.visibility = View.GONE
        previewView.visibility = View.VISIBLE
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            if (closed.get() || isFinishing || isDestroyed) return@addListener
            try {
                val camera = future.get()
                provider = camera
                val preview = Preview.Builder().build().apply { setSurfaceProvider(previewView.surfaceProvider) }
                val frames = ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
                analysis = frames
                frames.setAnalyzer(analyzer) { frame ->
                    try {
                        if (closed.get() || processingStopped.get()) return@setAnalyzer
                        val plane = frame.planes[0]
                        val value = decoder.decode(plane.buffer, frame.width, frame.height, plane.rowStride, plane.pixelStride)
                        if (value != null && processingStopped.compareAndSet(false, true)) runOnUiThread {
                            if (!closed.get() && !isFinishing && !isDestroyed) {
                                setResult(Activity.RESULT_OK, Intent().putExtra(ServerCodePicker.VALUE, value))
                                finish()
                            }
                        }
                    } catch (_: Exception) {
                        if (processingStopped.compareAndSet(false, true)) runOnUiThread { cameraFailed("The camera frame could not be read. Try again.") }
                    } finally {
                        frame.close()
                    }
                }
                camera.unbindAll()
                camera.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, frames)
            } catch (_: Exception) {
                cameraFailed("The camera could not be opened. Try again.")
            }
        }, ContextCompat.getMainExecutor(this))
    }

    override fun onDestroy() {
        closed.set(true)
        analysis?.clearAnalyzer()
        provider?.unbindAll()
        analyzer.shutdownNow()
        super.onDestroy()
    }
}
