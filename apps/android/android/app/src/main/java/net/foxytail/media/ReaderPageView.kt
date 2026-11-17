package net.foxytail.media

import android.annotation.SuppressLint
import android.graphics.Rect
import android.graphics.text.LineBreaker
import android.os.Build
import android.text.Layout
import android.text.Selection
import android.text.Spannable
import android.text.SpannedString
import android.util.TypedValue
import android.view.ActionMode
import android.view.GestureDetector
import android.view.KeyEvent
import android.view.Menu
import android.view.MenuItem
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.events.Event
import java.util.Locale
import kotlin.math.abs
import kotlin.math.min

private const val TRANSLATE = 0x7f0f_0001
private const val EXPLAIN = 0x7f0f_0002

private class ReaderEvent(
    surfaceId: Int,
    viewId: Int,
    private val name: String,
    private val data: WritableMap,
) : Event<ReaderEvent>(surfaceId, viewId) {
    override fun getEventName() = name
    override fun getEventData() = data
    override fun canCoalesce() = false
}

@SuppressLint("ViewConstructor")
class ReaderPageView(context: ReactContext) : ViewGroup(context) {
    private val text = TextView(context)
    private var content = "[]"
    private var appearance = ReaderAppearance.initial
    private var language = ""
    private var document: ReaderDocument? = null
    private var stale = true
    private var requestedPage = 0
    private var anchor = -1
    private var page = 0
    private var pages = emptyList<IntRange>()
    private var assistant = false
    private var selectable = false
    private var active = false
    private var visible = Rect()
    private var forwardTouch = false
    private var gestureConsumed = false
    private val density = resources.displayMetrics.density

    private val gestures =
        GestureDetector(
            context,
            object : GestureDetector.SimpleOnGestureListener() {
                override fun onSingleTapConfirmed(event: MotionEvent): Boolean {
                    if (gestureConsumed) return false
                    val zone = event.x / width.coerceAtLeast(1)
                    command(
                        when {
                            zone < 0.28f -> "previous"
                            zone > 0.72f -> "next"
                            else -> "menu"
                        }
                    )
                    return true
                }

                override fun onLongPress(event: MotionEvent) {
                    gestureConsumed = true
                }

                override fun onFling(
                    first: MotionEvent?,
                    event: MotionEvent,
                    velocityX: Float,
                    velocityY: Float,
                ): Boolean {
                    val start = first ?: return false
                    val distance = event.x - start.x
                    if (gestureConsumed || abs(distance) < 48 * density || abs(velocityX) < abs(velocityY)) return false
                    gestureConsumed = true
                    command(if (distance < 0) "next" else "previous")
                    return true
                }
            },
        )

    init {
        clipChildren = true
        text.includeFontPadding = false
        text.breakStrategy = LineBreaker.BREAK_STRATEGY_HIGH_QUALITY
        text.hyphenationFrequency = Layout.HYPHENATION_FREQUENCY_NORMAL
        text.customSelectionActionModeCallback =
            object : ActionMode.Callback {
                override fun onCreateActionMode(mode: ActionMode, menu: Menu): Boolean {
                    menu.removeItem(android.R.id.selectAll)
                    if (assistant) {
                        menu.add(Menu.NONE, TRANSLATE, 0, R.string.reader_translate)
                        menu.add(Menu.NONE, EXPLAIN, 1, R.string.reader_explain)
                    }
                    return true
                }

                override fun onPrepareActionMode(mode: ActionMode, menu: Menu) = false

                override fun onActionItemClicked(mode: ActionMode, item: MenuItem): Boolean {
                    val action =
                        when (item.itemId) {
                            TRANSLATE -> "translate"
                            EXPLAIN -> "explain"
                            else -> return false
                        }
                    val start = text.selectionStart.coerceAtLeast(0)
                    val end = text.selectionEnd.coerceAtLeast(start)
                    val source = document ?: return false
                    val selected = source.plain.substring(start, end).trim()
                    mode.finish()
                    if (selected.isNotEmpty())
                        emit(
                            "topSelect",
                            Arguments.createMap().apply {
                                putString("action", action)
                                putString("text", selected.take(3000))
                                putString("context", source.paragraph(start).take(3000))
                            },
                        )
                    return true
                }

                override fun onDestroyActionMode(mode: ActionMode) = Unit
            }
        addView(text)
        applySelectable()
    }

    fun setContent(value: String) {
        if (value == content) return
        content = value
        stale = true
    }

    fun setAppearance(value: String) {
        val next = ReaderAppearance.parse(value)
        if (next == appearance) return
        appearance = next
        keepPosition()
    }

    fun setLanguage(value: String) {
        if (value == language) return
        language = value
        keepPosition()
    }

    private fun keepPosition() {
        stale = true
        if (anchor < 0) anchor = pages.getOrNull(page)?.let { lineOffset(it.first) } ?: -1
    }

    fun setPage(value: Int) {
        requestedPage = value
    }

    fun setAnchor(value: Int) {
        anchor = value
    }

    fun setAssistant(value: Boolean) {
        assistant = value
    }

    fun setSelectable(value: Boolean) {
        if (value == selectable) return
        selectable = value
        applySelectable()
        keepPosition()
    }

