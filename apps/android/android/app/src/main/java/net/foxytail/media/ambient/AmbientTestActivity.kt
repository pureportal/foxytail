package net.foxytail.media.ambient

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import java.util.Collections
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

internal class AmbientTestActivity : Activity() {
    private val handler = Handler(Looper.getMainLooper())
    private val reaches = Collections.synchronizedMap(mutableMapOf<String, WledReach?>())
    private val refresh = Runnable { refresh() }
    private var checks: ScheduledExecutorService? = null
    private lateinit var config: AmbientConfig
    private lateinit var pattern: AmbientPatternView
    private lateinit var stats: AmbientStatsView
    private lateinit var delay: TextView
    private val patterns = mutableMapOf<AmbientPattern, TextView>()

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        config = AmbientStore.config(this)?.takeIf { it.targets.isNotEmpty() } ?: return finish()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        pattern = AmbientPatternView(this)
        stats = AmbientStatsView(this, config.targets)
        setContentView(
            FrameLayout(this).apply {
                addView(pattern)
                addView(card(), FrameLayout.LayoutParams(dp(CARD_WIDTH), FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
            }
        )
        WindowCompat.getInsetsController(window, window.decorView).hide(WindowInsetsCompat.Type.systemBars())
        choose(AmbientPattern.WHEEL)
        patterns.getValue(AmbientPattern.WHEEL).requestFocus()
    }

    override fun onStart() {
        super.onStart()
        AmbientMonitor.watch(true)
        preview()
        refresh()
        checks =
            Executors.newScheduledThreadPool(config.targets.size).also { checks ->
                config.targets.forEach { target ->
                    checks.scheduleWithFixedDelay(
                        { reaches[target.id] = WledInspector.reach(target.host) },
                        0,
                        REACH_MS,
                        TimeUnit.MILLISECONDS,
                    )
                }
            }
    }

    override fun onStop() {
        super.onStop()
        handler.removeCallbacks(refresh)
        checks?.shutdown()
        AmbientMonitor.watch(false)
        AmbientEngine.apply(applicationContext, AmbientStore.config(this))
    }

    override fun onDestroy() {
        super.onDestroy()
        if (!isFinishing) return
        finished?.invoke()
        finished = null
    }

    private fun refresh() {
        stats.show(AmbientMonitor.stats(System.nanoTime()), synchronized(reaches) { reaches.toMap() }, config.delay)
        handler.postDelayed(refresh, REFRESH_MS)
    }

    private fun preview() =
        AmbientEngine.apply(
            applicationContext,
            config.copy(enabled = true, screen = config.screen && ScreenFrames.capturing),
        )

    private fun choose(next: AmbientPattern) {
        pattern.pattern = next
        patterns.forEach { (choice, button) -> button.isSelected = choice == next }
    }

    private fun holdBack(change: Long) {
        val milliseconds = (config.delay + change).coerceIn(0, AmbientStore.DELAY_LIMIT)
        config = config.copy(delay = milliseconds)
        AmbientStore.update(this) { it.put("delayMs", milliseconds) }
        delay.text = delayLabel()
        preview()
    }

    private fun delayLabel() = "Hold back lights  ${config.delay} ms"

    private fun card() =
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(24), dp(20), dp(24), dp(20))
            background = rounded(CARD, 20)
            addView(stats)
            addView(
                row(
                    AmbientPattern.entries.map { choice ->
                        button(choice.label) { choose(choice) }.also { patterns[choice] = it }
                    }
                )
            )
            delay =
                TextView(context).apply {
                    text = delayLabel()
                    textSize = 14f
                    gravity = Gravity.CENTER
                    setTextColor(INK)
                }
            addView(
                row(
                    listOf(
                        button("−") { holdBack(-DELAY_STEP) }.apply { contentDescription = "Less delay" },
                        delay,
                        button("+") { holdBack(DELAY_STEP) }.apply { contentDescription = "More delay" },
                        button("Close") { finish() },
                    )
                )
            )
        }

    private fun row(views: List<TextView>) =
        LinearLayout(this).apply {
            setPadding(0, dp(12), 0, 0)
            clipToPadding = false
            views.forEachIndexed { index, view ->
                val weight = if (view.isClickable) 1f else 3f
                addView(
                    view,
                    LinearLayout.LayoutParams(0, dp(40), weight).apply { marginStart = if (index == 0) 0 else dp(8) },
                )
            }
        }

    private fun button(label: String, action: () -> Unit) =
        TextView(this).apply {
            text = label
            textSize = 14f
            gravity = Gravity.CENTER
            isFocusable = true
            isClickable = true
            setTextColor(
                ColorStateList(
                    arrayOf(intArrayOf(android.R.attr.state_focused), intArrayOf()),
                    intArrayOf(CARD, INK),
                )
            )
            background =
                StateListDrawable().apply {
                    addState(intArrayOf(android.R.attr.state_focused), rounded(INK, 20))
                    addState(intArrayOf(android.R.attr.state_pressed), rounded(PRESSED, 20))
                    addState(intArrayOf(android.R.attr.state_selected), rounded(SELECTED, 20))
                    addState(intArrayOf(), rounded(BUTTON, 20))
                }
            setOnClickListener { action() }
        }

    private fun rounded(color: Int, radius: Int) =
        GradientDrawable().apply {
            setColor(color)
            cornerRadius = dp(radius).toFloat()
        }

    private fun dp(size: Int) = (size * resources.displayMetrics.density).toInt()

    companion object {
        private const val CARD_WIDTH = 460
        private const val REFRESH_MS = 100L
        private const val REACH_MS = 2000L
        private const val DELAY_STEP = 10L
        private const val INK = 0xFFF4F4F6.toInt()
        private const val CARD = 0xFF14141A.toInt()
        private const val BUTTON = 0xFF26262F.toInt()
        private const val PRESSED = 0xFF3A3A46.toInt()
        private const val SELECTED = 0xFF4A4A5C.toInt()
        private var finished: (() -> Unit)? = null

        fun open(context: Context, done: () -> Unit) {
            finished?.invoke()
            finished = done
            context.startActivity(
                Intent(context, AmbientTestActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
        }
    }
}
