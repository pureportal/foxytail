package net.foxytail.media

import java.util.UUID
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl

private fun httpsAddress(value: String): HttpUrl {
    require(value.none { it == '\\' || it.code < 32 || it.code == 127 })
    val url = value.toHttpUrl()
    require(
        url.scheme == "https" &&
            url.username.isEmpty() &&
            url.password.isEmpty() &&
            url.fragment == null
    )
    return url
}

internal fun serverAddress(value: String): HttpUrl {
    val url = httpsAddress(value)
    require(url.encodedPath == "/" && url.query == null)
    return url
}

internal fun addressOrigin(url: HttpUrl): HttpUrl =
    url.newBuilder().encodedPath("/").query(null).fragment(null).build()

private val oauthPaths = setOf("/oauth/device_authorization", "/oauth/token", "/oauth/revoke")

internal fun apiAddress(value: String, selectedOrigin: String?): HttpUrl {
    val url = httpsAddress(value)
    val discovery = url.encodedPath == "/.well-known/media-platform"
    val oauth = url.encodedPath in oauthPaths
    require(discovery || oauth || url.encodedPath.startsWith("/api/v1/"))
    if (discovery || oauth) require(url.query == null)
    if (!discovery) require(selectedOrigin != null && addressOrigin(url) == serverAddress(selectedOrigin))
    return url
}

internal class PlaybackAddress(origin: String, mediaUrl: String, subtitleUrl: String? = null) {
    private companion object {
        val segmentName = Regex("segment_[0-9]{6}\\.m4s")
    }

    private val base = serverAddress(origin)
    val source = httpsAddress(mediaUrl)
    val sessionId: String
    private val sessionPath: String
    private val ticket: String
    private val adaptive: Boolean
    val subtitle: HttpUrl?

    init {
        require(addressOrigin(source) == base)
        val segments = source.pathSegments
        require(
            segments.size in 6..7 && segments.take(4) == listOf("api", "v1", "playback", "sessions")
        )
        val session = UUID.fromString(segments[4]).toString()
        sessionId = session
        require(segments[4] == session)
        sessionPath = "/api/v1/playback/sessions/$session/"
        adaptive = source.encodedPath == "${sessionPath}hls/index.m3u8"
        require(adaptive || source.encodedPath == "${sessionPath}original")
        val tickets = source.queryParameterValues("ticket")
        require(source.queryParameterNames == setOf("ticket") && tickets.size == 1)
        ticket = requireNotNull(tickets.single()).also { require(it.isNotBlank()) }
        subtitle = subtitleUrl?.let(::httpsAddress)
        if (subtitle != null) {
            require(
                addressOrigin(subtitle) == base &&
                    subtitle.encodedPath == "${sessionPath}subtitles.vtt"
            )
            require(
                subtitle.queryParameterNames == setOf("ticket") &&
                    subtitle.queryParameterValues("ticket") == listOf(ticket)
            )
        }
    }

    fun preview(seconds: Long): HttpUrl =
        source
            .newBuilder()
            .encodedPath("${sessionPath}preview.jpg")
            .addQueryParameter("at", seconds.toString())
            .build()

    fun accepts(url: HttpUrl): Boolean {
        if (
            addressOrigin(url) != base ||
                url.username.isNotEmpty() ||
                url.password.isNotEmpty() ||
                url.fragment != null
        )
            return false
        if (url.queryParameterValues("ticket") != listOf(ticket)) return false
        if (url.encodedPath == "${sessionPath}preview.jpg")
            return url.queryParameterNames == setOf("ticket", "at")
        if (url.queryParameterNames != setOf("ticket")) return false
        if (subtitle != null && url == subtitle) return true
        if (!adaptive) return url.encodedPath == "${sessionPath}original"
        if (!url.encodedPath.startsWith("${sessionPath}hls/")) return false
        val asset = url.encodedPath.removePrefix("${sessionPath}hls/")
        return asset == "index.m3u8" || asset == "init.mp4" || segmentName.matches(asset)
    }
}
