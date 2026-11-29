package net.foxytail.media

import android.app.Application
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.analytics.PlayerId
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@androidx.annotation.OptIn(UnstableApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class BufferBudgetTest {
    private fun preferences(bufferBehind: Int) =
        PlaybackPreferences(
            mapOf(
                "movies" to LanguagePreference("en", "", false),
                "series" to LanguagePreference("en", "", false),
                "anime" to LanguagePreference("ja", "en", true),
            ),
            autoplayNext = true,
            skipIntros = false,
            maxQuality = 0,
            subtitleSize = 100,
            subtitlePosition = "bottom",
            subtitleStyle = "outline",
            subtitleColor = "white",
            subtitleFont = "sans-serif",
            bufferAhead = 30,
            bufferBehind = bufferBehind,
        )

    private val defaultBytes =
        DefaultLoadControl.DEFAULT_VIDEO_BUFFER_SIZE +
            DefaultLoadControl.DEFAULT_AUDIO_BUFFER_SIZE +
            DefaultLoadControl.DEFAULT_TEXT_BUFFER_SIZE

    private fun fill(budget: BufferBudget): List<Boolean> {
        val player = PlayerId("buffer-budget")
        budget.control.onPrepared(player)
        val allocator = budget.control.getAllocator(player)
        val states = mutableListOf(budget.exhausted())
        while (allocator.totalBytesAllocated < defaultBytes) {
            allocator.allocate()
            states += budget.exhausted()
        }
        return states
    }

    @Test fun memoryKeptBehindIsReportedOnceTheBufferIsNearlyFull() {
        val states = fill(BufferBudget.create(RuntimeEnvironment.getApplication(), preferences(30)))
        assertFalse(states.first())
        assertTrue(states.last())
        assertTrue(states.dropWhile { !it }.all { it })
    }

    @Test fun aFullBufferIsNotBlamedOnKeepBehindWhenNothingIsKept() {
        val states = fill(BufferBudget.create(RuntimeEnvironment.getApplication(), preferences(0)))
        assertTrue(states.none { it })
    }
}
