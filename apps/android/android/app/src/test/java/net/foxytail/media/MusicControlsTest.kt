package net.foxytail.media

import android.app.Application
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class MusicControlsTest {
    private val first = "00000000-0000-0000-0000-000000000001"
    private val second = "00000000-0000-0000-0000-000000000002"

    @Test
    fun mediaSessionPlayAndPauseCommandsControlTheActualEngine() {
        val player = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
        player.setMediaItem(MediaItem.fromUri("https://media.test/first"))
        val queue = MusicQueueState(listOf(first), 0, "off", false, 1)
        val controls = MusicControls(player, { queue }, {}) {}
        try {
            assertTrue(controls.isCommandAvailable(Player.COMMAND_PLAY_PAUSE))
            player.playWhenReady = true
            controls.pause()
            assertFalse(player.playWhenReady)
            controls.play()
            assertTrue(player.playWhenReady)
        } finally {
            controls.release()
        }
    }

    @Test
    fun navigationUsesTheSavedQueueWhenThePlayerWindowHasOneTrack() {
        val player = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
        player.setMediaItem(MediaItem.fromUri("https://media.test/first"))
        var queue = MusicQueueState(listOf(first, second), 0, "off", false, 1)
        val jumps = mutableListOf<Int>()
        val controls = MusicControls(player, { queue }, jumps::add) {}
        try {
            assertFalse(player.hasNextMediaItem())
            assertTrue(controls.isCommandAvailable(Player.COMMAND_SEEK_TO_NEXT))
            assertFalse(controls.isCommandAvailable(Player.COMMAND_SEEK_TO_PREVIOUS))
            controls.seekToNext()
            assertEquals(listOf(1), jumps)
            queue = queue.copy(position = 1, revision = 2)
            controls.refresh()
            assertFalse(controls.isCommandAvailable(Player.COMMAND_SEEK_TO_NEXT))
            assertTrue(controls.isCommandAvailable(Player.COMMAND_SEEK_TO_PREVIOUS))
            controls.seekToPreviousMediaItem()
            assertEquals(listOf(1, -1), jumps)
        } finally {
            controls.release()
        }
    }

    @Test
    fun queueChangesNotifyMediaSessionListenersWithoutAPlayerWindowChange() {
        val player = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
        player.setMediaItem(MediaItem.fromUri("https://media.test/first"))
        var queue = MusicQueueState(listOf(first, second), 0, "off", false, 1)
        val controls = MusicControls(player, { queue }, {}) {}
        val notifications = mutableListOf<Player.Commands>()
        controls.addListener(
            object : Player.Listener {
                override fun onAvailableCommandsChanged(commands: Player.Commands) {
                    notifications.add(commands)
                }
            }
        )
        try {
            controls.availableCommands
            queue = queue.copy(position = 1, revision = 2)
            controls.refresh()
            assertTrue(notifications.last().contains(Player.COMMAND_SEEK_TO_PREVIOUS))
            assertFalse(notifications.last().contains(Player.COMMAND_SEEK_TO_NEXT))
            queue = queue.copy(repeat = "all", revision = 3)
            controls.refresh()
            assertTrue(notifications.last().contains(Player.COMMAND_SEEK_TO_NEXT))
        } finally {
            controls.release()
        }
    }

    @Test
    fun emptyQueuesAndRepeatOneDoNotAdvertiseUnavailableSkips() {
        val player = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
        player.setMediaItems(
            listOf(
                MediaItem.fromUri("https://media.test/first"),
                MediaItem.fromUri("https://media.test/second"),
            )
        )
        var queue = MusicQueueState(emptyList(), 0, "off", false, 1)
        val jumps = mutableListOf<Int>()
        val controls = MusicControls(player, { queue }, jumps::add) {}
        try {
            assertTrue(player.hasNextMediaItem())
            assertFalse(controls.isCommandAvailable(Player.COMMAND_SEEK_TO_NEXT))
            assertFalse(controls.isCommandAvailable(Player.COMMAND_SEEK_TO_PREVIOUS))
            controls.seekToNext()
            assertTrue(jumps.isEmpty())
            queue = MusicQueueState(listOf(first), 0, "one", false, 2)
            controls.refresh()
            assertFalse(controls.isCommandAvailable(Player.COMMAND_SEEK_TO_NEXT))
            assertFalse(controls.isCommandAvailable(Player.COMMAND_SEEK_TO_PREVIOUS))
        } finally {
            controls.release()
        }
    }

    @Test
    fun mediaControlsCannotReplaceTheQueueOrChangeUnsavedRepeatAndShuffle() {
        val player = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
        player.setMediaItem(MediaItem.fromUri("https://media.test/first"))
        val queue = MusicQueueState(listOf(first), 0, "off", false, 1)
        val controls = MusicControls(player, { queue }, {}) {}
        try {
            for (command in
                listOf(
                    Player.COMMAND_CHANGE_MEDIA_ITEMS,
                    Player.COMMAND_SET_MEDIA_ITEM,
                    Player.COMMAND_SET_REPEAT_MODE,
                    Player.COMMAND_SET_SHUFFLE_MODE,
                    Player.COMMAND_SEEK_TO_MEDIA_ITEM,
                )) assertFalse(controls.isCommandAvailable(command))
            controls.setMediaItem(MediaItem.fromUri("https://foreign.test/replacement"))
            controls.repeatMode = Player.REPEAT_MODE_ALL
            controls.shuffleModeEnabled = true
            assertEquals(
                "https://media.test/first",
                player.currentMediaItem?.localConfiguration?.uri.toString(),
            )
            assertEquals(Player.REPEAT_MODE_OFF, player.repeatMode)
            assertFalse(player.shuffleModeEnabled)
        } finally {
            controls.release()
        }
    }
}
