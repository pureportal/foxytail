package net.foxytail.media

import android.app.Application
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class VideoQueueStateTest {
    private val queue = "af10c167-284e-49c3-9fda-b02f1c8fb36a"
    private val item = "bf10c167-284e-49c3-9fda-b02f1c8fb36a"

    private fun state() =
        JSONObject()
            .put("id", queue)
            .put("revision", 3)
            .put("position", 0)
            .put("total", 4)
            .put("status", "ready")
            .put("current", JSONObject().put("item_id", item))

    @Test
    fun missingEpisodesRemainAQueuePositionWithoutInventingAFile() {
        val value =
            state()
                .put("position", 3)
                .put("status", "blocked")
                .put("current", JSONObject().put("item_id", JSONObject.NULL))
        val parsed = VideoQueueState.parse(value)
        assertEquals(3, parsed.position)
        assertEquals(4, parsed.total)
        assertEquals(VideoQueueStatus.BLOCKED, parsed.status)
        assertNull(parsed.itemId)
        assertThrows(IllegalArgumentException::class.java) {
            VideoQueueState.parse(value.put("status", "ready"))
        }
    }

    @Test
    fun queueResponsesRejectEscapingIdentitiesAndInvalidBounds() {
        for ((key, value) in
            listOf(
                "id" to "../other",
                "revision" to 0,
                "position" to -1,
                "position" to 4,
                "total" to 10001,
            )) {
            assertThrows(IllegalArgumentException::class.java) {
                VideoQueueState.parse(state().put(key, value))
            }
        }
        assertThrows(IllegalArgumentException::class.java) {
            VideoQueueState.parse(
                state().put("current", JSONObject().put("item_id", "$item/other"))
            )
        }
    }

    @Test
    fun completeQueuesMayBeEmptyAndCannotClaimAnInvalidStatus() {
        val complete =
            VideoQueueState.parse(
                state().put("status", "complete").put("total", 0).put("current", JSONObject.NULL)
            )
        assertEquals(VideoQueueStatus.COMPLETE, complete.status)
        assertNull(complete.itemId)
        assertThrows(NoSuchElementException::class.java) {
            VideoQueueState.parse(state().put("status", "unknown"))
        }
    }
}
