package net.foxytail.media

import android.app.Activity
import android.app.Application
import android.os.Looper
import android.os.SystemClock
import android.view.WindowManager
import java.time.Duration
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import org.robolectric.annotation.LooperMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
@LooperMode(LooperMode.Mode.PAUSED)
class ProtectedScopeTest {
    private val activities = mutableListOf<ActivityController<Activity>>()

    @Before
    fun install() {
        ProtectedScope.close()
        ProtectedScope.install(RuntimeEnvironment.getApplication())
    }

    @After
    fun cleanUp() {
        ProtectedScope.close()
        activities.forEach { it.pause().stop().destroy() }
        shadowOf(Looper.getMainLooper()).idle()
    }

    private fun activity(): ActivityController<Activity> {
        val controller = Robolectric.buildActivity(Activity::class.java).setup()
        activities.add(controller)
        return controller
    }

    @Test
    fun staleClearingCannotUnprotectANewerScreen() {
        val first = activity()
        ProtectedScope.set(true, 10_000, "first", null)
        ProtectedScope.set(true, 10_000, "second", null)
        ProtectedScope.set(false, 0, "first", null)
        assertTrue(ProtectedScope.enabled)
        assertNotEquals(
            0,
            first.get().window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE,
        )
        val second = activity()
        assertNotEquals(
            0,
            second.get().window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE,
        )
        ProtectedScope.set(false, 0, "second", null)
        assertEquals(
            0,
            first.get().window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE,
        )
        assertEquals(
            0,
            second.get().window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE,
        )
    }

    @Test
    fun expiryLocksAtTheRemainingDeadlineAndKeepsTheScreenSecureUntilCleared() {
        val screen = activity()
        var exits = 0
        val start = SystemClock.uptimeMillis()
        var exitAt = 0L
        ProtectedScope.set(
            true,
            1_000,
            "current",
            {
                exits++
                exitAt = SystemClock.uptimeMillis() - start
            },
        )
        assertTrue(ProtectedScope.unlocked)
        shadowOf(Looper.getMainLooper())
            .idleFor(Duration.ofMillis(start + 999 - SystemClock.uptimeMillis()))
        assertEquals(0, exits)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(1))
        assertEquals(1, exits)
        assertEquals(1_000L, exitAt)
        assertFalse(ProtectedScope.unlocked)
        assertNotEquals(
            0,
            screen.get().window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE,
        )
        ProtectedScope.close()
        assertEquals(1, exits)
        assertFalse(ProtectedScope.unlocked)
        assertEquals(
            0,
            screen.get().window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE,
        )
    }

    @Test
    fun internalActivityHandoffsDoNotLockButBackgroundingDoes() {
        val first = activity()
        var exits = 0
        ProtectedScope.set(true, 10_000, "current", { exits++ })
        ProtectedScope.onActivityStopped(first.get())
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(400))
        val second = activity()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(200))
        assertEquals(0, exits)
        ProtectedScope.onActivityStopped(second.get())
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(500))
        assertEquals(1, exits)
    }

    @Test
    fun invalidUnlockDurationsCannotEnableProtectedContent() {
        for (remaining in listOf(0L, -1L, 900_001L)) {
            assertThrows(IllegalArgumentException::class.java) {
                ProtectedScope.set(true, remaining, "current", null)
            }
        }
        assertFalse(ProtectedScope.enabled)
    }

    @Test
    fun resumingAfterDeviceSleepCannotExtendAnUnlock() {
        val screen = activity()
        var exits = 0
        ProtectedScope.set(true, 1_000, "current", { exits++ })
        val uptime = SystemClock.uptimeMillis()
        org.robolectric.shadows.ShadowSystemClock.simulateDeepSleep(Duration.ofSeconds(2))
        assertEquals(uptime, SystemClock.uptimeMillis())
        ProtectedScope.onActivityResumed(screen.get())
        assertEquals(1, exits)
        assertNotEquals(
            0,
            screen.get().window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE,
        )
        ProtectedScope.onActivityResumed(screen.get())
        assertEquals(1, exits)
    }
}
