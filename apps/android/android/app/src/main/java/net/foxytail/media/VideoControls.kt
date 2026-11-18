package net.foxytail.media

import androidx.media3.common.C
import androidx.media3.common.ForwardingSimpleBasePlayer
import androidx.media3.common.Player
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture

internal class VideoTimeline(val startMs: Long, val durationMs: Long)

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class VideoControls(
    player: Player,
    private val enabled: () -> Boolean,
    private val queue: () -> VideoQueueState?,
    private val jump: (Int) -> Unit,
    private val timeline: () -> VideoTimeline?,
    private val seek: (Long) -> ListenableFuture<*>,
) : ForwardingSimpleBasePlayer(player) {
    override fun getState(): State {
        val state = withTimeline(super.getState())
        if (!enabled())
            return state.buildUpon().setAvailableCommands(Player.Commands.Builder().build()).build()
        val commands =
            state.availableCommands
                .buildUpon()
                .remove(Player.COMMAND_SET_TRACK_SELECTION_PARAMETERS)
                .remove(Player.COMMAND_CHANGE_MEDIA_ITEMS)
                .remove(Player.COMMAND_SET_MEDIA_ITEM)
                .remove(Player.COMMAND_SET_REPEAT_MODE)
                .remove(Player.COMMAND_SET_SHUFFLE_MODE)
                .remove(Player.COMMAND_SEEK_TO_MEDIA_ITEM)
                .remove(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
                .remove(Player.COMMAND_SEEK_TO_NEXT)
                .remove(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
                .remove(Player.COMMAND_SEEK_TO_PREVIOUS)
        val current = queue()
        if (current != null && current.position + 1 < current.total)
            commands.add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM).add(Player.COMMAND_SEEK_TO_NEXT)
        if (current != null && current.position > 0)
            commands
                .add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
                .add(Player.COMMAND_SEEK_TO_PREVIOUS)
        return state.buildUpon().setAvailableCommands(commands.build()).build()
    }

    private fun withTimeline(state: State): State {
        val shown = timeline() ?: return state
        val playlist = state.playlist
        if (playlist.size != 1) return state
        val item =
            playlist[0]
                .buildUpon()
                .setLiveConfiguration(null)
                .setPresentationStartTimeMs(C.TIME_UNSET)
                .setWindowStartTimeMs(C.TIME_UNSET)
                .setElapsedRealtimeEpochOffsetMs(C.TIME_UNSET)
                .setIsDynamic(false)
                .setIsSeekable(true)
                .setDefaultPositionUs(0)
                .setPositionInFirstPeriodUs(0)
                .setDurationUs(shown.durationMs * 1000)
                .setPeriods(ImmutableList.of())
                .build()
        val position = state.contentPositionMsSupplier
        val buffered = state.contentBufferedPositionMsSupplier
        val builder =
            state
                .buildUpon()
                .setPlaylist(ImmutableList.of(item))
                .setCurrentMediaItemIndex(0)
                .setContentPositionMs { shown.startMs + position.get() }
                .setContentBufferedPositionMs { shown.startMs + buffered.get() }
        if (state.hasPositionDiscontinuity)
            builder.setPositionDiscontinuity(
                state.positionDiscontinuityReason,
                shown.startMs + state.discontinuityPositionMs,
            )
        return builder.build()
    }

    override fun handleSeek(
        mediaItemIndex: Int,
        positionMs: Long,
        seekCommand: Int,
    ): ListenableFuture<*> {
        when (seekCommand) {
            Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
            Player.COMMAND_SEEK_TO_NEXT -> jump(1)
            Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
            Player.COMMAND_SEEK_TO_PREVIOUS -> jump(-1)
            else ->
                return if (positionMs == C.TIME_UNSET || timeline() == null)
                    super.handleSeek(mediaItemIndex, positionMs, seekCommand)
                else seek(positionMs)
        }
        return Futures.immediateVoidFuture()
    }

    fun refresh() {
        invalidateState()
    }
}
