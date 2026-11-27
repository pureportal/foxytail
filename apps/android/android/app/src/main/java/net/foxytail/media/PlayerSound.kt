package net.foxytail.media

import android.content.Context
import android.media.audiofx.AudioEffect
import android.media.audiofx.DynamicsProcessing
import android.media.audiofx.LoudnessEnhancer
import android.os.Build
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import kotlin.math.log10
import kotlin.math.roundToInt

internal val volumeBoosts = listOf(100, 150, 200)

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class PlayerSound(context: Context, private val player: ExoPlayer) : Player.Listener {
    private val store = context.getSharedPreferences(STORE, Context.MODE_PRIVATE)
    private var loudness: LoudnessEnhancer? = null
    private var dynamics: AudioEffect? = null

    var boost = store.getInt(BOOST, 100).takeIf { it in volumeBoosts } ?: 100
        private set

    var night = store.getBoolean(NIGHT, false)
        private set

    @get:androidx.annotation.ChecksSdkIntAtLeast(api = Build.VERSION_CODES.P)
    val nightAvailable = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P

    init {
        player.addListener(this)
        attach(player.audioSessionId)
    }

    override fun onAudioSessionIdChanged(audioSessionId: Int) {
        attach(audioSessionId)
    }

    fun changeBoost(value: Int) {
        require(value in volumeBoosts)
        store.commitOrRestore(store.edit().putInt(BOOST, value))
        boost = value
        apply()
    }

    fun changeNight(value: Boolean) {
        require(!value || nightAvailable)
        store.commitOrRestore(store.edit().putBoolean(NIGHT, value))
        night = value
        apply()
    }

    fun release() {
        player.removeListener(this)
        detach()
    }

    private fun attach(session: Int) {
        detach()
        if (session == C.AUDIO_SESSION_ID_UNSET) return
        loudness = LoudnessEnhancer(session)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) dynamics = compressor(session)
        apply()
    }

    private fun apply() {
        loudness?.apply {
            setTargetGain((2000 * log10(boost / 100.0)).roundToInt())
            enabled = boost > 100
        }
        dynamics?.enabled = night
    }

    private fun detach() {
        loudness?.release()
        loudness = null
        dynamics?.release()
        dynamics = null
    }

    @androidx.annotation.RequiresApi(Build.VERSION_CODES.P)
    private fun compressor(session: Int): DynamicsProcessing {
        val config =
            DynamicsProcessing.Config.Builder(
                    DynamicsProcessing.VARIANT_FAVOR_TIME_RESOLUTION,
                    CHANNELS,
                    false,
                    0,
                    true,
                    1,
                    false,
                    0,
                    false,
                )
                .build()
        return DynamicsProcessing(0, session, config).apply {
            setMbcBandAllChannelsTo(
                0,
                DynamicsProcessing.MbcBand(
                    true,
                    MAX_FREQUENCY_HZ,
                    ATTACK_MS,
                    RELEASE_MS,
                    RATIO,
                    THRESHOLD_DB,
                    KNEE_DB,
                    NOISE_GATE_DB,
                    1f,
                    0f,
                    MAKEUP_DB,
                ),
            )
        }
    }

    private companion object {
        const val STORE = "player_sound"
        const val BOOST = "volumeBoost"
        const val NIGHT = "nightMode"
        const val CHANNELS = 8
        const val MAX_FREQUENCY_HZ = 20_000f
        const val ATTACK_MS = 3f
        const val RELEASE_MS = 250f
        const val RATIO = 8f
        const val THRESHOLD_DB = -30f
        const val KNEE_DB = 24f
        const val NOISE_GATE_DB = -90f
        const val MAKEUP_DB = 4.1f
    }
}
