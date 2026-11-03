package net.foxytail.media

import android.app.Application
import android.content.Context
import android.content.SharedPreferences
import java.io.IOException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class PreferencesCommitTest {
    private fun preferences(): SharedPreferences = RuntimeEnvironment.getApplication().getSharedPreferences("commit-test", Context.MODE_PRIVATE).also { it.edit().clear().commit() }

    private fun rejected(editor: SharedPreferences.Editor): SharedPreferences.Editor = object : SharedPreferences.Editor by editor {
        override fun clear(): SharedPreferences.Editor { editor.clear(); return this }
        override fun commit(): Boolean { editor.commit(); return false }
    }

    @Test
    fun successfulChangesRemainReadable() {
        val stored = preferences()
        stored.commitOrRestore(stored.edit().putString("name", "Saved"))
        assertEquals("Saved", stored.getString("name", null))
    }

    @Test
    fun rejectedFirstWriteDoesNotRemainReadable() {
        val stored = preferences()
        val change = rejected(stored.edit())
        change.putString("credential", "Rejected")
        assertThrows(IOException::class.java) { stored.commitOrRestore(change) }
        assertEquals(emptyMap<String, Any>(), stored.all)
    }

    @Test
    fun failedRemovalRestoresEverySupportedValueType() {
        val stored = preferences()
        stored.edit().putString("name", "Previous").putBoolean("enabled", true).putInt("count", 4).putLong("revision", 9L).putFloat("position", 2.5f).putStringSet("addresses", setOf("one", "two")).commit()
        val previous = stored.all
        assertThrows(IOException::class.java) { stored.commitOrRestore(rejected(stored.edit()).clear()) }
        assertEquals(previous, stored.all)
    }

    @Test
    fun failedRollbackStillRestoresMemoryAndReportsUnavailableStorage() {
        val stored = preferences()
        stored.edit().putString("name", "Previous").commit()
        val unavailable = object : SharedPreferences by stored {
            override fun edit(): SharedPreferences.Editor = rejected(stored.edit())
        }
        val change = unavailable.edit()
        change.putString("name", "Rejected")
        val error = assertThrows(IOException::class.java) { unavailable.commitOrRestore(change) }
        assertEquals("Storage is unavailable; changes were not saved", error.message)
        assertEquals("Previous", stored.getString("name", null))
    }
}
