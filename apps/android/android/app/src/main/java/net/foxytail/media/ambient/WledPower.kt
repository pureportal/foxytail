package net.foxytail.media.ambient

import android.os.SystemClock
import java.io.IOException
import java.util.concurrent.Executors
import org.json.JSONException
import org.json.JSONObject

internal class WledPower(private val host: String) {
    @Volatile private var holding = false
    @Volatile private var retryAt = 0L
    @Volatile private var switchedOn = false

    fun hold() {
        if (holding || SystemClock.elapsedRealtime() < retryAt) return
        holding = true
        requests.execute {
            val reached = attempt {
                if (!WledHttp.get(host, "/json/state").optBoolean("on")) {
                    WledHttp.post(host, "/json/state", JSONObject().put("on", true))
                    switchedOn = true
                }
            }
            if (!reached) {
                retryAt = SystemClock.elapsedRealtime() + RETRY_MS
                holding = false
            }
        }
    }

    fun release() {
        if (!holding) return
        holding = false
        requests.execute {
            if (switchedOn) {
                switchedOn = false
                attempt { WledHttp.post(host, "/json/state", JSONObject().put("on", false)) }
            }
        }
    }

    private fun attempt(request: () -> Unit) =
        try {
            request()
            true
        } catch (_: IOException) {
            false
        } catch (_: JSONException) {
            false
        }

    private companion object {
        const val RETRY_MS = 5000L
        val requests = Executors.newSingleThreadExecutor()
    }
}
