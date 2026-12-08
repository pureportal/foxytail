package net.foxytail.media

import android.content.Context
import com.facebook.react.ReactPackage
import io.pureportal.billing.play.reactnative.PlayBillingPackage

fun distributionPackages(): List<ReactPackage> = listOf(PlayBillingPackage())

internal fun distributionSelfUpdater(context: Context): SelfUpdater? = null
