package app.opentodo.wall

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.opentodo.wall.core.Card
import app.opentodo.wall.core.addAside
import app.opentodo.wall.core.badge
import app.opentodo.wall.core.bare
import app.opentodo.wall.core.begin
import app.opentodo.wall.core.headline
import app.opentodo.wall.core.remove
import app.opentodo.wall.core.styleOf
import kotlinx.coroutines.delay

/** Beside the wall: what has no place on it yet, the last first. One that is pressed goes on the wall. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TraySheet(session: Session, desk: Desk, show: () -> Unit, close: () -> Unit) {
    val store = session.store
    var isAdding by remember { mutableStateOf(false) }
    ModalBottomSheet(close, containerColor = colours.wall.color) {
        session.version
        val cards = store.asideOf(desk.wall)
        Row(Modifier.padding(start = 24.dp, end = 12.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.unsorted), Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.titleLarge)
            Key(R.drawable.ic_plus, R.string.add, Modifier.testTag("keep aside")) { isAdding = true }
        }
        if (cards.isEmpty()) Column(Modifier.fillMaxWidth().padding(32.dp, 24.dp, 32.dp, 48.dp), Arrangement.spacedBy(12.dp), Alignment.CenterHorizontally) {
            Symbol(R.drawable.ic_tray, size = 40.dp, tint = colours.muted.color)
            Text(stringResource(R.string.nothing_waits), style = MaterialTheme.typography.titleMedium)
            Text(stringResource(R.string.keep_what_has_no_place), color = colours.muted.color, textAlign = TextAlign.Center)
        }
        LazyColumn(contentPadding = PaddingValues(16.dp, 4.dp, 16.dp, 24.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(cards, { it.id }) { c ->
                Waiting(session, c, Modifier.animateItem(), {
                    show()
                    close()
                    session.launch { delay(250); desk.putDown(c.id) }
                }) { store.remove(listOf(c)) }
            }
        }
    }
    if (isAdding) CaptureSheet(session, Way.text, desk.wall, { store.addAside(it, desk.wall) }) { isAdding = false }
}

@Composable
private fun Waiting(session: Session, c: Card, modifier: Modifier, place: () -> Unit, delete: () -> Unit) =
    Surface(modifier.fillMaxWidth(), RoundedCornerShape(14.dp), colours.surface.color) {
        Row(Modifier.clickable(onClickLabel = stringResource(R.string.put_it_on_the_wall), role = Role.Button, onClick = place).padding(start = 10.dp, top = 10.dp, bottom = 10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            CardPicture(session, c, Modifier.size(56.dp).clip(RoundedCornerShape(10.dp)))
            Column(Modifier.weight(1f)) {
                val words = bare(listOf(c.text, c.caption).flatMap { it.split('\n') }.map { styleOf(it).second }.filter { it.isNotBlank() }.joinToString("\n")).replace("\t", "  ")
                Text(words.ifEmpty { c.url.ifEmpty { stringResource(Words.name(c.type)) } }, maxLines = 2, overflow = TextOverflow.Ellipsis)
                c.headline?.let { Text(it, maxLines = 1, overflow = TextOverflow.Ellipsis, color = colours.muted.color, style = MaterialTheme.typography.bodySmall) }
            }
            Key(R.drawable.ic_trash, R.string.delete, tint = colours.muted.color, act = delete)
        }
    }

/** The person's own templates, on an empty wall. */
@Composable
fun Own(session: Session, desk: Desk) {
    val context = LocalContext.current
    val store = session.store
    val all = store.templates().filter { it.id != store.trail(desk.wall).first() }
    if (all.isEmpty()) return
    val shape = RoundedCornerShape(12.dp)
    val newWall = stringResource(R.string.new_wall)
    Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 24.dp), Arrangement.spacedBy(12.dp)) {
        for (t in all) {
            val title = Words.title(context, t.title)
            val said = stringResource(R.string.begin_from, title)
            Column(
                Modifier.width(148.dp).clip(shape).clickable(role = Role.Button) {
                    store.begin(desk.wall, t.id, named = store.title(desk.wall).let { it.isEmpty() || it == newWall })
                    desk.board?.fit()
                }.semantics(mergeDescendants = true) { contentDescription = said },
                Arrangement.spacedBy(8.dp),
            ) {
                WallPicture(session, t.id, Modifier.fillMaxWidth().height(112.dp).clip(shape).border(1.dp, colours.line.color, shape))
                Row(Modifier.padding(bottom = 4.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
                    BadgeMark(t.badge, 22.dp)
                    Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.titleSmall)
                }
            }
        }
    }
}

/** A word on what was done, for a moment. */
@Composable
fun Told(session: Session, modifier: Modifier) {
    val now = session.told
    var last by remember { mutableIntStateOf(R.string.done) }
    if (now != null) last = now
    AnimatedVisibility(now != null, modifier, fadeIn(), fadeOut()) {
        Floating(Modifier.widthIn(max = 420.dp).semantics { liveRegion = LiveRegionMode.Polite }) {
            Text(stringResource(last), Modifier.padding(14.dp, 12.dp), textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium)
        }
    }
}
