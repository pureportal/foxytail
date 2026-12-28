package net.foxytail.media

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.media3.common.util.Util
import androidx.media3.ui.DefaultTimeBar
import androidx.media3.ui.TimeBar
import java.io.IOException
import java.util.Formatter
import java.util.Locale
import kotlin.math.ceil
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Response

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class VideoSeekPreview(
    context: Context,
    private val timeBar: DefaultTimeBar,
    private val visibilityChanged: (Boolean) -> Unit,
) : TimeBar.OnScrubListener {
    private val main = Handler(Looper.getMainLooper())
    private val density = context.resources.displayMetrics.density
    private val frames = LruCache<Long, Bitmap>(CACHED_FRAMES)
    private val load = Runnable { load() }
    private var video: VideoController? = null
    private var fileId: String? = null
    private var request: Call? = null
    private var wanted: Long? = null
    private val picture =
        ImageView(context).apply {
            setBackgroundColor(Color.BLACK)
            scaleType = ImageView.ScaleType.FIT_CENTER
        }
    private val time =
        TextView(context).apply {
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            setShadowLayer(8f, 0f, 2f, Color.BLACK)
            gravity = Gravity.CENTER
        }
    val view =
        LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.INVISIBLE
            addView(picture, LinearLayout.LayoutParams(pixels(WIDTH_DP), pixels(HEIGHT_DP)))
            addView(
                time,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ),
            )
        }

    init {
        timeBar.addListener(this)
    }

    fun attach(controller: VideoController?) {
        video = controller
        val current = controller?.source?.tracks?.fileId
        if (current == fileId) return
        fileId = current
        request?.cancel()
        request = null
        frames.evictAll()
        hide()
    }

    override fun onScrubStart(timeBar: TimeBar, position: Long) = show(position)

    override fun onScrubMove(timeBar: TimeBar, position: Long) = show(position)

    override fun onScrubStop(timeBar: TimeBar, position: Long, canceled: Boolean) = hide()

    fun hide() {
        picture.setImageDrawable(null)
        main.removeCallbacks(load)
        wanted = null
        setVisible(false)
    }

    private fun setVisible(visible: Boolean) {
        val visibility = if (visible) View.VISIBLE else View.INVISIBLE
        if (view.visibility == visibility) return
        view.visibility = visibility
        visibilityChanged(visible)
    }

    private fun show(position: Long) {
        val source = video?.takeIf { !it.closed && !it.busy }?.source
        if (source?.selection?.video == null) return
        val step = ceil(source.duration / STEPS).toLong().coerceAtLeast(SHORTEST_STEP)
        val second = position / 1000 / step * step
        time.text = Util.getStringForTime(StringBuilder(), Formatter(Locale.ROOT), position)
        place(position / (source.duration * 1000))
        setVisible(true)
        if (second == wanted) return
        wanted = second
        val saved = frames[second]
        if (saved != null) picture.setImageBitmap(saved) else load()
    }

    private fun place(progress: Double) {
        val parent = view.parent as View
        val bar = IntArray(2).also(timeBar::getLocationInWindow)
        val origin = IntArray(2).also(parent::getLocationInWindow)
        val centre = bar[0] - origin[0] + timeBar.width * progress.toFloat()
        val furthest = (parent.width - view.width).coerceAtLeast(0).toFloat()
        view.translationX = (centre - view.width / 2f).coerceIn(0f, furthest)
        view.translationY = (bar[1] - origin[1] - view.height - pixels(GAP_DP)).toFloat()
    }

    private fun load() {
        if (request != null) return
        val second = wanted?.takeIf { frames[it] == null } ?: return
        val call = video?.previewFrame(second) ?: return
        request = call
        call.enqueue(
            object : Callback {
                override fun onFailure(call: Call, e: IOException) = settle(null, false)

                override fun onResponse(call: Call, response: Response) =
                    response.use {
                        val frame =
                            if (it.isSuccessful) BitmapFactory.decodeStream(it.body?.byteStream())
                            else null
                        settle(frame, it.code == SERVER_BUSY)
                    }

                private fun settle(frame: Bitmap?, busy: Boolean) {
                    main.post { received(call, second, frame, busy) }
                }
            }
        )
    }

    private fun received(call: Call, second: Long, frame: Bitmap?, busy: Boolean) {
        if (request !== call) return
        request = null
        if (frame != null) {
            frames.put(second, frame)
            if (wanted != null) picture.setImageBitmap(frame)
        }
        if (busy) main.postDelayed(load, BUSY_RETRY_MS) else if (wanted != second) load()
    }

    private fun pixels(dp: Int) = (dp * density).toInt()

    private companion object {
        const val WIDTH_DP = 224
        const val HEIGHT_DP = 126
        const val GAP_DP = 12
        const val CACHED_FRAMES = 48
        const val STEPS = 200
        const val SHORTEST_STEP = 5L
        const val SERVER_BUSY = 503
        const val BUSY_RETRY_MS = 500L
    }
}
