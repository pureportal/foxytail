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

internal class SoundUnavailable : IllegalStateException()

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class PlayerSound(context: Context, private val player: ExoPlayer) : Player.Listener {
    private val store = context.getSharedPreferences(STORE, Context.MODE_PRIVATE)
    private var session = C.AUDIO_SESSION_ID_UNSET
    private var loudness: LoudnessEnhancer? = null
    private var dynamics: AudioEffect? = null

    var boost = store.getInt(BOOST, 100).takeIf { it in volumeBoosts } ?: 100
        private set

    var night = store.getBoolean(NIGHT, false)
        private set

    var boostAvailable = true
        private set

    var nightAvailable = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
        private set

    init {
        player.addListener(this)
        attach(player.audioSessionId)
    }

    override fun onAudioSessionIdChanged(audioSessionId: Int) {
        attach(audioSessionId)
    }

    fun changeBoost(value: Int) {
        require(value in volumeBoosts)
        boost = value
        apply()
        if (!boostAvailable) boost = 100
        store.commitOrRestore(store.edit().putInt(BOOST, boost))
        if (value != boost) throw SoundUnavailable()
    }

    fun changeNight(value: Boolean) {
        require(!value || nightAvailable)
        night = value
        apply()
        if (!nightAvailable) night = false
        store.commitOrRestore(store.edit().putBoolean(NIGHT, night))
        if (value != night) throw SoundUnavailable()
    }

    fun release() {
        player.removeListener(this)
        detach()
    }

    private fun attach(id: Int) {
        detach()
        session = id
        apply()
    }

    private fun apply() {
        if (session == C.AUDIO_SESSION_ID_UNSET) return
        if (boost > 100 && boostAvailable && loudness == null)
            loudness = effect { LoudnessEnhancer(session) }.also { boostAvailable = it != null }
        loudness?.apply {
            setTargetGain((2000 * log10(boost / 100.0)).roundToInt())
            enabled = boost > 100
        }
        if (
            night &&
                nightAvailable &&
                dynamics == null &&
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
        )
            dynamics = effect { compressor(session) }.also { nightAvailable = it != null }
        dynamics?.enabled = night
    }

    private fun <T : AudioEffect> effect(create: () -> T): T? =
        try {
            create()
        } catch (error: RuntimeException) {
            android.util.Log.w("FoxytailMedia", "Audio effect is unavailable", error)
            null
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
                    DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION,
                    CHANNELS,
                    false,
                    1,
                    true,
                    1,
                    false,
                    1,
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
        const val CHANNELS = 2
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
