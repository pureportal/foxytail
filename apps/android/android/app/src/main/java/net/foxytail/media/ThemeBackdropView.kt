package net.foxytail.media

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BlendMode
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ComposeShader
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.RadialGradient
import android.graphics.Rect
import android.graphics.Shader
import android.os.Build
import android.view.View
import com.facebook.react.uimanager.ThemedReactContext
import kotlin.math.hypot

class ThemeBackdropView(context: Context) : View(context) {
    var base = Color.BLACK
    var glow = Color.TRANSPARENT
    var sheen = Color.TRANSPARENT
    private val paint = Paint(Paint.DITHER_FLAG)
    private val scaledPaint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.DITHER_FLAG)
    private val bounds = Rect()
    private var rendered: Bitmap? = null

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        isFocusable = false
    }

    fun commit() {
        render()
        invalidate()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        val window = (context as? ThemedReactContext)?.currentActivity?.window ?: return
        if (window.decorView === rootView) window.setBackgroundDrawable(null)
    }

    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
        bounds.set(0, 0, width, height)
        render()
    }

    private fun render() {
        if (width == 0 || height == 0) return
        val fill = LinearGradient(0f, 0f, 0f, height.toFloat(), base, base, Shader.TileMode.CLAMP)
        paint.shader = over(over(fill, fade(width * 0.12f, glow, 0.6f)), fade(width.toFloat(), sheen, 0.55f))
        val bitmap = Bitmap.createBitmap(
            (width / RENDER_SCALE).coerceAtLeast(1),
            (height / RENDER_SCALE).coerceAtLeast(1),
            Bitmap.Config.ARGB_8888,
        )
        Canvas(bitmap).apply {
            scale(bitmap.width / width.toFloat(), bitmap.height / height.toFloat())
            drawPaint(paint)
        }
        rendered = bitmap
    }

    private fun over(below: Shader, above: Shader): Shader =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ComposeShader(below, above, BlendMode.SRC_OVER)
        else ComposeShader(below, above, PorterDuff.Mode.SRC_OVER)

    private fun fade(centerX: Float, color: Int, extent: Float): Shader {
        val farthestCorner = hypot(maxOf(centerX, width - centerX), height.toFloat())
        return RadialGradient(
            centerX,
            0f,
            farthestCorner * extent,
            color,
            color and 0x00ffffff,
            Shader.TileMode.CLAMP,
        )
    }

    override fun onDraw(canvas: Canvas) {
        rendered?.let { canvas.drawBitmap(it, null, bounds, scaledPaint) }
    }

    private companion object {
        const val RENDER_SCALE = 4
    }
}
