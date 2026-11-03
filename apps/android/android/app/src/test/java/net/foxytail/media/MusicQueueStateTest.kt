package net.foxytail.media

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class, manifest = Config.NONE)
class MusicQueueStateTest {
    private val first = "00000000-0000-0000-0000-000000000001"
    private val second = "00000000-0000-0000-0000-000000000002"

    @Test
    fun validatedQueueRoundTripsAndBoundsPreparation() {
        val queue = MusicQueueState(listOf(first, second), 0, "off", false, 4)
        assertEquals(queue, MusicQueueState.parse(queue.json()))
        assertEquals(1, queue.next(0))
        assertNull(queue.next(1))
        assertEquals(0, queue.copy(repeat = "all").next(1))
        assertEquals(1, queue.copy(repeat = "one").next(0))
    }

    @Test
    fun rejectsUnscopedAndInvalidQueueData() {
        for (value in
            listOf(
                JSONObject()
                    .put("items", org.json.JSONArray(listOf("https://foreign.test/song")))
                    .put("position", 0)
                    .put("repeat_mode", "off")
                    .put("shuffle", false)
                    .put("revision", 0),
                MusicQueueState(listOf(first), 0, "off", false, 0).json().put("position", 1),
                MusicQueueState(listOf(first), 0, "off", false, 0).json().put("revision", -1),
            )) assertThrows(Exception::class.java) { MusicQueueState.parse(value) }
    }
}
