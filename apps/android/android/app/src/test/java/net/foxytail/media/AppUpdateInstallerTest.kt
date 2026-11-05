package net.foxytail.media

import android.app.Application
import android.content.Context
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class AppUpdateInstallerTest {
    @Test fun stagesOnlyThisPackageAndReplacesAbandonedSessions() {
        val context = RuntimeEnvironment.getApplication()
        val preferences = context.getSharedPreferences("installer-test", Context.MODE_PRIVATE)
        val installer = AppUpdateInstaller(context, preferences)
        val apk = File(context.cacheDir, "test.apk").apply { writeBytes(ByteArray(100)) }
        installer.prepare(apk)
        val first = preferences.getInt("session", -1)
        assertNotEquals(-1, first)
        assertEquals(context.packageName, context.packageManager.packageInstaller.getSessionInfo(first)?.appPackageName)
        installer.prepare(apk)
        val second = preferences.getInt("session", -1)
        assertNotEquals(first, second)
        assertNull(context.packageManager.packageInstaller.getSessionInfo(first))
        installer.abandon()
        assertNull(context.packageManager.packageInstaller.getSessionInfo(second))
        assertEquals(-1, preferences.getInt("session", -1))
    }
}
