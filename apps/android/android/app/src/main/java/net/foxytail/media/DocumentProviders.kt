package net.foxytail.media

import android.content.Intent
import android.content.pm.PackageManager

internal object DocumentProviders {
    private const val TELEVISION_STUBS = "com.android.tv.frameworkpackagestubs"

    fun openIntent(): Intent =
        Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")

    fun available(packageManager: PackageManager) =
        packageManager.queryIntentActivities(openIntent(), PackageManager.MATCH_DEFAULT_ONLY).any {
            it.activityInfo.packageName != TELEVISION_STUBS
        }
}
