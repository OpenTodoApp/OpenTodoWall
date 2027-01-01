package app.opentodo.wall

import android.graphics.Canvas
import android.graphics.Picture
import android.graphics.RenderNode
import android.os.Build

/**
 * What was drawn once, to be drawn again on each frame: the graphics chip moves and stretches it, and it stays sharp. It is made on
 * any thread, in units of the wall, from a corner of `w` by `h`.
 */
class Recording(w: Int, h: Int, onChip: Boolean, draw: (Canvas) -> Unit) {
    private val node = if (onChip && Build.VERSION.SDK_INT >= 29) RenderNode("wall").apply {
        setPosition(0, 0, w, h)
        clipToBounds = false
        draw(beginRecording(w, h))
        endRecording()
    } else null
    private val picture = if (node == null) Picture().apply {
        draw(beginRecording(w, h))
        endRecording()
    } else null

    /** Says whether it could: the chip forgets what is off the screen, as while the app is away. */
    fun draw(g: Canvas): Boolean {
        picture?.draw(g)
        if (Build.VERSION.SDK_INT < 29 || node == null) return true
        if (!node.hasDisplayList() || !g.isHardwareAccelerated) return false
        g.drawRenderNode(node)
        return true
    }
}
