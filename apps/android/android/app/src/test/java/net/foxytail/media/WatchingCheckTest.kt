package net.foxytail.media

import org.junit.Assert.*
import org.junit.Test

class WatchingCheckTest {
    private var minutes = 0L
    private val check = WatchingCheck { minutes * 60_000 }

    private fun watch(length: Long): Boolean {
        minutes += length
        return check.episodeEnded()
    }

    @Test
    fun severalLongEpisodesWithoutInputNeedAnAnswer() {
        assertEquals(listOf(false, false, true), List(3) { watch(50) })
        check.attended()
        assertFalse(watch(50))
    }

    @Test
    fun shortEpisodesKeepPlayingUntilEnoughTimeHasPassed() {
        assertEquals(listOf(false, false, false, true), List(4) { watch(24) })
    }

    @Test
    fun inputStartsTheCountAgain() {
        watch(50)
        watch(50)
        check.attended()
        assertEquals(listOf(false, false, true), List(3) { watch(50) })
    }
}
