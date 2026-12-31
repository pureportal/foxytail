package net.foxytail.media.ambient

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

class AmbientMonitorTest {
    private val mixer = AmbientMixer(AmbientTarget("a", "A", "host", false, FloatArray(4)))

    private fun frame(shownAt: Long, readAt: Long) = AmbientFrame(1, 1, IntArray(1), shownAt * MS, 0, readAt * MS)

    @Before fun start() = AmbientMonitor.watch(true)

    @After fun stop() = AmbientMonitor.watch(false)

    @Test
    fun statsCoverTheLastSecond() {
        AmbientMonitor.timed(frame(0, 2), 5 * MS)
        for (start in listOf(1100L, 1200L, 1300L)) AmbientMonitor.timed(frame(start, start + 6), (start + 8) * MS)
        AmbientMonitor.sent("a", mixer, 1300 * MS)
        val stats = AmbientMonitor.stats(1400 * MS)
        assertEquals(3, stats.captured)
        assertEquals(1, stats.sent)
        assertEquals(8f, stats.latencyMs)
        assertEquals(2f, stats.colorsMs)
        assertEquals(4, stats.history.size)
    }

    @Test
    fun picturesSentBeforeTheyAreShownHaveNoDelay() {
        AmbientMonitor.timed(frame(50, 10), 12 * MS)
        assertEquals(0f, AmbientMonitor.stats(12 * MS).latencyMs)
    }

    @Test
    fun aFlashIsTimedUntilItsColorsAreSent() {
        AmbientMonitor.shown(true, 100 * MS)
        AmbientMonitor.sent("a", mixer, 110 * MS)
        assertNull(AmbientMonitor.stats(110 * MS).flashMs)
        AmbientMonitor.seen(255f)
        AmbientMonitor.sent("a", mixer, 125 * MS)
        assertEquals(25f, AmbientMonitor.stats(125 * MS).flashMs)
        AmbientMonitor.shown(false, 200 * MS)
        AmbientMonitor.seen(0f)
        AmbientMonitor.sent("a", mixer, 235 * MS)
        assertEquals(35f, AmbientMonitor.stats(235 * MS).flashMs)
    }

    private companion object {
        const val MS = 1_000_000L
    }
}
