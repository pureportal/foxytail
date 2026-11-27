package net.foxytail.media

import android.app.Application
import androidx.media3.common.MimeTypes
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class TranscriptLinesTest {
    @Test
    fun subtitleFilesBecomeTimedLinesOnThePlaybackTimeline() {
        val srt = "1\n00:00:02,000 --> 00:00:03,000\nHello\nthere\n\n2\n00:01:05,500 --> 00:01:07,000\nAgain\n"
        val lines = transcriptLines(srt.toByteArray(), MimeTypes.APPLICATION_SUBRIP, 10_000)
        assertEquals(listOf(12_000L, 75_500L), lines.map { it.startMs })
        assertEquals(listOf("Hello there", "Again"), lines.map { it.text })
        assertEquals("1:15  Again", lines[1].toString())
        val vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nFirst line\n"
        assertEquals(listOf("First line"), transcriptLines(vtt.toByteArray(), MimeTypes.TEXT_VTT, 0).map { it.text })
    }
}
