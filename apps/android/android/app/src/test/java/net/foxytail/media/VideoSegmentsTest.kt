package net.foxytail.media

import android.app.Application
import org.json.JSONArray
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class VideoSegmentsTest {
    @Test
    fun segmentsOfferSkippingUnlessTheyEndTheVideo() {
        val segments =
            videoSegments(
                JSONArray(
                    """[{"kind":"recap","start":0,"end":40.5},{"kind":"intro","start":60,"end":150},{"kind":"credits","start":1300,"end":1390}]"""
                )
            )
        assertEquals(
            listOf("Skip recap", "Skip intro", "Skip credits"),
            segments.map { it.skipLabel(1420.0) },
        )
        assertNull(segments[2].skipLabel(1392.0))
    }
}
