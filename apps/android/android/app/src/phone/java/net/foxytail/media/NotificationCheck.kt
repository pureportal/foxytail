package net.foxytail.media

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.io.IOException

private const val ATTEMPTS = 3

class NotificationCheck(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
    override fun doWork(): Result = try {
        phoneNotifications(applicationContext).check()
        Result.success()
    } catch (_: IOException) {
        if (runAttemptCount + 1 < ATTEMPTS) Result.retry() else Result.failure()
    }
}
