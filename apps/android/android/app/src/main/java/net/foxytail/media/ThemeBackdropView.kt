package net.foxytail.media

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.Shader
import android.view.View
import kotlin.math.hypot

class ThemeBackdropView(context: Context) : View(context) {
    var base = Color.BLACK
    var glow = Color.TRANSPARENT
    var sheen = Color.TRANSPARENT
    private val glowPaint = Paint(Paint.DITHER_FLAG)
    private val sheenPaint = Paint(Paint.DITHER_FLAG)

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        isFocusable = false
    }

    fun commit() {
        updateShaders()
        invalidate()
    }

    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
        updateShaders()
    }

    private fun updateShaders() {
        if (width == 0 || height == 0) return
        glowPaint.shader = fade(width * 0.12f, glow, 0.6f)
        sheenPaint.shader = fade(width.toFloat(), sheen, 0.55f)
    }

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
        canvas.drawColor(base)
        canvas.drawPaint(glowPaint)
        canvas.drawPaint(sheenPaint)
    }
}
