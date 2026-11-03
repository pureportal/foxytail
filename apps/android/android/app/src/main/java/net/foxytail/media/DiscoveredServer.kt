package net.foxytail.media

import android.net.nsd.NsdServiceInfo
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.util.UUID
import org.json.JSONObject

internal fun discoveredServer(service: NsdServiceInfo): JSONObject {
    require(service.serviceType.trimEnd('.') == "_foxytail._tcp")
    require(service.attributes.size <= 16)
    fun value(key: String): String {
        val bytes = requireNotNull(service.attributes[key])
        require(bytes.size <= 255)
        return Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString()
    }
    require(value("api") == "1")
    val id = value("id")
    require(UUID.fromString(id).toString() == id && id != UUID(0, 0).toString())
    val proposed = value("url")
    require(proposed.toByteArray(Charsets.UTF_8).size <= 240)
    val url = serverAddress(proposed)
    require(proposed == url.toString().removeSuffix("/"))
    require(url.port == service.port)
    val name = value("name")
    require(name.isNotEmpty() && name == name.trim() && name.length <= 80)
    require(name.none { it.isISOControl() || it.code in 0x202a..0x202e || it.code in 0x2066..0x2069 || it == '\u061c' || it == '\u200e' || it == '\u200f' })
    return JSONObject().put("server_id", id).put("origin", url.toString().removeSuffix("/")).put("name", name)
}
