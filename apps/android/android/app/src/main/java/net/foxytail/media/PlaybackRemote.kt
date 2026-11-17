package net.foxytail.media

import android.view.KeyEvent
import android.view.View
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.ui.DefaultTimeBar
import androidx.media3.ui.PlayerView

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class PlaybackRemote(
    private val view: PlayerView,
    private val timeBar: DefaultTimeBar,
    private val audio: () -> Unit,
    private val subtitles: () -> Unit,
) {
    private val controls = view.findViewById<View>(androidx.media3.ui.R.id.exo_controller)
    private var hidingControls = false

    fun handle(event: KeyEvent): Boolean {
        val player = view.player ?: return false
        val pressed = event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0
        return when (event.keyCode) {
            KeyEvent.KEYCODE_BACK -> hideControls(event)
            KeyEvent.KEYCODE_DPAD_LEFT,
            KeyEvent.KEYCODE_DPAD_RIGHT -> scrub(player, event)
            in mediaKeys -> view.dispatchKeyEvent(event)
            KeyEvent.KEYCODE_CAPTIONS -> {
                if (pressed) subtitles()
                true
            }
            KeyEvent.KEYCODE_MEDIA_AUDIO_TRACK -> {
                if (pressed) audio()
                true
            }
            in channelCommands -> jump(player, channelCommands.getValue(event.keyCode), pressed)
            in KeyEvent.KEYCODE_0..KeyEvent.KEYCODE_9 ->
                seekToTenth(player, event.keyCode - KeyEvent.KEYCODE_0, pressed)
            else -> false
        }
    }

    private fun hideControls(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN) {
            hidingControls = event.repeatCount == 0 && controls.visibility == View.VISIBLE
            if (hidingControls) view.hideController()
            return hidingControls
        }
        val hidden = hidingControls
        hidingControls = false
        return hidden
    }

    private fun scrub(player: Player, event: KeyEvent): Boolean {
        if (
            controls.visibility == View.VISIBLE ||
                !player.isCommandAvailable(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
        )
            return false
        if (event.action != KeyEvent.ACTION_DOWN) return true
        view.showController()
        view.post { timeBar.requestFocus() }
        return timeBar.dispatchKeyEvent(event)
    }

    private fun jump(player: Player, command: Int, pressed: Boolean): Boolean {
        if (!player.isCommandAvailable(command)) return false
        if (!pressed) return true
        if (command == Player.COMMAND_SEEK_TO_NEXT) player.seekToNext() else player.seekToPrevious()
        return true
    }

    private fun seekToTenth(player: Player, tenth: Int, pressed: Boolean): Boolean {
        if (
            player.duration == C.TIME_UNSET ||
                !player.isCommandAvailable(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
        )
            return false
        if (!pressed) return true
        player.seekTo(player.duration * tenth / 10)
        view.showController()
        return true
    }

    private companion object {
        val mediaKeys =
            setOf(
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
                KeyEvent.KEYCODE_MEDIA_PLAY,
                KeyEvent.KEYCODE_MEDIA_PAUSE,
                KeyEvent.KEYCODE_MEDIA_FAST_FORWARD,
                KeyEvent.KEYCODE_MEDIA_REWIND,
                KeyEvent.KEYCODE_MEDIA_NEXT,
                KeyEvent.KEYCODE_MEDIA_PREVIOUS,
            )
        val channelCommands =
            mapOf(
                KeyEvent.KEYCODE_CHANNEL_UP to Player.COMMAND_SEEK_TO_NEXT,
                KeyEvent.KEYCODE_CHANNEL_DOWN to Player.COMMAND_SEEK_TO_PREVIOUS,
            )
    }
}
