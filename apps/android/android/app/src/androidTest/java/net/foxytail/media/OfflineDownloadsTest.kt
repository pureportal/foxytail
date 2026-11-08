package net.foxytail.media

import android.content.Context
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class OfflineDownloadsTest {
    private val context: Context get() = InstrumentationRegistry.getInstrumentation().targetContext
    private val origin = "https://media.example"

    private fun downloads(): OfflineDownloads {
        lateinit var created: OfflineDownloads
        InstrumentationRegistry.getInstrumentation().runOnMainSync { created = OfflineDownloads.get(context) }
        return created
    }

    private fun preparing(item: String, download: String = UUID.randomUUID().toString()) =
        JSONObject()
            .put("id", download)
            .put("item_id", item)
            .put("file_id", UUID.randomUUID().toString())
            .put("source_fingerprint", "a".repeat(64))
            .put("delivery", "converted")
            .put("state", "preparing")
            .put("progress", 0.25)
            .put("size", JSONObject.NULL)
            .put("media_url", JSONObject.NULL)
            .put("subtitles", JSONArray())
            .put(
                "metadata",
                JSONObject()
                    .put("kind", "series")
                    .put("title", "Arrival")
                    .put("duration", 1200.0)
                    .put("series", JSONObject().put("id", UUID.randomUUID().toString()).put("title", "Deep Field"))
                    .put("season", 1)
                    .put("episode", 2),
            )
            .toString()

    private fun entry(offline: OfflineDownloads, item: String): JSONObject? {
        val entries = JSONArray(offline.entries())
        return (0 until entries.length()).map(entries::getJSONObject).firstOrNull { it.getString("item_id") == item }
    }

    @Test
    fun preparingTitlesKeepTheirMetadataProgressAndRemoval() {
        val offline = downloads()
        val item = UUID.randomUUID().toString()
        val before = offline.revision()
        offline.save(origin, "server:account", preparing(item))
        try {
            assertTrue(offline.revision() > before)
            val saved = requireNotNull(entry(offline, item))
            assertEquals("preparing", saved.getString("state"))
            assertEquals(0.25, saved.getDouble("preparation"), 0.0)
            assertEquals("server:account", saved.getString("owner"))
            assertEquals("Deep Field", saved.getJSONObject("metadata").getJSONObject("series").getString("title"))
            offline.progress(item, 600.0, 1200.0)
            val halfway = requireNotNull(entry(offline, item)).getJSONObject("progress")
            assertEquals(600.0, halfway.getDouble("position"), 0.0)
            assertFalse(halfway.getBoolean("watched"))
            offline.progress(item, 1150.0, 1200.0)
            val finished = requireNotNull(entry(offline, item)).getJSONObject("progress")
            assertTrue(finished.getBoolean("watched"))
            assertEquals(0.0, finished.getDouble("position"), 0.0)
            offline.update(item, JSONObject().put("outdated", true).put("state", "failed").put("error", "source_changed").toString())
            val updated = requireNotNull(entry(offline, item))
            assertTrue(updated.getBoolean("outdated"))
            assertEquals("failed", updated.getString("state"))
            assertEquals("source_changed", updated.getString("error"))
        } finally {
            offline.remove(listOf(item))
        }
        assertEquals(null, entry(offline, item))
    }

    @Test
    fun downloadsOnlyAcceptTheirOwnServerAddresses() {
        val offline = downloads()
        val item = UUID.randomUUID().toString()
        val download = UUID.randomUUID().toString()
        for (url in listOf(
            "https://evil.example/api/v1/offline/downloads/$download/media?ticket=a",
            "$origin/api/v1/offline/downloads/${UUID.randomUUID()}/media?ticket=a",
            "$origin/api/v1/offline/downloads/$download/media?ticket=a&next=b",
            "http://media.example/api/v1/offline/downloads/$download/media?ticket=a",
        )) {
            val ready = JSONObject(preparing(item, download)).put("state", "ready").put("delivery", "original").put("media_url", url)
            assertThrows(IllegalArgumentException::class.java) { offline.save(origin, "server:account", ready.toString()) }
        }
        assertEquals(null, entry(offline, item))
    }

    @Test
    fun settingsAndOwnerPersistAcrossReads() {
        val offline = downloads()
        val previous = offline.settings()
        try {
            offline.updateSettings(JSONObject().put("quality", "720p").put("wifi_only", false).put("smart_downloads", true).toString())
            assertEquals("720p", JSONObject(requireNotNull(offline.settings())).getString("quality"))
            offline.setOwner("server:account")
            assertEquals("server:account", offline.owner())
            val storage = JSONObject(offline.storage())
            assertTrue(storage.getLong("free") > 0)
            assertTrue(storage.getLong("used") >= 0)
        } finally {
            offline.updateSettings(previous ?: JSONObject().put("wifi_only", true).toString())
        }
    }
}
