package net.foxytail.media

import android.content.Context
import androidx.media3.common.Player
import androidx.media3.effect.RgbMatrix
import androidx.media3.exoplayer.ExoPlayer

internal enum class PictureAdjustment(val label: String, val key: String) {
    Brightness("Brightness", "brightness"),
    Contrast("Contrast", "contrast"),
    Saturation("Saturation", "saturation"),
}

internal val pictureLevels = (50..150 step 5).toList()

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class PlayerPicture(context: Context, private val player: ExoPlayer) {
    private val store = context.getSharedPreferences(STORE, Context.MODE_PRIVATE)
    private val levels =
        PictureAdjustment.entries
            .associateWith { adjustment ->
                store.getInt(adjustment.key, DEFAULT).takeIf { it in pictureLevels } ?: DEFAULT
            }
            .toMutableMap()

    private var effects = false

    init {
        if (adjusted) apply()
    }

    val adjusted: Boolean
        get() = levels.values.any { it != DEFAULT }

    fun level(adjustment: PictureAdjustment) = levels.getValue(adjustment)

    fun change(adjustment: PictureAdjustment, value: Int) {
        require(value in pictureLevels)
        store.commitOrRestore(store.edit().putInt(adjustment.key, value))
        levels[adjustment] = value
        apply()
    }

    fun reset() {
        store.commitOrRestore(
            store.edit().apply { PictureAdjustment.entries.forEach { remove(it.key) } }
        )
        PictureAdjustment.entries.forEach { levels[it] = DEFAULT }
        apply()
    }

    private fun apply() {
        if (!adjusted && !effects) return
        val restart = adjusted && !effects && player.playbackState != Player.STATE_IDLE
        effects = effects || adjusted
        player.setVideoEffects(
            if (adjusted)
                listOf(
                    pictureMatrix(
                        level(PictureAdjustment.Brightness) / 100f,
                        level(PictureAdjustment.Contrast) / 100f,
                        level(PictureAdjustment.Saturation) / 100f,
                    )
                )
            else emptyList()
        )
        if (restart) {
            player.stop()
            player.prepare()
        }
    }

    private companion object {
        const val STORE = "player_picture"
        const val DEFAULT = 100
    }
}

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal fun pictureMatrix(brightness: Float, contrast: Float, saturation: Float): RgbMatrix {
    val inverse = 1 - saturation
    val red = 0.2126f * inverse
    val green = 0.7152f * inverse
    val blue = 0.0722f * inverse
    val scale = brightness * contrast
    val offset = 0.5f * (1 - contrast)
    val matrix =
        floatArrayOf(
            (red + saturation) * scale, red * scale, red * scale, 0f,
            green * scale, (green + saturation) * scale, green * scale, 0f,
            blue * scale, blue * scale, (blue + saturation) * scale, 0f,
            offset, offset, offset, 1f,
        )
    return RgbMatrix { _, _ -> matrix }
}
