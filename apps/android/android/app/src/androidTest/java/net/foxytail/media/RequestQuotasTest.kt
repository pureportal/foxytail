package net.foxytail.media

import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.onElement
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import java.io.File
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class RequestQuotasTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val context get() = instrumentation.targetContext
    private val arguments get() = InstrumentationRegistry.getArguments()
    private val http = OkHttpClient.Builder().followRedirects(false).callTimeout(10, TimeUnit.SECONDS).build()
    private fun argument(name: String) = requireNotNull(arguments.getString(name))
    private fun response(path: String): String {
        val token = storedDeviceCredential(context, argument("serverId"), argument("serverUrl")).accessToken
        return http.newCall(Request.Builder().url(argument("serverUrl") + path).header("Authorization", "Bearer $token").build()).execute().use {
            assertEquals("Quota verification request failed: $path", 200, it.code)
            requireNotNull(it.body).string()
        }
    }
    private fun get(path: String) = JSONObject(response(path))

    private fun progress(step: String) {
        File(requireNotNull(context.getExternalFilesDir(null)), "quota-progress.json").writeText(JSONObject().put("step", step).toString())
    }

    private fun UiAutomatorTestScope.enter(label: String, value: String, upward: Boolean = false) {
        revealNativeControl(label, upward, "android.widget.EditText").setText(value)
        onElement(10000) { contentDescription == label && textAsString() == value }
        hideAcquisitionKeyboard()
    }

    private fun awaitLimit(profile: String, expected: Int?, protected: Boolean = false) {
        val deadline = SystemClock.elapsedRealtime() + 15000
        do {
            val policy = get("/api/v1/profiles/$profile/request-policy?protected=$protected")
            if (if (expected == null) policy.isNull("daily_limit") else !policy.isNull("daily_limit") && policy.getInt("daily_limit") == expected) return
            SystemClock.sleep(100)
        } while (SystemClock.elapsedRealtime() < deadline)
        throw IllegalStateException("The request limit did not persist")
    }

    @Test
    fun requestLimitsPersistAndRejectExcessRequests() = uiAutomator {
        try {
            progress("Connect")
            val input = privateTestInput(context, "quota-test-input.json")
            openAcquisitionClient()
            val profile = get("/api/v1/auth/me").getString("profile_id")
            openApprovedSettings(input.getString("password"))
            acquisitionControl("Request policy")
            progress("Set limit")
            acquisitionControl("Unlimited")
            enter("Requests per 24 hours", "2")
            acquisitionControl("Save policy")
            awaitLimit(profile, 2)
            acquisitionControl("Back to settings", true)
            acquisitionControl("Requests")
            for (number in 1..2) {
                progress("Request $number")
                enter("Title", "Native quota request $number")
                acquisitionControl("Request")
                acquisitionText("Native quota request $number")
                assertEquals("", revealNativeControl("Title", true, "android.widget.EditText").text)
            }
            progress("Reject excess request")
            enter("Title", "Native quota excess", true)
            acquisitionControl("Request")
            acquisitionDiagnostics("quota-submitted")
            revealNativeControl("Request", true).accessibilityNodeInfo.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SHOW_ON_SCREEN.id)
            onElement(15000) {
                isVisibleToUser && textAsString() == "The request limit has been reached. Wait for it to reset or ask an administrator to change it."
            }
            assertEquals("Native quota excess", revealNativeControl("Title", true, "android.widget.EditText").text)
            val usage = get("/api/v1/requests/quota")
            assertEquals(2, usage.getInt("used"))
            assertEquals(0, usage.getInt("remaining"))
            assertTrue(!usage.isNull("next_available_at"))
            val requests = JSONArray(response("/api/v1/requests"))
            assertEquals(2, (0 until requests.length()).count { requests.getJSONObject(it).getString("title").startsWith("Native quota request ") })
            assertTrue((0 until requests.length()).none { requests.getJSONObject(it).getString("title") == "Native quota excess" })
            progress("Request limit verified")
            acquisitionDiagnostics("request-quota")
        } catch (error: Throwable) {
            progress("Failed ${error.javaClass.simpleName}")
            try { acquisitionDiagnostics("request-quota-failure") } catch (diagnosticError: Throwable) { error.addSuppressed(diagnosticError) }
            throw error
        }
    }

    @Test
    fun protectedLimitKeepsAnotherProfileSelected() = uiAutomator {
        try {
            progress("Connect for protected quota")
            val input = privateTestInput(context, "quota-test-input.json")
            openAcquisitionClient()
            acquisitionControl("Unlock protected libraries", true)
            onElement(10000) { contentDescription == "PIN" }.setText(input.getString("pin"))
            hideAcquisitionKeyboard()
            acquisitionControl("Unlock")
            revealNativeControl("Hide protected libraries", true)
            openApprovedSettings(input.getString("password"))
            acquisitionControl("Request policy")
            enter("Account search", "native-quota")
            acquisitionControl("Search accounts")
            acquisitionControl("Account: e2e-admin")
            acquisitionOption("Account", argument("firstLabel"))
            acquisitionControl("Protected requests")
            revealNativeControl("Account: ${argument("firstLabel")}", true)
            progress("Set managed protected limit")
            acquisitionControl("Auto-approve requests", true)
            acquisitionControl("Unlimited")
            enter("Requests per 24 hours", "1")
            acquisitionControl("Save policy")
            val profiles = get("/api/v1/request-policy-profiles?query=Member0000").getJSONArray("items")
            assertEquals(1, profiles.length())
            val target = profiles.getJSONObject(0).getString("id")
            awaitLimit(target, 1, true)
            awaitLimit(target, null)
            val policy = get("/api/v1/profiles/$target/request-policy?protected=true")
            assertEquals(5, policy.length())
            assertTrue(policy.getBoolean("auto_approve"))
            assertTrue(!get("/api/v1/profiles/$target/request-policy").getBoolean("auto_approve"))
            assertTrue(!policy.has("used"))
            progress("Managed protected limit verified")
            acquisitionDiagnostics("protected-quota")
        } catch (error: Throwable) {
            progress("Failed ${error.javaClass.simpleName}")
            try { acquisitionDiagnostics("protected-quota-failure") } catch (diagnosticError: Throwable) { error.addSuppressed(diagnosticError) }
            throw error
        }
    }

    @Test
    fun profilePagesSelectAnotherAccountAndPreserveItsLimit() = uiAutomator {
        try {
            progress("Connect for quota profiles")
            val input = privateTestInput(context, "quota-test-input.json")
            openAcquisitionClient()
            val own = get("/api/v1/auth/me").getString("profile_id")
            openApprovedSettings(input.getString("password"))
            acquisitionControl("Request policy")
            enter("Account search", "native-quota")
            acquisitionControl("Search accounts")
            acquisitionControl("Account: e2e-admin")
            acquisitionOption("Account", argument("firstLabel"))
            progress("Next profile page")
            acquisitionControl("Next accounts", true)
            acquisitionControl("Account: ${argument("firstLabel")}")
            acquisitionOption("Account", argument("targetLabel"))
            progress("Set another account limit")
            acquisitionControl("Auto-approve requests", true)
            acquisitionControl("Unlimited")
            enter("Requests per 24 hours", "3")
            acquisitionControl("Save policy")
            awaitLimit(argument("targetProfile"), 3)
            awaitLimit(own, null)
            assertTrue(get("/api/v1/profiles/${argument("targetProfile")}/request-policy").getBoolean("auto_approve"))
            assertTrue(!get("/api/v1/profiles/$own/request-policy").getBoolean("auto_approve"))
            acquisitionControl("Previous accounts", true)
            revealNativeControl("Account: ${argument("targetLabel")}")
            assertEquals(3, get("/api/v1/profiles/${argument("targetProfile")}/request-policy").getInt("daily_limit"))
            progress("Profile page target verified")
            acquisitionDiagnostics("quota-profiles")
        } catch (error: Throwable) {
            progress("Failed ${error.javaClass.simpleName}")
            try { acquisitionDiagnostics("quota-profiles-failure") } catch (diagnosticError: Throwable) { error.addSuppressed(diagnosticError) }
            throw error
        }
    }
}
