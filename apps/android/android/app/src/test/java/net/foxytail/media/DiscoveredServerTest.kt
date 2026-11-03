package net.foxytail.media

import android.net.nsd.NsdServiceInfo
import java.util.UUID
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class, manifest = Config.NONE)
class DiscoveredServerTest {
    private val id = "00000000-0000-4000-8000-000000000001"
    private fun service(): NsdServiceInfo = NsdServiceInfo().apply {
        serviceName = "Foxytail fixture"
        serviceType = "_foxytail._tcp."
        port = 8443
        setAttribute("api", "1")
        setAttribute("id", id)
        setAttribute("url", "https://media.example:8443")
        setAttribute("name", "Home")
    }

    @Test fun acceptsCanonicalHttpsHintsWithoutConnectingOrPersisting() {
        val result = discoveredServer(service())
        assertEquals(id, result.getString("server_id"))
        assertEquals("https://media.example:8443", result.getString("origin"))
        assertEquals("Home", result.getString("name"))
        assertEquals(3, result.length())
    }

    @Test fun rejectsCredentialUrlsHttpPathsFragmentsAndPortMismatch() {
        for (origin in listOf("http://media.example:8443", "https://secret@media.example:8443", "https://media.example:8443/a", "https://media.example:8443/#token", "https://media.example:8443/?token=secret", "https://media.example:8443/")) {
            val info = service().apply { setAttribute("url", origin) }
            assertThrows(IllegalArgumentException::class.java) { discoveredServer(info) }
        }
        assertThrows(IllegalArgumentException::class.java) { discoveredServer(service().apply { port = 443 }) }
    }

    @Test fun rejectsUnknownContractsMissingIdentitiesAndHiddenNames() {
        for ((key, value) in listOf("api" to "2", "id" to "not-an-id", "id" to UUID(0, 0).toString(), "id" to "00000000-0000-4000-8000-00000000000A", "name" to "Home\u202e", "name" to "a".repeat(81))) {
            assertThrows(IllegalArgumentException::class.java) { discoveredServer(service().apply { setAttribute(key, value) }) }
        }
        assertThrows(IllegalArgumentException::class.java) { discoveredServer(service().apply { removeAttribute("id") }) }
        assertThrows(java.nio.charset.CharacterCodingException::class.java) { discoveredServer(service().apply { setAttribute("name", byteArrayOf(0xc3.toByte(), 0x28)) }) }
        assertThrows(IllegalArgumentException::class.java) { discoveredServer(service().apply { serviceType = "_unrelated._tcp." }) }
    }
}
