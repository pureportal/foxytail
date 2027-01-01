package net.foxytail.media

import java.io.IOException
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

internal data class InboxEntry(
    val id: String,
    val kind: String,
    val title: String,
    val text: String,
    val movieId: String?,
    val seriesId: String?,
    val createdAt: String,
    val read: Boolean,
) {
    val version get() = "$id@$createdAt"
}

internal class InboxApi(private val origin: String, private val credential: DeviceCredentialSession) {
    private val http = OkHttpClient.Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        .callTimeout(20, TimeUnit.SECONDS)
        .addInterceptor(DeviceAuthorizationInterceptor())
        .build()

    fun entries(): List<InboxEntry> {
        val items = JSONObject(send(request("notifications?limit=50").get())).getJSONArray("items")
        return (0 until items.length()).map { index -> entry(items.getJSONObject(index)) }
    }

    fun googleApp(): JSONObject? = JSONObject(send(request("push-options").get())).optJSONObject("google")

    fun register(installation: String) {
        val subscription = JSONObject().put("service", "google").put("installation", installation)
        val body = JSONObject().put("subscription", subscription).toString()
        send(request("push-subscriptions/current").put(body.toRequestBody("application/json".toMediaType())))
    }

    private fun request(path: String) = Request.Builder()
        .url(apiAddress("$origin/api/v1/$path", origin))
        .header("Cache-Control", "no-store")
        .tag(DeviceCredentialSession::class.java, credential)

    private fun send(request: Request.Builder): String = http.newCall(request.build()).execute().use { response ->
        if (response.code == 401) throw DeviceCredentialFailure(401, "sign_in_required")
        if (!response.isSuccessful) throw IOException("Notifications answered ${response.code}")
        response.body?.string().orEmpty()
    }

    private fun entry(item: JSONObject): InboxEntry {
        fun optional(name: String) = if (item.isNull(name)) null else item.getString(name)
        return InboxEntry(
            item.getString("id"),
            item.getString("kind"),
            item.getString("title"),
            item.getString("text"),
            optional("movieId"),
            optional("seriesId"),
            item.getString("createdAt"),
            item.getBoolean("read"),
        )
    }
}
