package net.foxytail.media

import android.content.Context
import com.facebook.react.ReactPackage

fun distributionPackages(): List<ReactPackage> = emptyList()

internal fun distributionSelfUpdater(context: Context): SelfUpdater? = AppUpdater(context)
