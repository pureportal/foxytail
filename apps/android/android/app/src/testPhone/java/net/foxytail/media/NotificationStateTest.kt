package net.foxytail.media

import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class NotificationStateTest {
    private fun entry(id: String, createdAt: String = "2026-12-01T10:00:00Z", read: Boolean = false) =
        InboxEntry(id, "ready", "Title", "Text", null, null, createdAt, read)

    @Test
    fun `the first check only remembers what is already there`() {
        assertEquals(emptyList<InboxEntry>(), unseen(listOf(entry("a"), entry("b")), null))
    }

    @Test
    fun `only unread entries that are new or changed are shown`() {
        val known = entry("a")
        val changed = entry("b", "2026-12-02T10:00:00Z")
        val read = entry("c", read = true)
        val fresh = entry("d")
        assertEquals(
            listOf(changed, fresh),
            unseen(listOf(known, changed, read, fresh), setOf(known.version, entry("b").version)),
        )
    }

    @Test
    fun `the account and choice survive a restart`() {
        val context = RuntimeEnvironment.getApplication()
        val target = NotificationTarget(
            "11111111-1111-4111-8111-111111111111",
            "https://media.example.com",
            "22222222-2222-4222-8222-222222222222",
            "33333333-3333-4333-8333-333333333333",
        )
        assertEquals(null, NotificationState(context).chosen)
        NotificationState(context).apply {
            chosen = true
            this.target = target
            seen = setOf("a@1")
        }
        val restored = NotificationState(context)
        assertEquals(true, restored.chosen)
        assertEquals(target, restored.target)
        assertEquals(setOf("a@1"), restored.seen)
        restored.target = null
        assertEquals(null, NotificationState(context).target)
    }
}
