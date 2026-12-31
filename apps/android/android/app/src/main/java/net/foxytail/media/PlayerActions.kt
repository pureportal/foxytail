package net.foxytail.media

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.view.View
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.ImageButton
import android.widget.TextView
import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.media3.ui.PlayerView

internal class PlayerAction(
    @param:StringRes val label: Int,
    @param:DrawableRes var icon: Int,
    val place: Place,
    val open: () -> Unit,
) {
    enum class Place {
        BAR,
        WIDE_BAR,
        MENU,
    }

    var available = false
    var enabled = true
}

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class PlayerActions(private val activity: Activity, view: PlayerView) {
    private val density = activity.resources.displayMetrics.density
    private val bar = view.findViewById<ViewGroup>(androidx.media3.ui.R.id.exo_basic_controls)
    private val actions = mutableListOf<PlayerAction>()
    private val buttons = linkedMapOf<PlayerAction, ImageButton>()
    private val more = button(R.string.playback_more, ::openMenu)
    private var menu: AlertDialog? = null
    private var wide = activity.resources.configuration.screenWidthDp >= WIDE_DP

    init {
        more.setImageResource(R.drawable.playback_more)
        bar.addView(more)
        view.addOnLayoutChangeListener { _, left, _, right, _, _, _, _, _ ->
            val fits = right - left >= WIDE_DP * density
            if (fits != wide) {
                wide = fits
                view.post(::update)
            }
        }
    }

    fun add(
        @StringRes label: Int,
        @DrawableRes icon: Int,
        place: PlayerAction.Place,
        open: () -> Unit,
    ): PlayerAction {
        val action = PlayerAction(label, icon, place, open)
        actions += action
        if (place != PlayerAction.Place.MENU) {
            val button = button(label, open)
            bar.addView(button, buttons.size)
            buttons[action] = button
        }
        return action
    }

    fun update() {
        buttons.forEach { (action, button) ->
            button.setImageResource(action.icon)
            button.isEnabled = action.enabled
            button.visibility = if (action.available && inBar(action)) View.VISIBLE else View.GONE
        }
        more.visibility = if (menuActions().isEmpty()) View.GONE else View.VISIBLE
    }

    fun close() {
        menu?.dismiss()
        menu = null
    }

    private fun inBar(action: PlayerAction) =
        when (action.place) {
            PlayerAction.Place.BAR -> true
            PlayerAction.Place.WIDE_BAR -> wide
            PlayerAction.Place.MENU -> false
        }

    private fun menuActions() = actions.filter { it.available && !inBar(it) }

    private fun openMenu() {
        close()
        val entries = menuActions()
        val builder = AlertDialog.Builder(activity)
        menu =
            builder
                .setAdapter(MenuEntries(builder.context, entries)) { _, which ->
                    menu = null
                    entries[which].open()
                }
                .setNegativeButton("Close", null)
                .create()
                .also { it.showList() }
    }

    private fun button(@StringRes label: Int, open: () -> Unit) =
        ImageButton(activity, null, 0, androidx.media3.ui.R.style.ExoStyledControls_Button_Bottom)
            .apply {
                contentDescription = activity.getString(label)
                visibility = View.GONE
                setOnClickListener { open() }
            }

    private inner class MenuEntries(context: Context, entries: List<PlayerAction>) :
        ArrayAdapter<PlayerAction>(context, android.R.layout.simple_list_item_1, entries) {
        override fun areAllItemsEnabled() = false

        override fun isEnabled(position: Int) = getItem(position)!!.enabled

        override fun getView(position: Int, recycled: View?, parent: ViewGroup): View {
            val entry = getItem(position)!!
            return (super.getView(position, recycled, parent) as TextView).apply {
                setText(entry.label)
                isEnabled = entry.enabled
                compoundDrawablePadding = (ICON_GAP_DP * density).toInt()
                compoundDrawableTintList = textColors
                setCompoundDrawablesRelativeWithIntrinsicBounds(entry.icon, 0, 0, 0)
            }
        }
    }

    private companion object {
        const val WIDE_DP = 480
        const val ICON_GAP_DP = 20
    }
}
