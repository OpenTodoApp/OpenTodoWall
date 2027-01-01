package app.opentodo.wall

import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Shader
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidPath
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.opentodo.wall.core.Badge
import app.opentodo.wall.core.badge
import java.util.concurrent.ConcurrentHashMap

/** The symbols and the colours of walls, drawn and chosen. */
object Badges {
    private val paths = ConcurrentHashMap<String, Path>()
    private fun sign(name: String): Path = paths.getOrPut(name) { PathParser().parsePathString(Badge.signs.getValue(name)).toPath().asAndroidPath() }

    /** One with its corner at x, y. Without a ground, it is the symbol alone, in a colour. */
    fun paint(g: Canvas, b: Badge, x: Double, y: Double, size: Double, alone: Int? = null) {
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        g.save()
        g.translate(x.toFloat(), y.toFloat())
        (size / 24).toFloat().let { g.scale(it, it) }
        if (alone == null) {
            val (top, bottom) = Badge.colours.getValue(b.colour)
            p.shader = LinearGradient(0f, 0f, 0f, 24f, hex(top), hex(bottom), Shader.TileMode.CLAMP)
            g.drawRoundRect(0f, 0f, 24f, 24f, 7f, 7f, p)
            p.shader = null
        }
        g.translate(4.8f, 4.8f)
        g.scale(0.6f, 0.6f)
        p.color = alone ?: -1
        p.style = Paint.Style.STROKE
        p.strokeWidth = 2.4f
        p.strokeCap = Paint.Cap.ROUND
        p.strokeJoin = Paint.Join.ROUND
        g.drawPath(sign(b.sign), p)
        g.restore()
    }

    val colours = mapOf(
        "red" to R.string.red,
        "orange" to R.string.orange,
        "yellow" to R.string.yellow,
        "green" to R.string.green,
        "teal" to R.string.teal,
        "blue" to R.string.blue,
        "purple" to R.string.purple,
        "pink" to R.string.pink,
        "grey" to R.string.grey,
    )
    val signs = mapOf(
        "wall" to R.string.sign_wall,
        "home" to R.string.sign_home,
        "heart" to R.string.sign_heart,
        "star" to R.string.sign_star,
        "flag" to R.string.sign_flag,
        "bulb" to R.string.sign_bulb,
        "camera" to R.string.sign_camera,
        "palette" to R.string.sign_palette,
        "film" to R.string.sign_film,
        "music" to R.string.sign_music,
        "book" to R.string.sign_book,
        "pen" to R.string.sign_pen,
        "code" to R.string.sign_code,
        "chart" to R.string.sign_chart,
        "task" to R.string.sign_task,
        "plane" to R.string.sign_plane,
        "place" to R.string.sign_place,
        "leaf" to R.string.sign_leaf,
        "sun" to R.string.sign_sun,
        "coffee" to R.string.sign_coffee,
        "bag" to R.string.sign_bag,
        "gift" to R.string.sign_gift,
        "shirt" to R.string.sign_shirt,
        "person" to R.string.sign_person,
    )
}

@Composable
fun BadgeMark(b: Badge, size: Dp = 20.dp, modifier: Modifier = Modifier, alone: Color? = null) = Canvas(modifier.size(size)) {
    drawIntoCanvas { Badges.paint(it.nativeCanvas, b, 0.0, 0.0, this.size.width.toDouble(), alone?.let { c -> (c.value shr 32).toInt() }) }
}

/** How a wall is known: its colour and its symbol, changed as they are tapped. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LookSheet(session: Session, wall: String, close: () -> Unit) =
    ModalBottomSheet(close, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = colours.surface.color) {
        session.version
        val store = session.store
        val now = store.state.walls[wall].badge
        val round = RoundedCornerShape(14.dp)
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, bottom = 24.dp), Arrangement.spacedBy(16.dp), Alignment.CenterHorizontally) {
            BadgeMark(now, 64.dp)
            Text(Words.title(androidx.compose.ui.platform.LocalContext.current, store.title(wall)), style = MaterialTheme.typography.titleLarge)
            Row(Modifier.selectableGroup().fillMaxWidth(), Arrangement.Center) {
                for ((colour, name) in Badges.colours) {
                    val said = stringResource(name)
                    val isOn = now.colour == colour
                    Box(
                        Modifier.weight(1f, fill = false).size(40.dp, 48.dp).clip(CircleShape).selectable(isOn, role = Role.RadioButton) { store.edit { it.wall(wall, "color" to colour) } }
                            .semantics { contentDescription = said },
                        Alignment.Center,
                    ) {
                        if (isOn) Box(Modifier.size(36.dp).border(2.5.dp, colours.text.color, CircleShape))
                        Box(Modifier.size(26.dp).background(hex(Badge.colours.getValue(colour).second).color, CircleShape))
                    }
                }
            }
            Column(Modifier.selectableGroup()) {
                for (some in Badges.signs.entries.chunked(6)) Row {
                    for ((sign, name) in some) {
                        val said = stringResource(name)
                        val isOn = now.sign == sign
                        Box(
                            Modifier.size(54.dp).clip(round).selectable(isOn, role = Role.RadioButton) { store.edit { it.wall(wall, "icon" to if (sign == "wall") "" else sign) } }
                                .semantics { contentDescription = said },
                            Alignment.Center,
                        ) { BadgeMark(Badge(sign, now.colour), 40.dp, alone = if (isOn) null else colours.text.color) }
                    }
                }
            }
        }
    }
