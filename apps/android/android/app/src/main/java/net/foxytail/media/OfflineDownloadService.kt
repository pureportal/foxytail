package net.foxytail.media

import android.app.Notification
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadManager
import androidx.media3.exoplayer.offline.DownloadService
import androidx.media3.exoplayer.scheduler.PlatformScheduler
import androidx.media3.exoplayer.scheduler.Scheduler

@androidx.annotation.OptIn(UnstableApi::class)
class OfflineDownloadService :
    DownloadService(
        NOTIFICATION_ID,
        DEFAULT_FOREGROUND_NOTIFICATION_UPDATE_INTERVAL,
        OfflineDownloads.CHANNEL,
        R.string.offline_channel,
        0,
    ) {
    companion object {
        private const val NOTIFICATION_ID = 4107
        private const val JOB_ID = 4108
    }

    override fun getDownloadManager(): DownloadManager = OfflineDownloads.get(this).manager

    override fun getScheduler(): Scheduler = PlatformScheduler(this, JOB_ID)

    override fun getForegroundNotification(downloads: MutableList<Download>, notMetRequirements: Int): Notification =
        OfflineDownloads.get(this)
            .notifications
            .buildProgressNotification(this, R.drawable.ic_offline_download, null, null, downloads, notMetRequirements)
}
