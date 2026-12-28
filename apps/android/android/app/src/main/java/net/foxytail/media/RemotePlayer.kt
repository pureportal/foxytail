package net.foxytail.media

import android.content.Context
import android.media.AudioManager
import androidx.media3.common.C
import androidx.media3.common.Player
import kotlin.math.roundToInt
import org.json.JSONArray
import org.json.JSONObject

internal class RemotePlayer(context: Context) {
    private val audio = context.getSystemService(AudioManager::class.java)

    fun state(): JSONObject? {
        PlayerStore.video?.takeUnless { it.closed }?.let { return video(it) }
        return PlayerStore.music?.let(::music)
    }

    fun control(command: JSONObject) {
        val video = PlayerStore.video?.takeUnless { it.closed }
        val player: Player = video?.controls ?: PlayerStore.music?.controls ?: return
        video?.attended()
        when (command.getString("type")) {
            "pause" -> player.pause()
            "resume" -> if (video?.asksToContinue == true) video.keepWatching() else player.play()
            "next" -> player.seekToNext()
            "previous" -> player.seekToPrevious()
            "seek" -> seek(player, command.getDouble("position"))
            "skip" -> seek(player, seconds(player.currentPosition) + command.getDouble("seconds"))
            "volume" -> changeVolume(command.getInt("level"))
            "audio" -> video?.chooseAudio(command.getString("track").toInt())
            "subtitles" -> video?.let { chooseSubtitles(it, command) }
        }
    }

    private fun video(video: VideoController): JSONObject {
        val source = video.source
        val subtitle = source.tracks.selected(source.selection)
        return state(source.itemId, video.controls)
            .put("duration", source.duration)
            .put("paused", !video.busy && !playing(video.controls))
            .put("queued", video.queued)
            .put("fileId", source.tracks.fileId)
            .put("fingerprint", source.tracks.fingerprint)
            .put("audio", tracks(source.tracks.audio) { it.index == source.selection.audio })
            .put("subtitles", tracks(source.tracks.subtitles) { it === subtitle })
            .put("music", JSONObject.NULL)
    }

    private fun music(music: MusicController): JSONObject? {
        val playing = music.nowPlaying() ?: return null
        return state(playing.itemId, music.controls)
            .put("duration", duration(music.controls))
            .put("paused", !playing(music.controls))
            .put("queued", true)
            .put("fileId", JSONObject.NULL)
            .put("fingerprint", JSONObject.NULL)
            .put("audio", JSONArray())
            .put("subtitles", JSONArray())
            .put(
                "music",
                JSONObject()
                    .put("items", JSONArray(playing.queue.items))
                    .put("position", playing.queue.position),
            )
    }

    private fun state(itemId: String, player: Player) =
        JSONObject()
            .put("itemId", itemId)
            .put("position", seconds(player.currentPosition.coerceAtLeast(0)))
            .put("volume", volume() ?: JSONObject.NULL)
            .put("hasNext", player.isCommandAvailable(Player.COMMAND_SEEK_TO_NEXT))
            .put("hasPrevious", player.isCommandAvailable(Player.COMMAND_SEEK_TO_PREVIOUS))

    private fun playing(player: Player) =
        player.playWhenReady && player.playbackState != Player.STATE_ENDED

    private fun duration(player: Player): Any =
        if (player.duration == C.TIME_UNSET) JSONObject.NULL else seconds(player.duration)

    private fun seconds(millis: Long) = millis / 1000.0

    private fun seek(player: Player, seconds: Double) {
        val target = (seconds * 1000).toLong().coerceAtLeast(0)
        player.seekTo(if (player.duration == C.TIME_UNSET) target else target.coerceAtMost(player.duration))
    }

    private fun tracks(tracks: List<VideoTrack>, selected: (VideoTrack) -> Boolean) =
        JSONArray(
            tracks
                .filter { it.selectable }
                .map {
                    JSONObject()
                        .put("id", trackId(it))
                        .put("label", it.label)
                        .put("selected", selected(it))
                }
        )

    private fun trackId(track: VideoTrack) = track.sidecar ?: track.index.toString()

    private fun chooseSubtitles(video: VideoController, command: JSONObject) {
        val id = if (command.isNull("track")) null else command.getString("track")
        val track = id?.let { video.source.tracks.subtitles.single { track -> trackId(track) == it } }
        video.selectSubtitle(
            video.source.selection.copy(
                subtitle = track?.index,
                sidecar = track?.sidecar,
                offsetMillis = 0,
            )
        )
    }

    private fun volume(): Int? {
        if (audio.isVolumeFixed) return null
        val loudest = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        return (audio.getStreamVolume(AudioManager.STREAM_MUSIC) * 100.0 / loudest).roundToInt()
    }

    private fun changeVolume(level: Int) {
        if (audio.isVolumeFixed) return
        val loudest = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        audio.setStreamVolume(
            AudioManager.STREAM_MUSIC,
            (level * loudest / 100.0).roundToInt(),
            AudioManager.FLAG_SHOW_UI,
        )
    }
}
