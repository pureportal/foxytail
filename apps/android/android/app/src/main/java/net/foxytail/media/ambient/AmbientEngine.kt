package net.foxytail.media.ambient

import android.content.Context

internal object AmbientEngine {
    private var session: AmbientSession? = null
    private var prompted = false

    @Synchronized
    fun apply(context: Context, next: AmbientConfig?) {
        if (next?.enabled != true || !next.screen) ScreenCaptureService.stop(context)
        if (next == null || next.targets.isEmpty()) {
            session?.close()
            session = null
            return
        }
        (session ?: AmbientSession(context).also { session = it }).update(next)
    }

    @Synchronized
    fun paint(controller: String, runs: List<AmbientRunOfLeds>) {
        session?.paint(controller, runs)
    }

    fun resumeScreenCapture(context: Context) {
        val stored = AmbientStore.config(context) ?: return
        if (prompted || !stored.enabled || stored.targets.isEmpty() || !stored.screen || ScreenFrames.capturing) return
        prompted = true
        ScreenConsentActivity.open(context) {}
    }
}
