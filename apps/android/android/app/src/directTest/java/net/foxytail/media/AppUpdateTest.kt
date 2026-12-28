package net.foxytail.media

import android.app.Application
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.Signature
import android.content.pm.SigningInfo
import java.io.File
import java.security.MessageDigest
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class AppUpdateTest {
    private fun metadata() = JSONObject().put("version", "0.10.1").put("version_code", 10001)
        .put("size", 100).put("sha256", "a".repeat(64))
        .put("download_path", "/api/v1/app-updates/android/${BuildConfig.FLAVOR}/0.10.1/apk")

    @Test
    @Config(sdk = [24, 35])
    fun acceptsTheCurrentVariantWithCanonicalVersionCode() {
        val update = AppUpdate.parse(metadata())
        assertEquals(10001L, update.versionCode)
        assertEquals(100L, update.size)
    }

    @Test fun requiresUpdatesBeyondTheInstalledMinorVersion() {
        val (major, minor) = BuildConfig.VERSION_NAME.split('.').map(String::toInt)
        fun required(version: String, code: Int) = AppUpdate.parse(
            metadata().put("version", version).put("version_code", code)
                .put("download_path", "/api/v1/app-updates/android/${BuildConfig.FLAVOR}/$version/apk")
        ).required
        assertEquals(false, required("$major.$minor.999", major * 1_000_000 + minor * 1000 + 999))
        assertEquals(true, required("$major.${minor + 1}.0", major * 1_000_000 + (minor + 1) * 1000))
    }

    @Test fun rejectsOtherVariantsExternalHostsAndTraversal() {
        val other = if (BuildConfig.FLAVOR == "tv") "phone" else "tv"
        for (path in listOf("/api/v1/app-updates/android/$other/0.10.1/apk", "https://evil.example/update.apk", "/api/v1/app-updates/android/${BuildConfig.FLAVOR}/0.10.1/../apk")) {
            assertThrows(IllegalArgumentException::class.java) { AppUpdate.parse(metadata().put("download_path", path)) }
        }
    }

    @Test fun rejectsAmbiguousVersionsAndUnboundedDownloads() {
        for (version in listOf("0.010.1", "0.10.1-beta", "0.1000.1", "-1.0.0", "1.0")) {
            assertThrows(IllegalArgumentException::class.java) { AppUpdate.parse(metadata().put("version", version)) }
        }
        assertThrows(IllegalArgumentException::class.java) { AppUpdate.parse(metadata().put("version_code", 10002)) }
        for (size in listOf(-1, 0, 513 * 1024 * 1024)) {
            assertThrows(IllegalArgumentException::class.java) { AppUpdate.parse(metadata().put("size", size)) }
        }
        assertThrows(IllegalArgumentException::class.java) { AppUpdate.parse(metadata().put("sha256", "invalid")) }
    }

    @Test fun rejectsTruncatedOrTamperedDownloadsBeforeInstallation() {
        val context = RuntimeEnvironment.getApplication()
        val file = File(context.cacheDir, "invalid.apk")
        file.writeBytes(ByteArray(50))
        assertThrows(IllegalArgumentException::class.java) { AppUpdate.parse(metadata()).verify(context, file) }
        file.writeBytes(ByteArray(100))
        assertThrows(IllegalArgumentException::class.java) { AppUpdate.parse(metadata()).verify(context, file) }
    }

    @Test fun validatesPackageVersionSdkAndSigningCertificate() {
        val context = RuntimeEnvironment.getApplication()
        val file = File(context.cacheDir, "verified.apk").apply { writeBytes(ByteArray(100)) }
        val hash = MessageDigest.getInstance("SHA-256").digest(file.readBytes()).joinToString("") { "%02x".format(it) }
        val update = AppUpdate.parse(metadata().put("sha256", hash))
        val manager = shadowOf(context.packageManager)
        fun info(name: String, code: Long, signer: String, sdk: Int = 24) = PackageInfo().apply {
            packageName = name
            setLongVersionCode(code)
            applicationInfo = ApplicationInfo().apply { packageName = name; minSdkVersion = sdk }
            signingInfo = SigningInfo().also { shadowOf(it).setSignatures(arrayOf(Signature(signer))) }
        }
        manager.installPackage(info(context.packageName, 8000, "aabb"))
        manager.setPackageArchiveInfo(file.path, info(context.packageName, 10001, "aabb"))
        update.verify(context, file)
        for (archive in listOf(
            info("another.package", 10001, "aabb"),
            info(context.packageName, 10001, "ccdd"),
            info(context.packageName, 10000, "aabb"),
            info(context.packageName, 10001, "aabb", 36),
        )) {
            manager.setPackageArchiveInfo(file.path, archive)
            assertThrows(IllegalArgumentException::class.java) { update.verify(context, file) }
        }
        manager.setPackageArchiveInfo(file.path, info(context.packageName, 10001, "aabb"))
        manager.installPackage(info(context.packageName, 10001, "aabb"))
        assertThrows(IllegalArgumentException::class.java) { update.verify(context, file) }
    }
}
