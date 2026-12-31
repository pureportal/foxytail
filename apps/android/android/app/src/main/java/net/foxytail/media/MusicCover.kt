package net.foxytail.media

import android.content.Context
import android.graphics.BitmapFactory
import android.graphics.Outline
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.widget.ImageView
import androidx.media3.common.MediaMetadata

internal class MusicCover(context: Context) : ViewGroup(context) {
    private val image =
        ImageView(context).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            clipToOutline = true
            outlineProvider =
                object : ViewOutlineProvider() {
                    override fun getOutline(view: View, outline: Outline) =
                        outline.setRoundRect(
                            0,
                            0,
                            view.width,
                            view.height,
                            CORNER_DP * resources.displayMetrics.density,
                        )
                }
        }

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        addView(image)
    }

    fun show(metadata: MediaMetadata?) {
        val address = metadata?.artworkUri
        val embedded = metadata?.artworkData
        when {
            address != null -> image.setImageURI(address)
            embedded != null ->
                image.setImageBitmap(BitmapFactory.decodeByteArray(embedded, 0, embedded.size))
            else -> image.setImageDrawable(null)
        }
        if (image.drawable == null) image.setImageResource(R.drawable.playback_cover)
        visibility = if (metadata == null) GONE else VISIBLE
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val width = MeasureSpec.getSize(widthMeasureSpec)
        val height = MeasureSpec.getSize(heightMeasureSpec)
        val side =
            if (width > height) minOf(height * 0.5f, width * 0.28f)
            else minOf(width * 0.62f, height * 0.3f)
        val exact = MeasureSpec.makeMeasureSpec(side.toInt(), MeasureSpec.EXACTLY)
        image.measure(exact, exact)
        setMeasuredDimension(width, height)
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        val side = image.measuredWidth
        val start = if (width > height) (width * 0.06f).toInt() else (width - side) / 2
        val above = if (width > height) (height - side) / 2 else (height * 0.12f).toInt()
        image.layout(start, above, start + side, above + side)
    }

    private companion object {
        const val CORNER_DP = 12
    }
}
