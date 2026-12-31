package net.foxytail.media

import android.content.Intent
import android.os.SystemClock
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityNodeInfo
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.SilenceMediaSource
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.DefaultTimeBar
import androidx.media3.ui.PlayerView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
class PlaybackRemoteTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val store = PlayerStore::class.java.getDeclaredField("player").apply { isAccessible = true }
    private val soundStore =
        PlayerStore::class.java.getDeclaredField("sound").apply { isAccessible = true }
    private val pictureStore =
        PlayerStore::class.java.getDeclaredField("picture").apply { isAccessible = true }
    private var engine: ExoPlayer? = null

    @After
    fun release() {
        instrumentation.runOnMainSync {
            playback()?.finish()
            (soundStore.get(PlayerStore) as PlayerSound?)?.apply {
                changeBoost(100)
                release()
            }
            (pictureStore.get(PlayerStore) as PlayerPicture?)?.reset()
            engine?.release()
            store.set(PlayerStore, null)
            soundStore.set(PlayerStore, null)
            pictureStore.set(PlayerStore, null)
        }
    }

    @Test
    fun remoteReachesEveryPlaybackControl() {
        val activity = start()
        val view = onMain { playerView(activity) }
        val timeBar = onMain { view.findViewById<DefaultTimeBar>(androidx.media3.ui.R.id.exo_progress) }

        val controls = onMain { view.findViewById<View>(androidx.media3.ui.R.id.exo_controller) }
        onMain { view.hideController() }
        waitFor("Controls did not hide while playing") { onMain { controls.visibility != View.VISIBLE } }
        val beforeForward = position()
        press(KeyEvent.KEYCODE_DPAD_RIGHT)
        waitFor("Right did not show the controls") { onMain { view.isControllerFullyVisible } }
        waitFor("Right did not focus the timeline") { onMain { timeBar.isFocused } }
        waitFor("Right did not seek forward 10 seconds") { position() - beforeForward in 9_000..14_000 }

        val beforeBack = position()
        press(KeyEvent.KEYCODE_DPAD_LEFT)
        press(KeyEvent.KEYCODE_DPAD_LEFT)
        waitFor("Left on the timeline did not seek back 20 seconds from $beforeBack") {
            beforeBack - position() in 16_000..21_000
        }

        press(KeyEvent.KEYCODE_BACK)
        waitFor("Back did not hide the controls") { onMain { !view.isControllerFullyVisible } }
        assertFalse("Back left playback while the controls were visible", activity.isFinishing)

        press(KeyEvent.KEYCODE_5)
        waitFor("Number key did not jump to the middle") { position() in 59_000..64_000 }

        val playing = onMain { engine!!.playWhenReady }
        press(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE)
        waitFor("Play/pause key did not toggle playback") { onMain { engine!!.playWhenReady } != playing }

        val labels =
            listOf("Audio", "Subtitles", "Chapters", "Quality", "Speed", "More options")
        val buttons = onMain { labels.map { control(view, it) } }
        fun focused() = onMain {
            buttons.forEach {
                it.visibility = View.VISIBLE
                it.isEnabled = true
            }
            activity.currentFocus?.contentDescription?.toString()
        }
        focused()
        onMain { view.showController() }
        waitFor("Controls did not show") { onMain { view.isControllerFullyVisible } }
        val reached = mutableSetOf<String>()
        onMain { timeBar.requestFocus() }
        press(KeyEvent.KEYCODE_DPAD_DOWN)
        repeat(8) {
            focused()?.let(reached::add)
            press(KeyEvent.KEYCODE_DPAD_RIGHT)
        }
        repeat(8) {
            focused()?.let(reached::add)
            press(KeyEvent.KEYCODE_DPAD_LEFT)
        }
        val missing = labels.filter { it !in reached }
        assertTrue("Remote could not reach: $missing (reached $reached)", missing.isEmpty())

        chooseFromMenu(view, "Stream info")
        press(KeyEvent.KEYCODE_BACK)
        waitFor("Back did not close stream info") { onMain { activity.hasWindowFocus() } }

        chooseFromMenu(view, "Picture")
        waitForEntry("Size")
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        waitForEntry("Fill")
        press(KeyEvent.KEYCODE_DPAD_DOWN)
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        waitFor("Picture choice did not change the frame") {
            onMain { view.resizeMode } == AspectRatioFrameLayout.RESIZE_MODE_ZOOM
        }
        press(KeyEvent.KEYCODE_BACK)
        waitFor("Back did not close the picture choices") { onMain { activity.hasWindowFocus() } }

        onMain { view.showController() }
        press(KeyEvent.KEYCODE_BACK)
        waitFor("Back did not hide the controls") { onMain { controls.visibility != View.VISIBLE } }
        press(KeyEvent.KEYCODE_BACK)
        waitFor("Back did not leave playback") { activity.isFinishing || activity.isDestroyed }
        assertEquals(null, onMain { playback() })
    }

    @Test
    fun pictureAndSoundOptionsWorkFromTheRemote() {
        val activity = start()
        val view = onMain { playerView(activity) }
        onMain { view.showController() }
        val picture = onMain { pictureStore.get(PlayerStore) as PlayerPicture }
        chooseFromMenu(view, "Picture")
        waitForEntry("Brightness · 100%")
        press(KeyEvent.KEYCODE_DPAD_DOWN)
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        waitForEntry("105%")
        press(KeyEvent.KEYCODE_DPAD_DOWN)
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        waitFor("Brightness did not change from the remote") {
            onMain { picture.level(PictureAdjustment.Brightness) } == 105
        }
        waitForEntry("Reset picture")
        press(KeyEvent.KEYCODE_BACK)
        waitFor("Back did not close the picture choices") { onMain { activity.hasWindowFocus() } }

        val sound = onMain { soundStore.get(PlayerStore) as PlayerSound }
        chooseFromMenu(view, "Sound")
        waitForEntry("Volume boost · Off")
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        waitForEntry("150%")
        press(KeyEvent.KEYCODE_DPAD_DOWN)
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        waitFor("Volume boost did not change from the remote") { onMain { sound.boost } == 150 }
        waitForEntry("Night mode · Off")
        press(KeyEvent.KEYCODE_DPAD_DOWN)
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        waitFor("Night mode did not turn on from the remote") { onMain { sound.night } }
        waitForEntry("Night mode · On")
        press(KeyEvent.KEYCODE_DPAD_DOWN)
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        waitFor("Night mode did not turn off from the remote") { onMain { !sound.night } }
        waitForEntry("Night mode · Off")
        press(KeyEvent.KEYCODE_BACK)
        waitFor("Back did not close the sound choices") { onMain { activity.hasWindowFocus() } }
    }

    private fun chooseFromMenu(view: PlayerView, label: String) {
        onMain {
            view.showController()
            control(view, "More options").performClick()
        }
        waitForEntry(label)
        val visited = mutableSetOf<String?>()
        while (selectedEntry() != label) {
            assertTrue("The remote could not reach $label: $visited", visited.add(selectedEntry()))
            press(KeyEvent.KEYCODE_DPAD_DOWN)
        }
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        waitFor("$label did not open") {
            instrumentation.uiAutomation.rootInActiveWindow
                ?.findAccessibilityNodeInfosByText("Stream info")
                .isNullOrEmpty() || label == "Stream info"
        }
    }

    private fun selectedEntry(): String? {
        fun find(node: AccessibilityNodeInfo): String? =
            if (node.isSelected) node.text?.toString()
            else (0 until node.childCount).firstNotNullOfOrNull { node.getChild(it)?.let(::find) }
        instrumentation.waitForIdleSync()
        return instrumentation.uiAutomation.rootInActiveWindow?.let(::find)
    }

    private fun waitForEntry(text: String) {
        waitFor("\"$text\" did not appear in the focused window") {
            instrumentation.uiAutomation.rootInActiveWindow
                ?.findAccessibilityNodeInfosByText(text)
                ?.isNotEmpty() == true
        }
        waitFor("The remote had no selection beside \"$text\"") { selectedEntry() != null }
    }

    private fun start(): PlaybackActivity {
        instrumentation.setInTouchMode(false)
        instrumentation.runOnMainSync {
            engine =
                ExoPlayer.Builder(instrumentation.targetContext).setSeekForwardIncrementMs(SEEK_STEP_MS)
                    .setSeekBackIncrementMs(SEEK_STEP_MS).build().apply {
                        setMediaSource(SilenceMediaSource(DURATION_US))
                        seekTo(START_MS)
                        prepare()
                        playWhenReady = true
                    }
            store.set(PlayerStore, engine)
            soundStore.set(PlayerStore, PlayerSound(instrumentation.targetContext, engine!!))
            pictureStore.set(PlayerStore, PlayerPicture(instrumentation.targetContext, engine!!))
        }
        instrumentation.targetContext.startActivity(
            Intent(instrumentation.targetContext, PlaybackActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
        waitFor("Playback did not open") { onMain { playback() } != null }
        waitFor("Duration was not known") { onMain { engine!!.duration } > 0 }
        return onMain { playback()!! }
    }

    private fun playback() =
        ActivityLifecycleMonitorRegistry.getInstance()
            .getActivitiesInStage(Stage.RESUMED)
            .filterIsInstance<PlaybackActivity>()
            .firstOrNull()

    private fun playerView(activity: PlaybackActivity): PlayerView {
        fun find(view: View): PlayerView? =
            view as? PlayerView
                ?: (view as? ViewGroup)?.let { group ->
                    (0 until group.childCount).firstNotNullOfOrNull { find(group.getChildAt(it)) }
                }
        return requireNotNull(find(activity.window.decorView))
    }

    private fun control(view: View, label: String): View {
        fun find(current: View): List<View> =
            listOfNotNull(current.takeIf { it.contentDescription == label }) +
                ((current as? ViewGroup)?.let { group ->
                    (0 until group.childCount).flatMap { find(group.getChildAt(it)) }
                } ?: emptyList())
        return find(view).single()
    }

    private fun press(keyCode: Int) = instrumentation.sendKeyDownUpSync(keyCode)

    private fun position() = onMain { engine!!.currentPosition }

    private fun <T> onMain(block: () -> T): T {
        var result: Result<T>? = null
        instrumentation.runOnMainSync { result = runCatching(block) }
        return result!!.getOrThrow()
    }

    private fun waitFor(message: String, condition: () -> Boolean) {
        val until = SystemClock.elapsedRealtime() + 5000
        while (!condition()) {
            assertTrue("$message (position ${position()})", SystemClock.elapsedRealtime() < until)
            SystemClock.sleep(100)
        }
    }

    private companion object {
        const val DURATION_US = 120_000_000L
        const val START_MS = 30_000L
    }
}
