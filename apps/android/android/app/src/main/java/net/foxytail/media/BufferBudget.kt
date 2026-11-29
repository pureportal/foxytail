package net.foxytail.media

import android.app.ActivityManager
import android.content.Context
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.upstream.DefaultAllocator

@androidx.annotation.OptIn(UnstableApi::class)
internal class BufferBudget
private constructor(
    val control: DefaultLoadControl,
    private val allocator: DefaultAllocator,
    private val targetBytes: Int,
    private val keepsBehind: Boolean,
) {
    fun exhausted(): Boolean =
        keepsBehind && allocator.totalBytesAllocated >= targetBytes - targetBytes / 10

    companion object {
        fun create(context: Context, preferences: PlaybackPreferences?): BufferBudget {
            val heapBytes =
                context.getSystemService(ActivityManager::class.java).memoryClass * 1024 * 1024
            val defaultBytes =
                DefaultLoadControl.DEFAULT_VIDEO_BUFFER_SIZE +
                    DefaultLoadControl.DEFAULT_AUDIO_BUFFER_SIZE +
                    DefaultLoadControl.DEFAULT_TEXT_BUFFER_SIZE
            val targetBytes = minOf(defaultBytes, heapBytes / 3)
            val allocator = DefaultAllocator(true, C.DEFAULT_BUFFER_SEGMENT_SIZE)
            val builder =
                DefaultLoadControl.Builder()
                    .setAllocator(allocator)
                    .setTargetBufferBytes(targetBytes)
            if (preferences != null) {
                val aheadMs = preferences.bufferAhead * 1000
                builder
                    .setBufferDurationsMs(
                        aheadMs,
                        aheadMs,
                        DefaultLoadControl.DEFAULT_BUFFER_FOR_PLAYBACK_MS,
                        DefaultLoadControl.DEFAULT_BUFFER_FOR_PLAYBACK_AFTER_REBUFFER_MS,
                    )
                    .setBackBuffer(preferences.bufferBehind * 1000, false)
            }
            return BufferBudget(
                builder.build(),
                allocator,
                targetBytes,
                (preferences?.bufferBehind ?: 0) > 0,
            )
        }
    }
}
