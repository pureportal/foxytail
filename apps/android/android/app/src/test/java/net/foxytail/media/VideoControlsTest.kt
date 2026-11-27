package net.foxytail.media

import android.app.Application
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import com.google.common.util.concurrent.Futures
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class VideoControlsTest {
    @Test
    fun queueControlsUseOwnedNavigationAndDisableSkipsAtTheBeginningOrDuringTransitions() {
        val player = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
        val original = MediaItem.fromUri("https://media.test/original")
        player.setMediaItem(original)
        var queue =
            VideoQueueState.parse(
                JSONObject()
                    .put("id", "af10c167-284e-49c3-9fda-b02f1c8fb36a")
                    .put("revision", 3)
                    .put("position", 0)
                    .put("total", 4)
                    .put("status", "playing")
                    .put(
                        "current",
                        JSONObject().put("item_id", "bf10c167-284e-49c3-9fda-b02f1c8fb36a"),
                    )
            )
        var enabled = true
        val jumps = mutableListOf<Int>()
        val controls = VideoControls(
                player,
                { enabled },
                { queue },
                { jumps.add(it) },
                { null },
                { Futures.immediateVoidFuture() },
            )
        try {
            assertTrue(controls.isCommandAvailable(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM))
            assertFalse(controls.isCommandAvailable(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM))
            controls.seekToNextMediaItem()
            assertEquals(listOf(1), jumps)
            assertEquals(original, player.currentMediaItem)
            queue = queue.copy(position = 1)
            controls.refresh()
            assertTrue(controls.isCommandAvailable(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM))
            controls.seekToPreviousMediaItem()
            assertEquals(listOf(1, -1), jumps)
            enabled = false
            controls.refresh()
            assertFalse(controls.isCommandAvailable(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM))
            assertFalse(controls.isCommandAvailable(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM))
        } finally {
            controls.release()
        }
    }

    @Test
    fun platformControlsCannotReplaceMediaOrBypassServerTrackSelections() {
        val player = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
        player.setMediaItem(MediaItem.fromUri("https://media.test/original"))
        val controls =
            VideoControls(
                player,
                { true },
                { null },
                { fail("Non-queue video cannot skip episodes") },
                { null },
                { Futures.immediateVoidFuture() },
            )
        try {
            assertTrue(controls.isCommandAvailable(Player.COMMAND_PLAY_PAUSE))
            for (command in
                listOf(
                    Player.COMMAND_SET_TRACK_SELECTION_PARAMETERS,
                    Player.COMMAND_CHANGE_MEDIA_ITEMS,
                    Player.COMMAND_SET_MEDIA_ITEM,
                    Player.COMMAND_SET_REPEAT_MODE,
                    Player.COMMAND_SET_SHUFFLE_MODE,
                )) assertFalse(controls.isCommandAvailable(command))
        } finally {
            controls.release()
        }
    }

    @Test
    fun replacingAndClosingVideoNotifiesControllersAndDisablesStaleActions() {
        val player = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
        player.setMediaItem(MediaItem.fromUri("https://media.test/original"))
        var enabled = true
        val controls =
            VideoControls(
                player,
                { enabled },
                { null },
                { fail("Non-queue video cannot skip episodes") },
                { null },
                { Futures.immediateVoidFuture() },
            )
        val notifications = mutableListOf<Player.Commands>()
        controls.addListener(
            object : Player.Listener {
                override fun onAvailableCommandsChanged(commands: Player.Commands) {
                    notifications.add(commands)
                }
            }
        )
        try {
            assertTrue(controls.availableCommands.contains(Player.COMMAND_PLAY_PAUSE))
            enabled = false
            controls.refresh()
            assertFalse(notifications.last().contains(Player.COMMAND_PLAY_PAUSE))
            assertFalse(controls.isCommandAvailable(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM))
            enabled = true
            controls.refresh()
            assertTrue(notifications.last().contains(Player.COMMAND_PLAY_PAUSE))
        } finally {
            controls.release()
        }
    }
}
