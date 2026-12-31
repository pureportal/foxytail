package net.foxytail.media.ambient

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.module.annotations.ReactModule
import java.io.IOException
import java.util.concurrent.Executors
import net.foxytail.media.NativeAmbientSpec
import org.json.JSONException
import org.json.JSONObject

@ReactModule(name = AmbientModule.NAME)
class AmbientModule(private val context: ReactApplicationContext) : NativeAmbientSpec(context) {
    companion object {
        const val NAME = "FoxytailAmbient"
    }

    private val worker = Executors.newSingleThreadExecutor()

    override fun settings(promise: Promise) = worker.execute { promise.resolve(AmbientStore.settings(context)) }

    override fun configure(settings: String, zones: String, promise: Promise) =
        worker.execute {
            try {
                AmbientEngine.apply(context, AmbientStore.save(context, settings, zones))
                promise.resolve(null)
            } catch (error: JSONException) {
                promise.reject("ambient_invalid", "Ambient light settings are invalid.", error)
            } catch (error: IllegalStateException) {
                promise.reject("ambient_unsaved", error.message, error)
            }
        }

    override fun capturing(promise: Promise) = promise.resolve(ScreenFrames.capturing)

    override fun requestScreenCapture(promise: Promise) =
        context.runOnUiQueueThread { ScreenConsentActivity.open(context) { promise.resolve(it) } }

    override fun discover(promise: Promise) =
        WledDiscovery(context) { promise.resolve(it.toString()) }.start()

    override fun inspect(host: String, promise: Promise) =
        worker.execute {
            try {
                promise.resolve(WledInspector.inspect(host.trim()).toString())
            } catch (error: IOException) {
                promise.reject("ambient_unreachable", "$host could not be reached.", error)
            } catch (error: JSONException) {
                promise.reject("ambient_not_wled", "$host is not a WLED controller.", error)
            }
        }

    override fun paint(controllerId: String, runs: ReadableArray) {
        AmbientEngine.paint(
            controllerId,
            (0 until runs.size()).map { index ->
                val run = runs.getArray(index)!!
                AmbientRunOfLeds(run.getInt(0), run.getInt(1), run.getInt(2))
            },
        )
    }

    override fun test(promise: Promise) =
        context.runOnUiQueueThread { AmbientTestActivity.open(context) { promise.resolve(null) } }

    override fun invalidate() {
        worker.shutdown()
        super.invalidate()
    }
}
