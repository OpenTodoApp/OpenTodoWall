package app.opentodo.wall

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.drag
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.PointerInputScope
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import app.opentodo.wall.core.Box
import app.opentodo.wall.core.Card
import app.opentodo.wall.core.part
import app.opentodo.wall.core.whole
import kotlin.math.abs

/** The whole picture of a card, with a frame around the part that stays. `done` is told that part, as a box in the whole picture. */
@Composable
fun Cropper(pictures: Pictures, card: Card, close: () -> Unit, done: (Box) -> Unit) = Dialog(close, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
    val all = card.whole
    /** The part that stays, in parts of the whole. */
    var part by remember { mutableStateOf(card.part) }
    var isHeld by remember { mutableStateOf(false) }
    val name = stringResource(R.string.the_part_that_stays)
    /** Where the whole picture is on the screen. */
    fun Density.place(room: Size): Rect {
        val free = Size(room.width - 48.dp.toPx(), room.height - 48.dp.toPx())
        val k = minOf(free.width / all.w, free.height / all.h)
        val size = Size((all.w * k).toFloat(), (all.h * k).toFloat())
        return Rect(Offset((room.width - size.width) / 2, (room.height - size.height) / 2), size)
    }
    fun Rect.frame(p: Box) = Rect(Offset(left + (p.x * width).toFloat(), top + (p.y * height).toFloat()), Size((p.w * width).toFloat(), (p.h * height).toFloat()))

    suspend fun PointerInputScope.follow() = awaitEachGesture {
        val down = awaitFirstDown()
        val place = place(Size(size.width.toFloat(), size.height.toFloat()))
        val (was, frame) = part to place.frame(part)
        /** The edge under the finger: -1 and 1 for the first and the last, 0 for none. */
        fun edge(v: Float, from: Float, to: Float): Int {
            val reach = minOf(32.dp.toPx(), (to - from) / 3 + 24.dp.toPx())
            return if (abs(v - from) < reach && abs(v - from) <= abs(v - to)) -1 else if (abs(v - to) < reach) 1 else 0
        }
        val (x, y) = edge(down.position.x, frame.left, frame.right) to edge(down.position.y, frame.top, frame.bottom)
        fun along(at: Double, size: Double, edge: Int, by: Double, least: Double): Pair<Double, Double> = when (edge) {
            -1 -> (at + by).coerceIn(0.0, at + size - least).let { it to at + size - it }
            1 -> at to (at + size + by).coerceIn(at + least, maxOf(at + least, 1.0)) - at
            else -> if (x == 0 && y == 0) (at + by).coerceIn(0.0, maxOf(0.0, 1 - size)) to size else at to size
        }
        isHeld = true
        drag(down.id) {
            it.consume()
            val by = it.position - down.position
            val least = 40.dp.toPx().toDouble()
            val (px, pw) = along(was.x, was.w, x, (by.x / place.width).toDouble(), minOf(least / place.width, 1.0 / 3, was.w))
            val (py, ph) = along(was.y, was.h, y, (by.y / place.height).toDouble(), minOf(least / place.height, 1.0 / 3, was.h))
            part = Box(px, py, pw, ph)
        }
        isHeld = false
    }

    Column(Modifier.fillMaxSize().background(Color.Black).safeDrawingPadding()) {
        Canvas(Modifier.weight(1f).fillMaxWidth().pointerInput(Unit) { follow() }.testTag("crop").semantics { contentDescription = name }) {
            pictures.come
            val place = place(size)
            val r = place.frame(part)
            pictures.image(card.picture, place.width.toDouble())?.let {
                drawImage(
                    it.asImageBitmap(), dstOffset = IntOffset(place.left.toInt(), place.top.toInt()), dstSize = IntSize(place.width.toInt(), place.height.toInt()),
                    filterQuality = FilterQuality.Medium,
                )
            }
            val shade = Color.Black.copy(alpha = 0.55f)
            drawRect(shade, place.topLeft, Size(place.width, r.top - place.top))
            drawRect(shade, Offset(place.left, r.bottom), Size(place.width, place.bottom - r.bottom))
            drawRect(shade, Offset(place.left, r.top), Size(r.left - place.left, r.height))
            drawRect(shade, Offset(r.right, r.top), Size(place.right - r.right, r.height))
            if (isHeld) for (i in 1..2) {
                val (x, y) = r.left + r.width * i / 3 to r.top + r.height * i / 3
                drawLine(Color.White.copy(alpha = 0.5f), Offset(x, r.top), Offset(x, r.bottom), 1.dp.toPx())
                drawLine(Color.White.copy(alpha = 0.5f), Offset(r.left, y), Offset(r.right, y), 1.dp.toPx())
            }
            drawRect(Color.White, r.topLeft, r.size, style = Stroke(2.dp.toPx()))
            for (p in listOf(r.topLeft, r.topRight, r.bottomLeft, r.bottomRight)) drawCircle(Color.White, 7.dp.toPx(), p)
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp), Arrangement.SpaceBetween) {
            TextButton(close) { Text(stringResource(R.string.cancel), color = Color.White) }
            TextButton({ part = Box(0.0, 0.0, 1.0, 1.0) }) { Text(stringResource(R.string.whole_picture), color = Color.White) }
            TextButton({
                close()
                done(Box(part.x * all.w, part.y * all.h, part.w * all.w, part.h * all.h))
            }) { Text(stringResource(R.string.done), color = Color.White) }
        }
    }
}
