package net.foxytail.media

import android.graphics.Color
import android.graphics.Typeface
import android.util.TypedValue
import android.view.accessibility.CaptioningManager
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.SubtitleView

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal object SubtitleStyle {
    private const val CONTROLS_PADDING = 0.22f
    private const val MIDDLE_PADDING = 0.45f
    private const val TOP_PADDING = 0.75f
    private const val BOX_COLOR = 0xCC000000.toInt()

    private val colors =
        mapOf(
            "white" to Color.WHITE,
            "yellow" to 0xFFFFEB3B.toInt(),
            "cyan" to 0xFF7FE7FF.toInt(),
            "green" to 0xFF9DFF9D.toInt(),
        )

    private val fonts =
        mapOf(
            "sans-serif" to Typeface.SANS_SERIF,
            "serif" to Typeface.SERIF,
            "monospace" to Typeface.MONOSPACE,
        )

    fun apply(view: SubtitleView, preferences: PlaybackPreferences, controlsVisible: Boolean) {
        val system = preferences.subtitleStyle == "system"
        if (system) view.setUserDefaultStyle()
        else {
            val box = preferences.subtitleStyle == "box"
            view.setStyle(
                CaptionStyleCompat(
                    colors.getValue(preferences.subtitleColor),
                    if (box) BOX_COLOR else Color.TRANSPARENT,
                    Color.TRANSPARENT,
                    when (preferences.subtitleStyle) {
                        "outline" -> CaptionStyleCompat.EDGE_TYPE_OUTLINE
                        "shadow" -> CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW
                        else -> CaptionStyleCompat.EDGE_TYPE_NONE
                    },
                    Color.BLACK,
                    fonts.getValue(preferences.subtitleFont),
                )
            )
        }
        val scale =
            if (system) view.context.getSystemService(CaptioningManager::class.java).fontScale
            else preferences.subtitleSize / 100f
        view.setFixedTextSize(
            TypedValue.COMPLEX_UNIT_PX,
            view.height * SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * scale,
        )
        val fraction =
            when (preferences.subtitlePosition) {
                "top" -> TOP_PADDING
                "middle" -> MIDDLE_PADDING
                else ->
                    if (controlsVisible) CONTROLS_PADDING
                    else SubtitleView.DEFAULT_BOTTOM_PADDING_FRACTION
            }
        view.setBottomPaddingFraction(0f)
        view.clipToPadding = false
        view.setPadding(0, 0, 0, (view.height * fraction).toInt())
    }
}
