package app.opentodo.wall

import android.graphics.Bitmap
import androidx.activity.compose.BackHandler
import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.opentodo.wall.core.Box
import app.opentodo.wall.core.Card
import app.opentodo.wall.core.Colour
import app.opentodo.wall.core.Kind
import app.opentodo.wall.core.Sync
import app.opentodo.wall.core.Type as Kinds
import app.opentodo.wall.core.Wall
import app.opentodo.wall.core.badge
import app.opentodo.wall.core.box
import app.opentodo.wall.core.picturePart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** All the walls, and the one that is open. */
@Composable
fun HomeScreen(model: AppModel, session: Session) {
    var place by rememberSaveable(stateSaver = androidx.compose.runtime.saveable.listSaver<Asked.Wall?, String>({ p -> p?.let { listOf(it.id) } ?: emptyList() }, { s -> s.firstOrNull()?.let { Asked.Wall(it) } })) { mutableStateOf<Asked.Wall?>(null) }
    var capture by remember { mutableStateOf<Way?>(null) }
    LaunchedEffect(model.asked) {
        when (val asked = model.asked) {
            is Asked.Capture -> capture = asked.way
            is Asked.Wall -> if (session.store.isOpen(asked.id)) place = asked
            null -> return@LaunchedEffect
        }
        model.asked = null
    }
    AnimatedContent(place, transitionSpec = {
        val isIn = targetState != null
        (fadeIn() + scaleIn(initialScale = if (isIn) 0.92f else 1.06f)) togetherWith (fadeOut() + scaleOut(targetScale = if (isIn) 1.06f else 0.92f))
    }, label = "wall") { now ->
        if (now == null) Walls(model, session, { place = it }) { capture = it } else BoardScreen(session, now) { place = null }
    }
    capture?.let { way -> CaptureSheet(session, way, place?.id) { capture = null } }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Walls(model: AppModel, session: Session, open: (Asked.Wall) -> Unit, capture: (Way) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val store = session.store
    session.version // drawn again with each change
    var query by rememberSaveable { mutableStateOf("") }
    var color by rememberSaveable { mutableStateOf<String?>(null) }
    var isFinding by rememberSaveable { mutableStateOf(false) }
    var showsAccount by rememberSaveable { mutableStateOf(false) }
    var isNew by remember { mutableStateOf(false) }
    var renaming by remember { mutableStateOf<Wall?>(null) }
    var looking by remember { mutableStateOf<Wall?>(null) }
    var deleting by remember { mutableStateOf<Wall?>(null) }
    var isPulled by remember { mutableStateOf(false) }
    fun stop() { isFinding = false; query = ""; color = null }
    BackHandler(isFinding) { stop() }

    Box(Modifier.fillMaxSize().background(colours.wall.color).windowInsetsPadding(WindowInsets.safeDrawing)) {
        Column {
            if (isFinding) Finder(query, { query = it }, ::stop) else Row(Modifier.padding(start = 20.dp, end = 8.dp, top = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.walls), Modifier.weight(1f), style = MaterialTheme.typography.headlineLarge)
                Key(R.drawable.ic_search, R.string.search, Modifier.testTag("search")) { isFinding = true }
                Key(R.drawable.ic_person, R.string.account, Modifier.testTag("account")) { showsAccount = true }
                Key(R.drawable.ic_plus, R.string.new_wall, Modifier.testTag("new wall")) { isNew = true }
            }
            PullToRefreshBox(isPulled, { scope.launch { isPulled = true; session.sync.run(); isPulled = false } }, Modifier.weight(1f)) {
                if (query.isNotBlank() || color != null || isFinding) {
                    Results(session, query, color, { color = if (color == it) null else it }, open)
                } else {
                    val walls = store.recent()
                    LazyVerticalGrid(
                        GridCells.Adaptive(if (LocalConfiguration.current.screenWidthDp < 700) 158.dp else 230.dp), Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp, 12.dp, 16.dp, 100.dp),
                        horizontalArrangement = Arrangement.spacedBy(16.dp), verticalArrangement = Arrangement.spacedBy(20.dp),
                    ) {
                        item(span = { GridItemSpan(maxLineSpan) }) { Notices(model, session) }
                        if (walls.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) {
                            Column(Modifier.padding(top = 72.dp), Arrangement.spacedBy(20.dp), Alignment.CenterHorizontally) {
                                Symbol(R.drawable.ic_wall, size = 44.dp, tint = colours.muted.color)
                                Text(stringResource(R.string.no_walls_yet), style = MaterialTheme.typography.titleLarge)
                                Box(Modifier.widthIn(max = 260.dp)) { Wide(stringResource(R.string.new_wall)) { isNew = true } }
                            }
                        }
                        items(walls, { it.first.id }) { (w, at) ->
                            Tile(session, w, at, Modifier.animateItem(), { open(Asked.Wall(w.id)) }, { renaming = w }, { looking = w }, { session.copy(w.id) }, { deleting = w })
                        }
                        val own = store.templates()
                        if (own.isNotEmpty()) item(span = { GridItemSpan(maxLineSpan) }) {
                            Text(stringResource(R.string.your_templates), Modifier.padding(top = 12.dp).semantics { heading() }, style = MaterialTheme.typography.titleLarge)
                        }
                        items(own, { it.id }) { w ->
                            Tile(session, w, store.workedOn(w.id), Modifier.animateItem(), { open(Asked.Wall(w.id)) }, { renaming = w }, { looking = w }, { open(Asked.Wall(session.copy(w.id))) }, { deleting = w })
                        }
                    }
                }
            }
        }
        Told(session, Modifier.align(Alignment.BottomCenter).padding(bottom = 76.dp))
        if (!isFinding) Catcher(Modifier.align(Alignment.BottomCenter), capture)
    }
    if (showsAccount) AccountScreen(model, session) { showsAccount = false }
    if (isNew) AskName(stringResource(R.string.new_wall), "", stringResource(R.string.create), close = { isNew = false }) { name ->
        var id = ""
        store.edit { id = it.add(Kind.wall, mapOf("title" to name, "gone" to false)) }
        open(Asked.Wall(id))
    }
    looking?.let { w -> LookSheet(session, w.id) { looking = null } }
    renaming?.let { w -> AskName(stringResource(R.string.name_of_the_wall), w.title, stringResource(R.string.save), close = { renaming = null }) { name -> store.edit { it.wall(w.id, "title" to name) } } }
    deleting?.let { w ->
        AskFirst(stringResource(R.string.delete_this_wall_ask), stringResource(R.string.it_stays_in_account), stringResource(R.string.delete), { deleting = null }) { store.edit { it.wall(w.id, "gone" to true) } }
    }
}

