package net.foxytail.media.ambient

import org.junit.Assert.assertEquals
import org.junit.Test

class SendPaceTest {
    private fun paced(period: Long, refresh: Long = 5) =
        SendPace(refresh).apply { for (picture in 0..20) addPicture(START + picture * period) }

    @Test
    fun glidesKeepTheControllersPaceWithoutPictures() {
        assertEquals(START + 16, SendPace(5).next(START, null))
        assertEquals(START + 35, SendPace(35).next(START, null))
    }

    @Test
    fun theControllerIsReadyWhenTheNextPictureArrives() {
        val last = START + 20 * 17
        assertEquals(last + 17 + 4, paced(17).next(last, null))
    }

    @Test
    fun slowVideoGlidesOnceBetweenPictures() {
        val pace = paced(42)
        val last = START + 20 * 42
        assertEquals(last + 16, pace.next(last, null))
        assertEquals(last + 42 + 4, pace.next(last + 16, null))
    }

    @Test
    fun glidesGoOnWhenPicturesStop() {
        val last = START + 20 * 17
        assertEquals(last + 21 + 16, paced(17).next(last + 21, null))
    }

    @Test
    fun heldPicturesAreSentOnTime() {
        val pace = paced(17)
        assertEquals(START + 9, pace.next(START, START + 9))
        assertEquals(START + 16, pace.next(START, START + 40))
        assertEquals(START + 5, pace.next(START, START + 2))
    }

    private companion object {
        const val START = 10_000L
    }
}
