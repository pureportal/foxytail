package net.foxytail.media

import okhttp3.Interceptor
import okhttp3.Response

internal class DeviceAuthorizationInterceptor : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val credential = request.tag(DeviceCredentialSession::class.java) ?: return chain.proceed(request)
        val authorization = credential.authorization()
        val response = chain.proceed(request.newBuilder().header("Authorization", authorization).build())
        if (response.code != 401) return response
        if (problemReason(response.peekBody(4096).string()) !in renewable) return response
        response.close()
        return chain.proceed(
            request.newBuilder()
                .header("Authorization", credential.authorization(authorization.removePrefix("Bearer ")))
                .build(),
        )
    }

    private companion object {
        val renewable = setOf("access_token_expired", "sign_in_required", "unauthorized")
    }
}
