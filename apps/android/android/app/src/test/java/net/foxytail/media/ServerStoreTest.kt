package net.foxytail.media

import android.app.Application
import android.content.Context
import java.util.UUID
import org.json.JSONArray
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, manifest = Config.NONE)
class ServerStoreTest {
    private val context: Context get() = RuntimeEnvironment.getApplication()
    private val id = UUID.randomUUID().toString()

    @Before
    @After
    fun clear() { ServerStore(context).clear() }

    @Test
    fun savedAddressesSurviveReopeningWithoutChangingTheirIdentity() {
        val store = ServerStore(context)
        store.remember(id, "https://home.example", "Home")
        store.remember(id, "https://lan.example:8443", "Home")
        store.rename(id, "https://home.example", "Renamed")
        store.remember(id, "https://home.example", "Changed advertised name")
        val entries = JSONArray(ServerStore(context).list())
        assertEquals(2, entries.length())
        assertEquals(id, entries.getJSONObject(0).getString("server_id"))
        assertEquals("Renamed", entries.getJSONObject(1).getString("name"))
        assertEquals("Home", entries.getJSONObject(0).getString("name"))
    }

    @Test
    fun renamingCannotCreateAnAddressOrChangeItsIdentity() {
        val store = ServerStore(context)
        store.remember(id, "https://home.example", "Home")
        val before = store.list()
        assertThrows(IllegalArgumentException::class.java) {
            store.rename(id, "https://missing.example", "Missing")
        }
        assertThrows(IllegalArgumentException::class.java) {
            store.rename(UUID.randomUUID().toString(), "https://home.example", "Other")
        }
        for (name in listOf("", " ", "Home\n", "bad\u007fname", "x".repeat(201)))
            assertThrows(IllegalArgumentException::class.java) { store.rename(id, "https://home.example", name) }
        assertEquals(before, store.list())
        store.rename(id, "https://home.example", "x".repeat(200))
        assertEquals(200, JSONArray(ServerStore(context).list()).getJSONObject(0).getString("name").length)
        store.forget(id)
        assertThrows(IllegalArgumentException::class.java) { store.rename(id, "https://home.example", "Home") }
        assertEquals(0, JSONArray(store.list()).length())
    }

    @Test
    fun anAddressCannotSilentlyReplaceItsSavedServerIdentity() {
        val store = ServerStore(context)
        store.remember(id, "https://home.example", "Home")
        assertThrows(IllegalArgumentException::class.java) {
            store.remember(UUID.randomUUID().toString(), "https://home.example", "Other")
        }
        assertEquals(id, JSONArray(store.list()).getJSONObject(0).getString("server_id"))
    }

    @Test
    fun invalidAddressesAndNamesAreRejectedBeforePersistence() {
        val store = ServerStore(context)
        for (origin in listOf("http://home.example", "https://user:password@home.example", "https://home.example/path", "https://HOME.example/"))
            assertThrows(IllegalArgumentException::class.java) { store.remember(id, origin, "Home") }
        for (name in listOf("", " ", "Home\n", "x".repeat(201)))
            assertThrows(IllegalArgumentException::class.java) { store.remember(id, "https://home.example", name) }
        assertEquals(0, JSONArray(store.list()).length())
    }

    @Test
    fun corruptDataRequiresAnExplicitReset() {
        val preferences = context.getSharedPreferences("foxytail-servers", Context.MODE_PRIVATE)
        check(preferences.edit().putString("servers", "not json").commit())
        val store = ServerStore(context)
        assertThrows(org.json.JSONException::class.java) { store.list() }
        store.clear()
        assertEquals(0, JSONArray(store.list()).length())
    }

    @Test
    fun capacityAndForgettingApplyToEverySavedAddress() {
        val store = ServerStore(context)
        for (index in 0 until 64) store.remember(id, "https://host-$index.example", "Home")
        assertThrows(IllegalArgumentException::class.java) { store.remember(id, "https://extra.example", "Home") }
        assertEquals(64, JSONArray(store.list()).length())
        store.forget(id)
        assertEquals(0, JSONArray(store.list()).length())
    }
}
