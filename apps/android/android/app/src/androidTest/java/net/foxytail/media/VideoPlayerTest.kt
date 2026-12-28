package net.foxytail.media

import android.content.pm.PackageManager
import android.graphics.Rect
import android.os.SystemClock
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.ui.PlayerView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import java.util.regex.Pattern
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeFalse
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
class VideoPlayerTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val device = UiDevice.getInstance(instrumentation)
    private val television =
        instrumentation.targetContext.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)

    @After
    fun stop() = instrumentation.runOnMainSync { PlayerStore.stop() }

    @Test
    fun seekingShowsThePicture() = recorded("player-seek-preview") {
        openSeries()
        playNext()
        repeatVideo()
        val picture = onMain { seekPicture() }
        waitFor("The controls did not disappear") {
            onMain {
                val player = view(playback()!!)
                player.hideController()
                !player.findViewById<View>(androidx.media3.ui.R.id.exo_controller).isShown
            }
        }
        var forward = true
        waitFor("No picture appeared while seeking", 60_000) {
            instrumentation.sendKeyDownUpSync(
                if (forward) KeyEvent.KEYCODE_DPAD_RIGHT else KeyEvent.KEYCODE_DPAD_LEFT
            )
            forward = !forward
            onMain {
                if (picture.isShown) assertFalse("The skip button covers the picture", skipButton().isShown)
                picture.isShown && picture.drawable != null
            }
        }
        acquisitionDiagnostics("player-seek-preview")
        val screen = Rect(0, 0, device.displayWidth, device.displayHeight)
        val bounds = onMain { Rect().also(picture::getGlobalVisibleRect) }
        assertTrue("The picture left the screen: $bounds", screen.contains(bounds) && bounds.height() > 100)
        waitFor("The picture stayed after seeking") { onMain { !picture.isShown } }
    }

    @Test
    fun unattendedEpisodesWaitForAnAnswer() = recorded("player-still-watching") {
        openSeries()
        playNext()
        val first = onMain { PlayerStore.video!!.source.itemId }
        finishUnattended()
        waitFor("The question did not appear", 60_000) { device.hasObject(By.text("Still watching?")) }
        acquisitionDiagnostics("player-still-watching")
        press("Keep watching")
        waitFor("The next episode did not start", 60_000) {
            onMain { PlayerStore.video.let { it != null && it.source.itemId != first && it.controls.isPlaying } }
        }
        onMain { PlayerStore.video!!.advance(-1) }
        waitFor("The first episode did not return", 60_000) {
            onMain { PlayerStore.video.let { it != null && !it.busy && it.source.itemId == first && it.controls.isPlaying } }
        }
        finishUnattended()
        press("Stop")
        waitFor("Playback did not stop") { onMain { PlayerStore.video == null && playback() == null } }
    }

    @Test
    fun leavingThePlayerKeepsTheVideoInAWindow() = recorded("player-window") {
        assumeFalse(television)
        openSeries()
        playNext()
        repeatVideo()
        float()
        acquisitionDiagnostics("player-window")
        controlWindow("expand_button")
        waitFor("The window did not fill the screen again") {
            onMain { playback()?.let { !it.isInPictureInPictureMode && view(it).useController } == true }
        }
        waitFor("Expanding interrupted playback", 60_000) { onMain { PlayerStore.player!!.isPlaying } }

        float()
        val floating = onMain { PlayerStore.video!!.id }
        openSeries()
        playNext()
        assertNotEquals(floating, onMain { PlayerStore.video!!.id })
        assertTrue("A new video opened in the window", onMain { !playback()!!.isInPictureInPictureMode })

        repeatVideo()
        float()
        controlWindow("dismiss")
        waitFor("Closing the window left the video playing") { onMain { PlayerStore.player == null } }
        assertNull(onMain { PlayerStore.video })
    }

    @Test
    fun aPhoneControlsTheVideo() = recorded("player-phone-remote") {
        assumeTrue(television)
        openSeries()
        playNext()
        repeatVideo()
        waitFor("The phone did not stop the video", 240_000) {
            onMain { PlayerStore.video == null && playback() == null }
        }
    }

    @Test
    fun aVideoMovesFromTheTelevision() = recorded("player-from-television") {
        assumeFalse(television)
        openAcquisitionClient()
        acquisitionControl("Play on TV")
        acquisitionControl("Living room · Synthetic Movie")
        acquisitionControl("Pause")
        assertTrue("The television did not pause", device.wait(Until.hasObject(By.desc("Play")), 20_000))
        acquisitionDiagnostics("player-from-television")
        acquisitionControl("Continue on this device")
        waitFor("The video did not continue here", 90_000) {
            onMain { playback() != null && PlayerStore.video.let { it != null && it.controls.currentPosition >= 4000 } }
        }
    }

    private fun UiAutomatorTestScope.openSeries() {
        openAcquisitionClient()
        if (device.hasObject(By.desc("Play next"))) return
        acquisitionControl("Series")
        val series =
            requireNotNull(device.wait(Until.findObject(By.descStartsWith("Synthetic Series, ")), 30_000)) {
                "The test series was not listed"
            }
        activateNativeControl(revealNativeControl(series.contentDescription))
    }

    private fun UiAutomatorTestScope.playNext() {
        val previous = onMain { PlayerStore.video }
        activateNativeControl(revealNativeControl("Play next"))
        waitFor("The episode did not start", 90_000) {
            onMain {
                playback() != null &&
                    PlayerStore.video.let { it != null && it !== previous && it.controls.isPlaying }
            }
        }
        onMain { disable(C.TRACK_TYPE_AUDIO) }
    }

    private fun disable(trackType: Int) {
        val player = PlayerStore.player!!
        player.trackSelectionParameters =
            player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(trackType, true).build()
    }

    private fun finishUnattended() = onMain {
        val video = PlayerStore.video!!
        val watching = VideoController::class.java.field("watching").get(video)!!
        watching.javaClass.field("episodes").setInt(watching, 2)
        watching.javaClass.field("lastInput").setLong(watching, SystemClock.elapsedRealtime() - UNATTENDED_MS)
        disable(C.TRACK_TYPE_VIDEO)
        video.controls.seekTo((video.source.duration * 1000).toLong() - 500)
    }

    private fun press(label: String) {
        val named = By.text(Pattern.compile(label, Pattern.CASE_INSENSITIVE)).clickable(true)
        val button =
            requireNotNull(device.wait(Until.findObject(named), 60_000)) { "\"$label\" was not offered" }
        assertTrue(onMain { PlayerStore.video!!.controls.playbackState == Player.STATE_ENDED })
        if (!television) return button.click()
        waitFor("The remote could not reach \"$label\"") {
            device.hasObject(By.copy(named).focused(true)) || !device.pressDPadLeft()
        }
        device.pressDPadCenter()
    }

    private fun repeatVideo() = onMain { PlayerStore.player!!.repeatMode = Player.REPEAT_MODE_ONE }

    private fun float() {
        device.pressHome()
        waitFor("The video did not continue in a window") {
            onMain { floating() != null && PlayerStore.player!!.playWhenReady }
        }
        device.waitForIdle()
    }

    private fun controlWindow(control: String) {
        val button = By.res("com.android.systemui", control)
        waitFor("The window offered no $control", 20_000) {
            val location = IntArray(2)
            val activity = onMain { floating()!!.also { it.window.decorView.getLocationOnScreen(location) } }
            device.click(
                location[0] + activity.window.decorView.width / 2,
                location[1] + activity.window.decorView.height / 2,
            )
            device.wait(Until.hasObject(button), 2000)
        }
        device.findObject(button).click()
    }

    private fun seekPicture(): ImageView {
        val preview = PlaybackActivity::class.java.field("seekPreview").get(playback()!!) as VideoSeekPreview
        return (preview.view as ViewGroup).getChildAt(0) as ImageView
    }

    private fun skipButton() =
        (PlaybackActivity::class.java.field("skip").get(playback()!!) as VideoSkipButton).button

    private fun view(activity: PlaybackActivity) =
        PlaybackActivity::class.java.field("view").get(activity) as PlayerView

    private fun Class<*>.field(name: String) = getDeclaredField(name).apply { isAccessible = true }

    private fun playback() = activity(Stage.RESUMED)

    private fun floating() =
        (activity(Stage.PAUSED) ?: activity(Stage.RESUMED))?.takeIf { it.isInPictureInPictureMode }

    private fun activity(stage: Stage) =
        ActivityLifecycleMonitorRegistry.getInstance()
            .getActivitiesInStage(stage)
            .filterIsInstance<PlaybackActivity>()
            .firstOrNull()

    private fun <T> onMain(block: () -> T): T {
        var result: Result<T>? = null
        instrumentation.runOnMainSync { result = runCatching(block) }
        return result!!.getOrThrow()
    }

    private fun waitFor(message: String, timeout: Long = 15_000, condition: () -> Boolean) {
        val until = SystemClock.elapsedRealtime() + timeout
        while (!condition()) {
            assertTrue("$message (${playbackState()})", SystemClock.elapsedRealtime() < until)
            SystemClock.sleep(100)
        }
    }

    private fun playbackState() = onMain {
        PlayerStore.player?.let {
            "state ${it.playbackState}, playing ${it.isPlaying}, ${it.currentPosition} of ${it.duration} ms"
        } ?: "no player"
    }

    private companion object {
        const val UNATTENDED_MS = 2 * 60 * 60_000L
    }
}
