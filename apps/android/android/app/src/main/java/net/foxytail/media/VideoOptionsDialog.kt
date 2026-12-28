package net.foxytail.media

import android.app.Activity
import android.app.AlertDialog
import android.widget.Toast
import androidx.media3.common.Player
import java.io.IOException

private val playbackSpeeds = listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f)

internal class VideoOptionsDialog(private val activity: Activity) {
    private var dialog: AlertDialog? = null

    fun close() {
        dialog?.dismiss()
        dialog = null
    }

    fun sound() {
        val current = PlayerStore.sound ?: return
        close()
        val boostEntry =
            "${activity.getString(R.string.playback_volume_boost)} · ${boostLabel(current.boost)}" to
                { boost(current) }
        val nightEntry =
            "${activity.getString(R.string.playback_night_mode)} · ${if (current.night) "On" else "Off"}" to
                {
                    save { current.changeNight(!current.night) }
                    sound()
                }
        val entries =
            listOfNotNull(
                boostEntry.takeIf { current.boostAvailable },
                nightEntry.takeIf { current.nightAvailable },
            )
        if (entries.isEmpty()) return
        dialog =
            AlertDialog.Builder(activity)
                .setTitle(R.string.playback_sound)
                .setItems(entries.map { it.first }.toTypedArray()) { _, which ->
                    dialog = null
                    entries[which].second()
                }
                .setNegativeButton("Close", null)
                .create()
                .also { shown ->
                    shown.show()
                    shown.listView.setSelection(0)
                    shown.listView.requestFocus()
                }
    }

    private fun boost(player: PlayerSound) {
        val current = volumeBoosts.indexOf(player.boost)
        dialog =
            AlertDialog.Builder(activity)
                .setTitle(R.string.playback_volume_boost)
                .setSingleChoiceItems(
                    volumeBoosts.map(::boostLabel).toTypedArray(),
                    current,
                ) { _, which ->
                    save { player.changeBoost(volumeBoosts[which]) }
                    sound()
                }
                .setNegativeButton("Cancel", null)
                .create()
                .also { shown ->
                    shown.show()
                    shown.listView.setSelection(current)
                    shown.listView.requestFocus()
                }
    }

    fun speed(player: Player) {
        close()
        val current = playbackSpeeds.indexOf(player.playbackParameters.speed)
        dialog =
            AlertDialog.Builder(activity)
                .setTitle(R.string.playback_speed)
                .setSingleChoiceItems(
                    playbackSpeeds.map { "${if (it % 1f == 0f) it.toInt() else it}×" }.toTypedArray(),
                    current,
                ) { _, which ->
                    PlayerStore.changeSpeed(playbackSpeeds[which])
                    close()
                }
                .setNegativeButton("Cancel", null)
                .create()
                .also { shown ->
                    shown.show()
                    shown.listView.setSelection(current.coerceAtLeast(0))
                    shown.listView.requestFocus()
                }
    }

    fun playback(video: VideoController) {
        close()
        val options = playbackOptions(video)
        if (options.isEmpty()) return
        dialog =
            AlertDialog.Builder(activity)
                .setTitle(R.string.playback_options)
                .setMultiChoiceItems(
                    options.map { it.label }.toTypedArray(),
                    options.map { it.enabled(video.preferences) }.toBooleanArray(),
                ) { _, which, checked ->
                    if (!video.closed)
                        save {
                            video.changePreferences(
                                activity,
                                options[which].change(video.preferences, checked),
                            )
                        }
                }
                .setPositiveButton("Done", null)
                .create()
                .also { shown ->
                    shown.show()
                    shown.listView.setSelection(0)
                    shown.listView.requestFocus()
                }
    }

    fun hasPlaybackOptions(video: VideoController) = playbackOptions(video).isNotEmpty()

    private fun playbackOptions(video: VideoController) =
        listOfNotNull(
            PlaybackOption(
                    activity.getString(R.string.playback_autoplay_next),
                    { it.autoplayNext },
                    { preferences, value -> preferences.copy(autoplayNext = value) },
                )
                .takeIf { video.queued },
            PlaybackOption(
                    activity.getString(R.string.playback_skip_intros),
                    { it.skipIntros },
                    { preferences, value -> preferences.copy(skipIntros = value) },
                )
                .takeIf { video.source.segments.any { it.kind != SegmentKind.CREDITS } },
        )

    private fun boostLabel(value: Int) = if (value == 100) "Off" else "$value%"

    private fun save(change: () -> Unit) {
        try {
            change()
        } catch (_: IOException) {
            Toast.makeText(activity, "Settings could not be saved. Try again.", Toast.LENGTH_LONG)
                .show()
        } catch (_: SoundUnavailable) {
            Toast.makeText(activity, "Not available on this device.", Toast.LENGTH_LONG).show()
        }
    }

    private class PlaybackOption(
        val label: String,
        val enabled: (PlaybackPreferences) -> Boolean,
        val change: (PlaybackPreferences, Boolean) -> PlaybackPreferences,
    )
}
