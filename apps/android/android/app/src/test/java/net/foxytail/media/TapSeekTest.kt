package net.foxytail.media

import org.junit.Assert.*
import org.junit.Test

class TapSeekTest {
    private val seek = TapSeek(10_000, 700)

    @Test
    fun quickTapsOnOneSideAddUp() {
        assertEquals(10_000, seek.tap(true, 1_000))
        assertTrue(seek.chained(1_500))
        assertEquals(20_000, seek.tap(true, 1_500))
        assertEquals(30_000, seek.tap(true, 2_000))
    }

    @Test
    fun changingTheSideOrWaitingStartsAgain() {
        seek.tap(true, 1_000)
        assertEquals(-10_000, seek.tap(false, 1_300))
        assertEquals(-20_000, seek.tap(false, 1_600))
        assertFalse(seek.chained(2_300))
        assertEquals(-10_000, seek.tap(false, 2_300))
    }
}
