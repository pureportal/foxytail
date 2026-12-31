package net.foxytail.media.ambient

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AmbientMixerTest {
    private val bounds = ContentBounds()

    private fun target(rgbw: Boolean = false) =
        AmbientTarget("a", "A", "host", rgbw, floatArrayOf(0f, 0f, 0.5f, 1f, 0.5f, 0f, 0.5f, 1f))

    private fun config(smoothing: Float) = AmbientConfig(true, false, 1f, smoothing, 0, false, emptyList())

    private fun halves(left: Int, right: Int) =
        AmbientFrame(WIDTH, HEIGHT, IntArray(WIDTH * HEIGHT) { if (it % WIDTH < WIDTH / 2) left else right }, 0, 0, 0)

    private fun ByteArray.levels() = map { it.toInt() and 0xFF }

    @Test
    fun everyLedTakesTheColorOfItsZone() {
        val mixer = AmbientMixer(target())
        mixer.aim(halves(0xFF0000, 0x0000FF), bounds, 0, 0)
        assertEquals(listOf(255, 0, 0, 0, 0, 255), mixer.step(0, 0f, config(0f)).levels())
        assertTrue(mixer.settled)
    }

    @Test
    fun whiteLedsTakeOverTheCommonShare() {
        val mixer = AmbientMixer(target(rgbw = true))
        mixer.aim(halves(0xFFFFFF, 0xFF0000), bounds, 0, 0)
        assertEquals(listOf(0, 0, 0, 255, 255, 0, 0, 0), mixer.step(0, 0f, config(0f)).levels())
    }

    @Test
    fun sceneChangesAreFollowedAtOnceAndSmallChangesGently() {
        val cut = AmbientMixer(target())
        cut.aim(halves(0xFFFFFF, 0xFFFFFF), bounds, 0, 0)
        assertTrue(cut.step(12, 0.012f, config(0.06f)).levels().first() > 245)

        val drift = AmbientMixer(target())
        drift.aim(halves(0x808080, 0x808080), bounds, 0, 0)
        drift.step(0, 0f, config(0f))
        drift.aim(halves(0x888888, 0x888888), bounds, 0, 0)
        drift.step(12, 0.012f, config(0.06f))
        assertFalse(drift.settled)
    }

    @Test
    fun picturesWaitUntilTheyAreShown() {
        val mixer = AmbientMixer(target())
        mixer.aim(halves(0xFFFFFF, 0xFFFFFF), bounds, 0, 40)
        assertEquals(0, mixer.step(39, 0.012f, config(0f)).levels().max())
        assertFalse(mixer.settled)
        assertEquals(255, mixer.step(40, 0.012f, config(0f)).levels().min())
        assertTrue(mixer.settled)
    }

    @Test
    fun thePictureOnTheLedsSetsTheLevel() {
        val mixer = AmbientMixer(target())
        mixer.aim(halves(0xFFFFFF, 0xFFFFFF), bounds, 0, 40)
        assertEquals(40L, mixer.nextDue)
        assertEquals(0f, mixer.level)
        mixer.step(40, 0.012f, config(0f))
        assertEquals(255f, mixer.level)
    }

    @Test
    fun paintingEndsWithTheNewestPicture() {
        val mixer = AmbientMixer(target())
        mixer.aim(halves(0xFFFFFF, 0xFFFFFF), bounds, 0, 40)
        mixer.paint(emptyList())
        assertEquals(255, mixer.step(20, 0.012f, config(0f)).levels().min())
    }

    @Test
    fun paintingLightsOnlyTheGivenLeds() {
        val mixer = AmbientMixer(target())
        assertEquals(listOf(0, 0, 0, 255, 0, 0), mixer.paint(listOf(AmbientRunOfLeds(1, 9, 0xFF0000))).levels())
    }

    private companion object {
        const val WIDTH = 16
        const val HEIGHT = 9
    }
}
