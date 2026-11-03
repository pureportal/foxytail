package net.foxytail.media

import android.app.Application
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class PlaybackSessionCallbackTest {
    @Test
    fun connectedControllersPauseAndResumeWithoutBypassingTheSavedQueue() {
        val context = RuntimeEnvironment.getApplication()
        val player = ExoPlayer.Builder(context).build()
        player.setMediaItem(MediaItem.fromUri("https://media.test/first"))
        val first = "00000000-0000-0000-0000-000000000001"
        val controls =
            MusicControls(player, { MusicQueueState(listOf(first), 0, "off", false, 1) }, {}) {}
        val session =
            MediaSession.Builder(context, controls).setCallback(PlaybackSessionCallback()).build()
        val pending = MediaController.Builder(context, session.token).buildAsync()
        var controller: MediaController? = null
        try {
            shadowOf(Looper.getMainLooper()).idle()
            assertTrue("Media controller did not connect", pending.isDone)
            controller = pending.get()
            assertTrue(controller.isCommandAvailable(Player.COMMAND_PLAY_PAUSE))
            for (command in
                listOf(
                    Player.COMMAND_CHANGE_MEDIA_ITEMS,
                    Player.COMMAND_SET_MEDIA_ITEM,
                    Player.COMMAND_SET_REPEAT_MODE,
                    Player.COMMAND_SET_SHUFFLE_MODE,
                )) assertFalse(controller.isCommandAvailable(command))
            player.playWhenReady = true
            controller.pause()
            shadowOf(Looper.getMainLooper()).idle()
            assertFalse(player.playWhenReady)
            controller.play()
            shadowOf(Looper.getMainLooper()).idle()
            assertTrue(player.playWhenReady)
        } finally {
            controller?.release()
            session.release()
            controls.release()
        }
    }
}
