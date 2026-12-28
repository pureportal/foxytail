package net.foxytail.media

import android.app.Activity
import android.app.PictureInPictureParams
import android.content.pm.PackageManager
import android.os.Build
import android.util.Rational
import androidx.annotation.RequiresApi
import androidx.media3.common.Player

internal class FloatingVideo(private val activity: Activity) {
    private val offered =
        activity.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE) &&
            !activity.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
    var suspended = false

    fun update(player: Player?) {
        if (offered && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
            activity.setPictureInPictureParams(
                shape(player).setAutoEnterEnabled(ready(player)).build()
            )
    }

    fun leaving(player: Player?) {
        if (
            offered &&
                Build.VERSION.SDK_INT in Build.VERSION_CODES.O until Build.VERSION_CODES.S &&
                ready(player)
        )
            activity.enterPictureInPictureMode(shape(player).build())
    }

    private fun ready(player: Player?) =
        player?.playWhenReady == true &&
            player.playbackState in listOf(Player.STATE_BUFFERING, Player.STATE_READY) &&
            PlayerStore.picture != null &&
            !PlayerStore.sensitive &&
            !suspended

    @RequiresApi(Build.VERSION_CODES.O)
    private fun shape(player: Player?): PictureInPictureParams.Builder {
        val builder = PictureInPictureParams.Builder()
        val size = player?.videoSize ?: return builder
        if (size.width <= 0 || size.height <= 0) return builder
        val ratio = size.width * size.pixelWidthHeightRatio / size.height
        return builder.setAspectRatio(
            Rational((ratio * PRECISION).toInt().coerceIn(NARROWEST, WIDEST), PRECISION)
        )
    }

    private companion object {
        const val PRECISION = 1000
        const val NARROWEST = 419
        const val WIDEST = 2390
    }
}
