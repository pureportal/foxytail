package net.foxytail.media

import android.content.Intent
import androidx.media3.common.Player
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
class PlaybackService : MediaSessionService() {
    private var session: MediaSession? = null
    private var engine: Player? = null

    private fun bind() {
        val player = PlayerStore.player
        if (player == null || PlayerStore.sensitive) {
            session?.release()
            session = null
            stopSelf()
            return
        }
        if (engine === player && session != null) return
        session?.release()
        engine = player
        val controls = PlayerStore.music?.controls ?: PlayerStore.video?.controls ?: player
        session =
            MediaSession.Builder(this, controls)
                .setCallback(PlaybackSessionCallback())
                .build()
        addSession(requireNotNull(session))
    }

    override fun onCreate() {
        super.onCreate()
        bind()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        bind()
        return super.onStartCommand(intent, flags, startId)
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? =
        if (PlayerStore.sensitive) null else session

    override fun onDestroy() {
        val player = engine
        engine = null
        session?.release()
        session = null
        if (player != null && PlayerStore.player === player) PlayerStore.stop()
        super.onDestroy()
    }
}