    fun setActive(value: Boolean) {
        if (value == active) return
        active = value
        applySelectable()
        if (active && !selectable) post { requestFocus() }
    }

    private fun applySelectable() {
        text.setTextIsSelectable(selectable)
        text.isFocusable = selectable
        isFocusable = !selectable && active
        isFocusableInTouchMode = false
        descendantFocusability = if (selectable) FOCUS_AFTER_DESCENDANTS else FOCUS_BLOCK_DESCENDANTS
    }

    fun commit() {
        if (stale) paginate() else show(requestedPage)
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        if (changed) keepPosition()
        if (stale) paginate() else show(page)
    }

    private fun lineOffset(line: Int) = text.layout?.getLineStart(line) ?: 0

    private fun columnWidth() = min(width - 2 * appearance.margin * density, appearance.maxWidth * density).toInt()

    private fun pageHeight() = (height - (appearance.top + appearance.bottom) * density).toInt()

    private fun paginate() {
        if (width == 0 || height == 0 || columnWidth() <= 0 || pageHeight() <= 0) return
        stale = false
        val size = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, appearance.size, resources.displayMetrics)
        val next = ReaderDocument(readerBlocks(content), size)
        document = next
        text.setTextSize(TypedValue.COMPLEX_UNIT_SP, appearance.size)
        text.typeface = appearance.typeface
        text.setLineSpacing(0f, appearance.spacing)
        text.setTextColor(appearance.color)
        text.highlightColor = appearance.selection
        if (language.isNotEmpty()) text.textLocale = Locale.forLanguageTag(language)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
            text.justificationMode =
                if (appearance.justify) LineBreaker.JUSTIFICATION_MODE_INTER_WORD else LineBreaker.JUSTIFICATION_MODE_NONE
        if (selectable) text.setText(next.text, TextView.BufferType.SPANNABLE)
        else text.setText(SpannedString(next.text), TextView.BufferType.NORMAL)
        text.measure(MeasureSpec.makeMeasureSpec(columnWidth(), MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED))
        val layout = text.layout ?: return
        val available = pageHeight()
        val found = ArrayList<IntRange>()
        var first = 0
        while (first < layout.lineCount) {
            val top = layout.getLineTop(first)
            var last = first
            while (last + 1 < layout.lineCount && layout.getLineBottom(last + 1) - top <= available) last++
            if (last + 1 < layout.lineCount) {
                var kept = last
                while (kept > first && next.heading(layout.getLineStart(kept))) kept--
                if (kept > first) last = kept
            }
            found.add(first..last)
            first = last + 1
        }
        if (found.isEmpty()) found.add(0..0)
        pages = found
        val target =
            when {
                anchor >= 0 -> pages.indexOfLast { layout.getLineStart(it.first) <= anchor }.coerceAtLeast(0)
                requestedPage < 0 -> pages.lastIndex
                else -> min(requestedPage, pages.lastIndex)
            }
        anchor = -1
        show(target)
        emit(
            "topPages",
            Arguments.createMap().apply {
                putArray("starts", Arguments.createArray().apply { pages.forEach { pushInt(layout.getLineStart(it.first)) } })
                putInt("page", page)
            },
        )
    }

    private fun show(index: Int) {
        val layout = text.layout ?: return
        if (pages.isEmpty()) return
        page = if (index < 0) pages.lastIndex else min(index, pages.lastIndex)
        val lines = pages[page]
        val top = layout.getLineTop(lines.first)
        val bottom = layout.getLineBottom(lines.last)
        val column = columnWidth()
        val left = (width - column) / 2
        val offset = (appearance.top * density).toInt()
        text.layout(left, offset - top, left + column, offset - top + text.measuredHeight)
        text.clipBounds = Rect(0, top, column, bottom)
        visible = Rect(left, offset, left + column, offset + bottom - top)
        if (text.hasSelection()) (text.text as? Spannable)?.let { Selection.removeSelection(it) }
        invalidate()
    }

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        if (event.actionMasked == MotionEvent.ACTION_DOWN) {
            gestureConsumed = text.hasSelection()
            forwardTouch = selectable && visible.contains(event.x.toInt(), event.y.toInt())
        }
        gestures.onTouchEvent(event)
        if (forwardTouch) super.dispatchTouchEvent(event)
        return true
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        val name =
            when (keyCode) {
                KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_PAGE_UP, KeyEvent.KEYCODE_MEDIA_REWIND -> "previous"
                KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_PAGE_DOWN, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> "next"
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_MENU -> "menu"
                KeyEvent.KEYCODE_DPAD_UP -> "up"
                KeyEvent.KEYCODE_DPAD_DOWN -> "down"
                else -> return super.onKeyDown(keyCode, event)
            }
        command(name)
        return true
    }

    private fun command(name: String) {
        emit("topCommand", Arguments.createMap().apply { putString("command", name) })
    }

    private fun emit(name: String, data: WritableMap) {
        val reactContext = context as ReactContext
        UIManagerHelper.getEventDispatcherForReactTag(reactContext, id)
            ?.dispatchEvent(ReaderEvent(UIManagerHelper.getSurfaceId(this), id, name, data))
    }
}
