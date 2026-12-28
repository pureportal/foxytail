package net.foxytail.media

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import java.io.File
import java.security.MessageDigest
import org.json.JSONObject

internal data class AppUpdate(val version: String, val versionCode: Long, val size: Long, val sha256: String, val path: String) {
    val required get() = versionCode / 1000 > BuildConfig.VERSION_CODE / 1000

    companion object {
        private const val INVALID_RELEASE = "The server returned an invalid update. Check for updates again."
        fun parse(value: JSONObject): AppUpdate {
            val version = value.getString("version")
            require(Regex("(0|[1-9][0-9]*)\\.(0|[1-9][0-9]{0,2})\\.(0|[1-9][0-9]{0,2})").matches(version)) { INVALID_RELEASE }
            val parts = version.split('.').map { it.toLong() }
            val code = Math.addExact(Math.multiplyExact(parts[0], 1_000_000L), parts[1] * 1000 + parts[2])
            require(code in 1..2_100_000_000 && code == value.getLong("version_code")) { INVALID_RELEASE }
            val size = value.getLong("size")
            require(size in 1..512L * 1024 * 1024) { INVALID_RELEASE }
            val hash = value.getString("sha256")
            require(Regex("[0-9a-f]{64}").matches(hash)) { INVALID_RELEASE }
            val path = value.getString("download_path")
            require(path == "/api/v1/app-updates/android/${BuildConfig.FLAVOR}/$version/apk") { INVALID_RELEASE }
            return AppUpdate(version, code, size, hash, path)
        }
    }

    fun verify(context: Context, file: File) {
        require(file.length() == size) { "The update download is incomplete. Check for updates again." }
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val bytes = ByteArray(64 * 1024)
            while (true) {
                val count = input.read(bytes)
                if (count < 0) break
                digest.update(bytes, 0, count)
            }
        }
        require(digest.digest().joinToString("") { "%02x".format(it) } == sha256) { "The update checksum is invalid. Check for updates again." }
        val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
        val installed = context.packageManager.getPackageInfo(context.packageName, flags)
        val archive = context.packageManager.getPackageArchiveInfo(file.path, flags)
            ?: error("The update APK is invalid. Check for updates again.")
        val archiveVersion = if (Build.VERSION.SDK_INT >= 28) archive.longVersionCode else archive.versionCode.toLong()
        val installedVersion = if (Build.VERSION.SDK_INT >= 28) installed.longVersionCode else installed.versionCode.toLong()
        require(archive.packageName == context.packageName && archiveVersion == versionCode && archiveVersion > installedVersion) {
            "This update does not match the installed app. Check for updates again."
        }
        val currentSigners = if (Build.VERSION.SDK_INT >= 28) installed.signingInfo?.apkContentsSigners else installed.signatures
        val newSigners = if (Build.VERSION.SDK_INT >= 28) archive.signingInfo?.apkContentsSigners else archive.signatures
        require(!currentSigners.isNullOrEmpty() && newSigners?.toSet() == currentSigners.toSet()) {
            "The update signing certificate does not match this app. Install a release signed with the original key."
        }
        require((archive.applicationInfo?.minSdkVersion ?: Int.MAX_VALUE) <= Build.VERSION.SDK_INT) {
            "This update requires a newer Android version."
        }
    }
}
