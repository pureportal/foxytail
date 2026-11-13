package net.foxytail.media

import android.app.Application
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class VideoChaptersTest {
    @Test
    fun introRecapAndCreditsChaptersOfferSkipping() {
        fun chapter(title: String?, end: Double = 60.0) = VideoChapter(0, title, 0.0, end)
        assertEquals("Skip intro", chapter("Opening Theme").skipLabel(1000.0))
        assertEquals("Skip recap", chapter("Previously on").skipLabel(1000.0))
        assertEquals("Skip credits", chapter("End Credits", 900.0).skipLabel(1000.0))
        assertNull(chapter("End Credits", 998.0).skipLabel(1000.0))
        assertNull(chapter("Chapter 4").skipLabel(1000.0))
        assertNull(chapter(null).skipLabel(1000.0))
    }

    @Test
    fun chapterLabelsPreserveTimeAndMaskProtectedTitles() {
        val result =
            videoChapters(
                JSONArray()
                    .put(
                        JSONObject()
                            .put("index", 0)
                            .put("start", 3.25)
                            .put("end", 6.0)
                            .put("title", "Private ending")
                    )
            )
        assertEquals("00:00:03 Private ending", result[0].label(false))
        assertEquals("00:00:03", result[0].label(true))
    }

    @Test
    fun chapterParsingRejectsInvalidOrderingNumbersAndText() {
        for (value in
            listOf(
                JSONObject()
                    .put("index", 1)
                    .put("start", 0)
                    .put("end", 3)
                    .put("title", JSONObject.NULL),
                JSONObject()
                    .put("index", 0)
                    .put("start", "0")
                    .put("end", 3)
                    .put("title", JSONObject.NULL),
                JSONObject()
                    .put("index", 0)
                    .put("start", 3)
                    .put("end", 2)
                    .put("title", JSONObject.NULL),
                JSONObject()
                    .put("index", 0)
                    .put("start", 0)
                    .put("end", 3)
                    .put("title", "Private\u0000title"),
            )) assertThrows(IllegalArgumentException::class.java) {
            videoChapters(JSONArray().put(value))
        }
        assertThrows(IllegalArgumentException::class.java) {
            videoChapters(
                JSONArray()
                    .put(
                        JSONObject()
                            .put("index", 0)
                            .put("start", 0)
                            .put("end", 4)
                            .put("title", JSONObject.NULL)
                    )
                    .put(
                        JSONObject()
                            .put("index", 1)
                            .put("start", 3)
                            .put("end", 6)
                            .put("title", JSONObject.NULL)
                    )
            )
        }
    }
}
