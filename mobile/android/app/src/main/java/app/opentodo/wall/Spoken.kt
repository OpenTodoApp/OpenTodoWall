package app.opentodo.wall

import android.graphics.Rect
import android.os.Bundle
import android.view.MotionEvent
import android.view.View
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityManager
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityNodeProvider
import app.opentodo.wall.core.Point

/** The cards of the board, for somebody who listens: each can be reached and pressed by itself. */
class Spoken(private val board: BoardView) : AccessibilityNodeProvider() {
    /** The numbers the system calls the cards by. */
    private val numbers = HashMap<String, Int>()
    private var focused = View.NO_ID
    private var hovered = View.NO_ID
    private val isOn get() = board.context.getSystemService(AccessibilityManager::class.java).isEnabled
    private fun number(id: String) = numbers.getOrPut(id) { numbers.size + 1 }

    @Suppress("DEPRECATION") // the new way begins with Android 11
    override fun createAccessibilityNodeInfo(n: Int): AccessibilityNodeInfo? {
        val all = board.toSpeak()
        if (n == View.NO_ID) {
            val info = AccessibilityNodeInfo.obtain(board)
            board.onInitializeAccessibilityNodeInfo(info)
            for ((c, _) in all) info.addChild(board, number(c.id))
            return info
        }
        val (c, box) = all.firstOrNull { number(it.first.id) == n } ?: return null
        val at = IntArray(2).also(board::getLocationOnScreen)
        return AccessibilityNodeInfo.obtain(board, n).apply {
            packageName = board.context.packageName
            className = "android.widget.Button"
            setParent(board)
            text = Words.spoken(board.context, c, board.desk.store)
            isSelected = c.id in board.desk.selected
            isClickable = true
            isFocusable = true
            isEnabled = true
            isVisibleToUser = true
            isAccessibilityFocused = focused == n
            setBoundsInScreen(Rect(box.x.toInt() + at[0], box.y.toInt() + at[1], box.right.toInt() + at[0], box.bottom.toInt() + at[1]))
            addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_CLICK)
            addAction(if (focused == n) AccessibilityNodeInfo.AccessibilityAction.ACTION_CLEAR_ACCESSIBILITY_FOCUS else AccessibilityNodeInfo.AccessibilityAction.ACTION_ACCESSIBILITY_FOCUS)
        }
    }

    override fun performAction(n: Int, action: Int, arguments: Bundle?): Boolean {
        if (n == View.NO_ID) return board.performAccessibilityAction(action, arguments)
        when (action) {
            AccessibilityNodeInfo.ACTION_CLICK -> board.press(board.toSpeak().firstOrNull { number(it.first.id) == n }?.first ?: return false)
            AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS -> {
                focused = n
                say(n, AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUSED)
            }
            AccessibilityNodeInfo.ACTION_CLEAR_ACCESSIBILITY_FOCUS -> {
                focused = View.NO_ID
                say(n, AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUS_CLEARED)
            }
            else -> return false
        }
        board.invalidate()
        return true
    }

    @Suppress("DEPRECATION")
    private fun say(n: Int, type: Int) {
        if (!isOn) return
        val e = AccessibilityEvent.obtain(type)
        e.packageName = board.context.packageName
        e.setSource(board, n)
        board.parent?.requestSendAccessibilityEvent(board, e)
    }

    fun changed() { if (isOn) board.sendAccessibilityEvent(AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED) }

    /** A finger looks for what is under it. */
    fun hover(e: MotionEvent, p: Point): Boolean {
        if (!isOn || !board.context.getSystemService(AccessibilityManager::class.java).isTouchExplorationEnabled) return false
        val now = if (e.action == MotionEvent.ACTION_HOVER_EXIT) View.NO_ID else board.spokenAt(p)?.let { number(it.id) } ?: View.NO_ID
        if (now == hovered) return now != View.NO_ID
        val was = hovered
        hovered = now
        if (now != View.NO_ID) say(now, AccessibilityEvent.TYPE_VIEW_HOVER_ENTER)
        if (was != View.NO_ID) say(was, AccessibilityEvent.TYPE_VIEW_HOVER_EXIT)
        return true
    }
}
