package net.foxytail.media

import android.content.Context
import android.graphics.Color
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import androidx.media3.common.MediaMetadata

internal class PlayerHeader(
    private val context: Context,
    touch: Boolean,
    leave: () -> Unit,
) {
    private val title = line(if (touch) 18f else 22f, Color.WHITE)
    private val detail = line(if (touch) 14f else 17f, DETAIL_COLOR)
    val view =
        LinearLayout(context).apply {
            gravity = Gravity.CENTER_VERTICAL
            visibility = View.GONE
            if (touch)
                addView(
                    ImageButton(
                            context,
                            null,
                            0,
                            androidx.media3.ui.R.style.ExoStyledControls_Button_Bottom,
                        )
                        .apply {
                            setImageResource(R.drawable.playback_back)
                            contentDescription = context.getString(R.string.playback_back)
                            setOnClickListener { leave() }
                        }
                )
            addView(
                LinearLayout(context).apply {
                    orientation = LinearLayout.VERTICAL
                    addView(title)
                    addView(detail)
                },
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
            )
        }

    fun show(metadata: MediaMetadata?, visible: Boolean) {
        title.text = metadata?.title
        detail.text = listOfNotNull(metadata?.artist, metadata?.albumTitle).joinToString(" · ")
        detail.visibility = if (detail.text.isEmpty()) View.GONE else View.VISIBLE
        view.visibility = if (visible) View.VISIBLE else View.GONE
    }

    private fun line(size: Float, color: Int) =
        TextView(context).apply {
            setTextColor(color)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
            setShadowLayer(8f, 0f, 2f, Color.BLACK)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        }

    private companion object {
        const val DETAIL_COLOR = 0xCCFFFFFF.toInt()
    }
}