@Composable
fun Finder(query: String, set: (String) -> Unit, close: () -> Unit, count: Int? = null) {
    val focus = remember { FocusRequester() }
    Floating(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp)) {
        Symbol(R.drawable.ic_search, Modifier.padding(start = 12.dp), tint = colours.muted.color)
        TextField(
            query, set, Modifier.weight(1f).testTag("query").focusRequester(focus), singleLine = true,
            placeholder = { Text(stringResource(R.string.a_word_or_a_colour), color = colours.muted.color) },
            keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, imeAction = ImeAction.Search),
            colors = TextFieldDefaults.colors(
                focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent, focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent,
            ),
        )
        if (count != null) Text("$count", color = colours.muted.color)
        Key(R.drawable.ic_close, R.string.close, act = close)
    }
    LaunchedEffect(Unit) { focus.requestFocus() }
}

/** What keeps the walls from being saved, and what one can do about it. */
@Composable
private fun Notices(model: AppModel, session: Session) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    @Composable
    fun line(words: String, @DrawableRes icon: Int) = Surface(Modifier.fillMaxWidth(), RoundedCornerShape(12.dp), colours.surface.color) {
        Row(Modifier.padding(14.dp, 11.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
            Symbol(icon, size = 20.dp, tint = colours.muted.color)
            Text(words, style = MaterialTheme.typography.bodyMedium)
        }
    }
    if (session.store.broken) line(stringResource(R.string.no_room_left), R.drawable.ic_alert)
    if (session.state == Sync.State.signedOut) line(stringResource(R.string.signed_out_see_account), R.drawable.ic_alert)
    if (session.state == Sync.State.noRoom) line(stringResource(R.string.no_room), R.drawable.ic_alert)
    if (session.state == Sync.State.offline) line(stringResource(R.string.offline), R.drawable.ic_cloud_off)
    val (coming, refused) = model.waiting
    if (refused > 0) line(stringResource(R.string.refused_by_server, refused), R.drawable.ic_alert)
    if (coming > 0) line(stringResource(R.string.still_coming, coming), R.drawable.ic_cloud)
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Tile(session: Session, w: Wall, at: Long, modifier: Modifier, open: () -> Unit, rename: () -> Unit, look: () -> Unit, duplicate: () -> Unit, delete: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    val context = LocalContext.current
    val shape = RoundedCornerShape(16.dp)
    Box(modifier) {
        Column(
            Modifier.clip(shape).combinedClickable(onLongClickLabel = stringResource(R.string.more), onLongClick = { menu = true }, onClick = open),
            Arrangement.spacedBy(8.dp),
        ) {
            Box(contentAlignment = Alignment.Center) {
                WallPicture(session, w.id, Modifier.fillMaxWidth().aspectRatio(1.18f).clip(shape).border(1.dp, colours.line.color, shape))
                if (session.store.cardsOf(w.id).isEmpty()) BadgeMark(w.badge, 48.dp)
            }
            Row(Modifier.padding(start = 4.dp, bottom = 4.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
                BadgeMark(w.badge, 28.dp)
                Column {
                    Text(Words.title(context, w.title), maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.titleSmall)
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (w.pinned) Icon(painterResource(R.drawable.ic_star), stringResource(R.string.pinned), Modifier.size(13.dp), colours.muted.color)
                        Text(Words.ago(context, at), maxLines = 1, color = colours.muted.color, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
        DropdownMenu(menu, { menu = false }) {
            if (!w.template) Choice(if (w.pinned) R.string.unpin else R.string.pin, R.drawable.ic_star) { menu = false; session.store.edit { it.wall(w.id, "pinned" to !w.pinned) } }
            Choice(R.string.rename, R.drawable.ic_pencil) { menu = false; rename() }
            Choice(R.string.colour_and_symbol, R.drawable.ic_palette) { menu = false; look() }
            Choice(if (w.template) R.string.new_from_this else R.string.duplicate, R.drawable.ic_double) { menu = false; duplicate() }
            if (!w.template) Choice(R.string.save_as_a_template, R.drawable.ic_template) { menu = false; session.saveTemplate(w.id) }
            Choice(R.string.delete, R.drawable.ic_trash, isDanger = true) { menu = false; delete() }
        }
    }
}

@Composable
private fun Results(session: Session, query: String, color: String?, choose: (String) -> Unit, open: (Asked.Wall) -> Unit) {
    val context = LocalContext.current
    val store = session.store
    val found = remember(query, color, session.version) { store.find(query, color) }
    Column {
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp)) {
            for (dot in Colour.dots) {
                val name = stringResource(R.string.colour_named, dot)
                Box(
                    Modifier.size(44.dp).clip(CircleShape).clickable(role = Role.Button) { choose(dot) }.semantics { contentDescription = name; selected = color == dot }
                        .then(if (color == dot) Modifier.padding(4.dp).border(2.dp, colours.text.color, CircleShape).padding(5.dp) else Modifier.padding(9.dp))
                        .background(hex(dot).color, CircleShape).border(0.7.dp, colours.line.color, CircleShape),
                )
            }
        }
        if (found.isEmpty() && (query.isNotBlank() || color != null)) {
            Text(stringResource(R.string.nothing_found), Modifier.fillMaxWidth().padding(top = 48.dp), colours.muted.color, textAlign = TextAlign.Center)
        }
        LazyVerticalGrid(GridCells.Adaptive(320.dp), contentPadding = PaddingValues(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(found.take(200), { it.card.id }) { f ->
                Surface({ open(if (f.card.type == Kinds.wall) Asked.Wall(f.card.to) else Asked.Wall(f.card.wall, f.card.id)) }, shape = RoundedCornerShape(14.dp), color = colours.surface.color) {
                    Row(Modifier.padding(10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                        CardPicture(session, f.card, Modifier.size(56.dp).clip(RoundedCornerShape(10.dp)))
                        Column(Modifier.weight(1f)) {
                            Text(f.said.ifEmpty { stringResource(Words.name(f.card.type)) }, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Text(
                                store.trail(f.card.wall).joinToString(" › ") { Words.title(context, store.title(it)) }, maxLines = 1, overflow = TextOverflow.Ellipsis,
                                color = colours.muted.color, style = MaterialTheme.typography.bodySmall,
                            )
                        }
                    }
                }
            }
        }
    }
}

/** Something to keep, before one knows where: always under the thumb. */
@Composable
private fun Catcher(modifier: Modifier, capture: (Way) -> Unit) = Floating(modifier.padding(horizontal = 16.dp, vertical = 12.dp).widthIn(max = 560.dp).fillMaxWidth()) {
    Box(Modifier.weight(1f).heightIn(min = 52.dp).clip(RoundedCornerShape(26.dp)).clickable(role = Role.Button) { capture(Way.text) }.testTag("capture"), Alignment.CenterStart) {
        Text(stringResource(R.string.keep_something), Modifier.padding(start = 16.dp), color = colours.muted.color)
    }
    for (way in listOf(Way.photo, Way.camera, Way.voice)) Key(way.icon, way.title) { capture(way) }
}

/** A wall as it looks from afar. */
@Composable
fun WallPicture(session: Session, wall: String, modifier: Modifier) {
    val c = colours
    val scale = LocalDensity.current.density
    BoxWithConstraints(modifier.background(c.wall.color)) {
        val (w, h) = constraints.maxWidth to constraints.maxHeight
        var image by remember { mutableStateOf<Bitmap?>(null) }
        LaunchedEffect(session.version, session.pictures.come, c, w, h) {
            if (image != null) delay(120)
            val sight = Sight(session.store, wall)
            image = withContext(Dispatchers.Default) { Painter.preview(sight, wall, w, h, scale.toDouble(), c, session.pictures) }
        }
        image?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
    }
}

/** A card made to fit a small square. */
@Composable
fun CardPicture(session: Session, card: Card, modifier: Modifier) {
    val c = colours
    session.pictures.come
    val sight = remember(card) { Sight.only(session.store, card) }
    Canvas(modifier) {
        // A short card of words is a little taller here, so that its words are small enough to be read.
        val r = card.box.let { if (card.picturePart == 0.0) Box(it.x, it.y, it.w, maxOf(it.h, it.w * 0.6)) else it }
        val z = maxOf(size.width / r.w, size.height / minOf(r.h, r.w))
        drawIntoCanvas {
            val g = it.nativeCanvas
            g.save()
            g.scale(z.toFloat(), z.toFloat())
            g.translate(-r.x.toFloat(), -r.y.toFloat())
            Painter(g, z, c, session.pictures, sight).card(card, r)
            g.restore()
        }
    }
}
