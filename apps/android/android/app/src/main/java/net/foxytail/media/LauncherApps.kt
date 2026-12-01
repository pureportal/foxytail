package net.foxytail.media

import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.Drawable
import android.net.Uri
import android.os.Build
import android.provider.Settings
import java.io.ByteArrayOutputStream
import java.io.File
import java.text.Collator
import org.json.JSONArray
import org.json.JSONObject

class LauncherApps(private val context: Context) {
    private val packages = context.packageManager
    private val imageDirectory = File(context.cacheDir, "launcher")
    private val preferences = context.getSharedPreferences("launcher", Context.MODE_PRIVATE)
    private val described = mutableMapOf<String, DescribedApp>()

    private class DescribedApp(val app: JSONObject, val images: Set<String>)

    fun isDefaultHome(): Boolean {
        val home = packages.resolveActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), PackageManager.MATCH_DEFAULT_ONLY)
        return home?.activityInfo?.packageName == context.packageName
    }

    fun homeRoleIntent(): Intent =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            context.getSystemService(RoleManager::class.java).createRequestRoleIntent(RoleManager.ROLE_HOME)
        } else {
            Intent(Settings.ACTION_HOME_SETTINGS)
        }

    @Synchronized
    fun installed(): JSONArray {
        val activities = linkedMapOf<String, ActivityInfo>()
        for (category in listOf(Intent.CATEGORY_LEANBACK_LAUNCHER, Intent.CATEGORY_LAUNCHER)) {
            packages.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(category), 0)
                .map { it.activityInfo }
                .filter { it.packageName != context.packageName }
                .forEach { activities.putIfAbsent(it.packageName, it) }
        }
        imageDirectory.mkdirs()
        val locale = context.resources.configuration.locales[0]
        val current = activities.values.mapNotNull { activity ->
            val updated = try {
                packages.getPackageInfo(activity.packageName, 0).lastUpdateTime
            } catch (_: PackageManager.NameNotFoundException) {
                return@mapNotNull null
            }
            "${activity.packageName}-$updated-$locale" to activity
        }.toMap()
        described.keys.retainAll(current.keys)
        for ((key, activity) in current) {
            val known = described[key]
            if (known == null || !known.images.all { File(imageDirectory, it).exists() })
                described[key] = describe(activity, key)
        }
        val kept = described.values.flatMap { it.images }.toSet()
        imageDirectory.listFiles()?.filter { it.name !in kept }?.forEach { it.delete() }
        val collator = Collator.getInstance()
        return JSONArray(
            described.values
                .map { it.app }
                .sortedWith { left, right -> collator.compare(left.getString("label"), right.getString("label")) },
        )
    }

    fun launch(packageName: String) {
        val intent = packages.getLeanbackLaunchIntentForPackage(packageName)
            ?: packages.getLaunchIntentForPackage(packageName)
            ?: throw PackageManager.NameNotFoundException(packageName)
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    fun openSystemSettings() {
        context.startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    fun pinned(): String? = preferences.getString("pinned", null)

    fun savePinned(pinned: String): Boolean = preferences.edit().putString("pinned", pinned).commit()

    private fun describe(activity: ActivityInfo, key: String): DescribedApp {
        val images = mutableSetOf<String>()
        val label = activity.loadLabel(packages).toString().trim().ifEmpty { activity.packageName }
        val app = JSONObject()
            .put("package", activity.packageName)
            .put("label", label)
            .put("icon", image("$key-icon.png", 96, 96, images) { activity.loadIcon(packages) } ?: JSONObject.NULL)
            .put("banner", image("$key-banner.png", 320, 180, images) { activity.loadBanner(packages) } ?: JSONObject.NULL)
        return DescribedApp(app, images)
    }

    private fun image(name: String, width: Int, height: Int, kept: MutableSet<String>, drawable: () -> Drawable?): String? {
        val file = File(imageDirectory, name)
        if (!file.exists()) {
            val png = try {
                drawable()?.toPng(width, height)
            } catch (_: Exception) {
                null
            } ?: return null
            val pending = File(imageDirectory, "$name.pending")
            if (!runCatching { pending.writeBytes(png) }.isSuccess || !pending.renameTo(file)) {
                pending.delete()
                return null
            }
        }
        kept += name
        return Uri.fromFile(file).toString()
    }

    private fun Drawable.toPng(width: Int, height: Int): ByteArray {
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        try {
            val scale = minOf(width.toFloat() / intrinsicWidth.coerceAtLeast(1), height.toFloat() / intrinsicHeight.coerceAtLeast(1))
            val drawnWidth = if (intrinsicWidth > 0) (intrinsicWidth * scale).toInt() else width
            val drawnHeight = if (intrinsicHeight > 0) (intrinsicHeight * scale).toInt() else height
            val left = (width - drawnWidth) / 2
            val top = (height - drawnHeight) / 2
            setBounds(left, top, left + drawnWidth, top + drawnHeight)
            draw(Canvas(bitmap))
            return ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
        } finally {
            bitmap.recycle()
        }
    }
}
