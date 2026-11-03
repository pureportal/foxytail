package net.foxytail.media

import okhttp3.Interceptor
import okhttp3.Response
import org.json.JSONObject

internal class DeviceAuthorizationInterceptor : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val credential = request.tag(DeviceCredentialSession::class.java) ?: return chain.proceed(request)
        val authorization = credential.authorization()
        val response = chain.proceed(request.newBuilder().header("Authorization", authorization).build())
        if (response.code != 401) return response
        val code = try { JSONObject(response.peekBody(4096).string()).optString("error") }
            catch (_: Exception) { return response }
        if (code !in setOf("access_token_expired", "sign_in_required")) return response
        response.close()
        return chain.proceed(
            request.newBuilder()
                .header("Authorization", credential.authorization(authorization.removePrefix("Bearer ")))
                .build(),
        )
    }
}
