package net.foxytail.media.ambient

import android.app.Activity
import android.app.AlertDialog
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import net.foxytail.media.R
import org.json.JSONObject

internal class AmbientPlayerDialog(private val activity: Activity) {
    private var dialog: AlertDialog? = null

    val available get() = AmbientStore.config(activity)?.targets?.isNotEmpty() == true

    fun open() {
        close()
        val config = AmbientStore.config(activity) ?: return
        val current = if (!config.enabled) 0 else if (config.screen) 2 else 1
        val padding = (24 * activity.resources.displayMetrics.density).toInt()
        val label = TextView(activity).apply { text = brightnessLabel(config.brightness) }
        val brightness =
            SeekBar(activity).apply {
                max = 9
                progress = Math.round(config.brightness * 10) - 1
                setOnSeekBarChangeListener(
                    object : SeekBar.OnSeekBarChangeListener {
                        override fun onProgressChanged(bar: SeekBar, progress: Int, fromUser: Boolean) {
                            label.text = brightnessLabel((progress + 1) / 10f)
                            if (fromUser) change { it.put("brightness", (progress + 1) * 10) }
                        }
                        override fun onStartTrackingTouch(bar: SeekBar) = Unit
                        override fun onStopTrackingTouch(bar: SeekBar) = Unit
                    }
                )
            }
        dialog =
            AlertDialog.Builder(activity)
                .setTitle(R.string.ambient_light)
                .setSingleChoiceItems(arrayOf("Off", "Foxytail", "Whole screen"), current) { _, index ->
                    change { it.put("enabled", index != 0).put("mode", if (index == 2) "screen" else "foxytail") }
                    if (index == 2 && !ScreenFrames.capturing) ScreenConsentActivity.open(activity) {}
                }
                .setView(
                    LinearLayout(activity).apply {
                        orientation = LinearLayout.VERTICAL
                        setPadding(padding, padding / 2, padding, 0)
                        addView(label)
                        addView(brightness)
                    }
                )
                .setNegativeButton("Close", null)
                .create()
                .also { shown ->
                    shown.show()
                    shown.listView.setSelection(current)
                    shown.listView.requestFocus()
                }
    }

    fun close() {
        dialog?.dismiss()
        dialog = null
    }

    private fun brightnessLabel(value: Float) = "Brightness ${Math.round(value * 100)}%"

    private fun change(edit: (JSONObject) -> Unit) {
        AmbientEngine.apply(activity.applicationContext, AmbientStore.update(activity, edit))
    }
}
