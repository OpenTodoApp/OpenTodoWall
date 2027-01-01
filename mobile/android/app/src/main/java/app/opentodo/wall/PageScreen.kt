package app.opentodo.wall

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import app.opentodo.wall.core.Card
import app.opentodo.wall.core.Metrics
import app.opentodo.wall.core.Point
import app.opentodo.wall.core.Style
import app.opentodo.wall.core.Type as Kinds
import app.opentodo.wall.core.bare
import app.opentodo.wall.core.box
import app.opentodo.wall.core.height
import app.opentodo.wall.core.linesOf
import app.opentodo.wall.core.link
import app.opentodo.wall.core.partsOf
import app.opentodo.wall.core.tick
import app.opentodo.wall.core.words
import app.opentodo.wall.core.wordsTop
import kotlin.math.abs

/** A wall read from top to bottom, as wide as the phone. */
@Composable
fun PageScreen(session: Session, desk: Desk, show: (Card) -> Unit) = BoxWithConstraints(Modifier.fillMaxSize().safeDrawingPadding(), Alignment.TopCenter) {
    session.version
    val width = minOf(maxWidth.value - 32.0, 620.0)
    val parts = partsOf(session.store.cardsOf(desk.wall))
    LazyColumn(Modifier.width(width.dp), contentPadding = PaddingValues(top = 72.dp, bottom = 40.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        for (part in parts) {
            part.zone?.takeIf { it.text.isNotEmpty() }?.let { z ->
                item(z.id) { Text(z.text, Modifier.padding(top = 22.dp).semantics { heading() }, style = MaterialTheme.typography.headlineSmall) }
            }
            for (cards in part.blocks) item(cards.first().id) { Block(session, desk, cards, width, show) }
        }
    }
}

/** Pictures that follow one another stand side by side. */
@Composable
private fun Block(session: Session, desk: Desk, cards: List<Card>, width: Double, show: (Card) -> Unit) {
    if (cards.size == 1) {
        val c = cards[0]
        return One(session, desk, c, if (c.type == Kinds.image || c.type == Kinds.ink || c.type == Kinds.palette) minOf(width, maxOf(c.w, 200.0)) else width, show)
    }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (pair in cards.chunked(2)) {
            // As high as one another, so that both are seen whole.
            val shares = pair.map { it.w / maxOf(1.0, it.height) }
            val h = minOf((width - (pair.size - 1) * 8) / shares.sum(), 420.0)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { pair.forEachIndexed { n, c -> One(session, desk, c, h * shares[n], show) } }
        }
    }
}

@Composable
private fun One(session: Session, desk: Desk, c: Card, width: Double, show: (Card) -> Unit) {
    val context = LocalContext.current
    val store = session.store
    val wide = c.copy(x = 0.0, y = 0.0, w = width, h = if (c.h > 0) c.h * width / c.w else 0.0)
    var menu by remember { mutableStateOf(false) }
    fun tapped(at: Offset?) {
        at?.let { wide.link(Point(it.x.toDouble(), it.y.toDouble())) }?.let { return browse(context, it) }
        when (c.type) {
            Kinds.wall -> desk.went(c.to)
            Kinds.image, Kinds.file -> desk.open = c
            Kinds.table -> desk.table = c
            Kinds.link -> browse(context, c.url)
            else -> {
                val line = if (at == null || at.x > 56) null else linesOf(wide.words(Day::short), wide.w - 2 * Metrics.PAD_X, wide.size)
                    .firstOrNull { it.first && (it.style == Style.todo || it.style == Style.done) && abs(at.y - wide.wordsTop - it.y - it.height / 2) < 16 }
                if (line != null) store.tick(c, line.source) else show(c)
            }
        }
    }
    val spoken = Words.spoken(context, c, store)
    Box {
        Drawn(
            session, wide,
            Modifier.pointerInput(c) { detectTapGestures(onLongPress = { menu = true }) { tapped(Offset(it.x / density, it.y / density)) } }
                .semantics { contentDescription = spoken; role = Role.Button; onClick { tapped(null); true } },
        )
        DropdownMenu(menu, { menu = false }) {
            Choice(R.string.show_on_the_wall, R.drawable.ic_wall) { menu = false; show(c) }
            Choice(R.string.comment, R.drawable.ic_comment) { menu = false; desk.talking = c }
            if (c.text.isNotEmpty()) Choice(R.string.copy_the_words, R.drawable.ic_copy) { menu = false; copy(context, bare(c.text)) }
        }
    }
}

/** One card, drawn as the board draws it. */
@Composable
private fun Drawn(session: Session, card: Card, modifier: Modifier) {
    val c = colours
    session.pictures.come
    val sight = remember(card, session.version) { Sight.only(session.store, card) }
    Canvas(modifier.size(card.w.dp, card.height.dp)) {
        drawIntoCanvas {
            val g = it.nativeCanvas
            g.save()
            g.scale(density, density)
            Painter(g, density.toDouble(), c, session.pictures, sight).card(card, card.box)
            g.restore()
        }
    }
}
