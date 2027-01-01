package app.opentodo.wall

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import app.opentodo.wall.core.badge
import app.opentodo.wall.core.Align
import app.opentodo.wall.core.Ink
import app.opentodo.wall.core.Mark
import app.opentodo.wall.core.Onlooker
import app.opentodo.wall.core.Order
import app.opentodo.wall.core.Selected
import app.opentodo.wall.core.Sync
import app.opentodo.wall.core.Type as Kinds
import app.opentodo.wall.core.hasPicture
import app.opentodo.wall.core.isColumn
import app.opentodo.wall.core.links
import app.opentodo.wall.core.placeWall
import app.opentodo.wall.core.placeZone
import app.opentodo.wall.core.tasksIn
import kotlinx.coroutines.delay

fun browse(c: Context, url: String) {
    try { c.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: android.content.ActivityNotFoundException) {}
}
fun copy(c: Context, words: String, label: String = "Wall") = c.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText(label, words))

/** What cards are called among what was copied, to tell them from what another app copied after them. */
private const val CARDS = "Cards of Wall"
private fun paste(c: Context, desk: Desk) {
    val board = c.getSystemService(ClipboardManager::class.java)
    if (desk.session.clip != null && board.primaryClipDescription?.label == CARDS) return desk.paste()
    val copied = board.primaryClip ?: return
    desk.session.launch { desk.put(desk.session.cards(Incoming.of(c, copied))) }
}

/** A wall, and what one does on it. */
@Composable
fun BoardScreen(session: Session, place: Asked.Wall, home: () -> Unit) {
    val context = LocalContext.current
    val store = session.store
    val desk = remember { Desk(session, place.id) }
    val version = session.version
    var capture by remember { mutableStateOf<Way?>(null) }
    var isPage by remember { mutableStateOf(false) }
    var isMoving by remember { mutableStateOf(false) }
    var isDeleting by remember { mutableStateOf(false) }
    var isFinding by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }
    var showsSaid by remember { mutableStateOf(false) }
    var showsTray by remember { mutableStateOf(false) }

    fun stopFinding() { isFinding = false; query = ""; desk.show(null) }
    fun up() {
        desk.board?.finish()
        if (isPage) store.door(desk.wall)?.let { desk.went(it.wall) } ?: home() else if (desk.board?.leave() != true) home()
    }
    fun back() {
        when {
            desk.writing != null -> desk.board?.finish()
            isFinding -> stopFinding()
            desk.pen -> desk.draw(false)
            desk.selected.isNotEmpty() || desk.line != null -> desk.select(emptySet())
            else -> up()
        }
    }
    BackHandler(onBack = ::back)
    LaunchedEffect(version) {
        desk.board?.changed()
        if (!store.isOpen(desk.wall)) home() // deleted on another device
    }
    LaunchedEffect(Unit) {
        session.look(desk.wall)
        place.card?.let {
            if (store.card(it)?.aside == true) {
                showsTray = true
                return@let
            }
            delay(450)
            desk.board?.visit(desk.wall, it)
        }
    }
    DisposableEffect(Unit) { onDispose { session.look("") } }

    Box(Modifier.fillMaxSize().background(colours.wall.color)) {
        if (isPage) {
            PageScreen(session, desk) { card ->
                isPage = false
                session.launch { delay(120); desk.board?.visit(desk.wall, card.id) }
            }
        } else {
            val density = LocalDensity.current
            val safe = WindowInsets.safeDrawing
            val dark = colours
            val come = session.pictures.come
            val keyboard = WindowInsets.ime.getBottom(density)
            AndroidView(
                { BoardView(it, desk) }, Modifier.fillMaxSize(), onRelease = { it.close() },
                update = { v ->
                    dark; come
                    with(density) { v.room = Room(safe.getTop(density).toDp().value + 68.0, maxOf(0, safe.getBottom(density) - keyboard).toDp().value + 84.0) }
                    v.keyboard = (keyboard / density.density).toDouble() + if (keyboard > 0) 56 else 0
                    v.recolour()
                    v.ask()
                },
            )
            if (store.cardsOf(desk.wall).isEmpty() && desk.writing == null) Centred {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(20.dp)) {
                    Text(stringResource(R.string.to_begin), color = colours.muted.color)
                    Own(session, desk)
                }
            }
        }
        Box(Modifier.fillMaxSize().safeDrawingPadding().padding(horizontal = 12.dp, vertical = 6.dp)) {
            if (isFinding) {
                Finder(query, { now ->
                    query = now
                    desk.show(if (now.isBlank()) null else store.find(now).map { it.card }.filter { it.wall == desk.wall && !it.aside }.map { it.id }.toSet())
                }, ::stopFinding, desk.found?.size)
            } else {
                Above(session, desk, isPage, {
                    desk.board?.finish()
                    desk.select(emptySet())
                    isPage = it
                }, { isFinding = true }, { showsSaid = true }, { showsTray = true }, { isDeleting = true }, ::up)
            }
            val below = if (isPage || isFinding) 0 else if (desk.writing != null) 1 else if (desk.pen) 2 else if (desk.line != null) 3 else if (desk.selected.isNotEmpty()) 4 else 5
            Told(session, Modifier.align(Alignment.BottomCenter).padding(bottom = 64.dp))
            AnimatedContent(below, Modifier.align(Alignment.BottomCenter), contentAlignment = Alignment.BottomCenter, label = "below") { now ->
                when (now) {
                    1 -> Writing(desk, store.card(desk.writing?.id ?: "")?.type)
                    2 -> Pens(desk)
                    3 -> Floating {
                        session.version
                        val line = desk.lineNow
                        Key(R.drawable.ic_pencil, R.string.words_on_the_line) { desk.line?.let { desk.naming = Desk.Naming.OfLine(it) } }
                        Paints(Ink.colours.map { it to Names.ink(it) }, { colours.ink(it, "") }) { desk.drawLine("color" to it) }
                        val isDashed = line?.style == "dashed"
                        Key(R.drawable.ic_dashed, R.string.dashed, tint = (if (isDashed) colours.accentText else colours.text).color) { desk.drawLine("style" to if (isDashed) "" else "dashed") }
                        when (line?.ends) {
                            "both" -> Key(R.drawable.ic_both, R.string.two_arrows) { desk.drawLine("ends" to "none") }
                            "none" -> Key(R.drawable.ic_none, R.string.no_arrows) { desk.drawLine("ends" to "") }
                            else -> Key(R.drawable.ic_send, R.string.one_arrow) { desk.drawLine("ends" to "both") }
                        }
                        Key(R.drawable.ic_turn, R.string.the_other_way) { desk.turnLine() }
                        Key(R.drawable.ic_trash, R.string.delete) { desk.remove() }
                    }
                    4 -> Chosen(desk) { isMoving = true }
                    5 -> Tools(desk) { capture = it }
                }
            }
        }
    }

    capture?.let { way -> CaptureSheet(session, way, desk.wall, desk::put) { capture = null } }
    desk.table?.let { TableScreen(it, store) { desk.table = null } }
    desk.talking?.let { TalkSheet(session, desk.wall, it) { desk.talking = null } }
    if (showsSaid) TalkSheet(session, desk.wall, null, { desk.board?.visit(desk.wall, it) }) { showsSaid = false }
    if (showsTray) TraySheet(session, desk, { isPage = false }) { showsTray = false }
    desk.open?.let { Viewer(session, it, store.cardsOf(desk.wall)) { desk.open = null } }
    desk.cropping?.let { c -> Cropper(session.pictures, c, { desk.cropping = null }) { desk.crop(c, it) } }
    if (isMoving) Chooser(session, desk.chosen.filter { it.type == Kinds.wall }.map { it.to }.toSet(), desk.wall, { isMoving = false }) { desk.move(it) }
    if (isDeleting) AskFirst(stringResource(R.string.delete_this_wall_ask), stringResource(R.string.it_stays_in_account), stringResource(R.string.delete), { isDeleting = false }) {
        store.edit { it.wall(desk.wall, "gone" to true) }
    }
    if (session.refused.isNotEmpty()) AlertDialog({ session.refused = emptyList() }, { TextButton({ session.refused = emptyList() }) { Text(stringResource(R.string.ok)) } },
        title = { Text(stringResource(R.string.too_large_or_unreadable), style = MaterialTheme.typography.titleLarge) }, text = { Text(session.refused.joinToString("\n")) })
    desk.naming?.let { Names(desk, it) }
}

@Composable
private fun Names(desk: Desk, asked: Desk.Naming) {
    val context = LocalContext.current
    val store = desk.store
    val (title, name) = when (asked) {
        is Desk.Naming.OfCard -> store.card(asked.id)?.let { if (it.type == Kinds.wall) R.string.name_of_the_wall to store.title(it.to) else R.string.name_of_the_section to it.text } ?: return
        is Desk.Naming.OfLine -> R.string.words_on_the_line to (store.linesOf(desk.wall).firstOrNull { it.id == asked.id }?.text ?: return)
        Desk.Naming.Here -> R.string.name_of_the_wall to store.title(desk.wall)
        Desk.Naming.NewWall -> R.string.new_wall to ""
        Desk.Naming.NewZone -> R.string.new_section to ""
        Desk.Naming.NewColumn -> R.string.new_column to ""
        Desk.Naming.NewLink -> R.string.address_of_the_page to ""
    }
    fun show(id: String) {
        desk.select(setOf(id))
        desk.board?.reveal(listOf(id))
    }
    AskName(stringResource(title), name, context.getString(R.string.save), asked == Desk.Naming.NewLink, { desk.naming = null }) { words ->
        val near = desk.board?.centre ?: return@AskName
        when (asked) {
            is Desk.Naming.OfCard -> store.card(asked.id)?.let { desk.rename(it, words) }
            is Desk.Naming.OfLine -> store.edit { it.line(asked.id, "text" to words) }
            Desk.Naming.Here -> store.edit { it.wall(desk.wall, "title" to words) }
            Desk.Naming.NewWall -> show(store.placeWall(words, desk.wall, near))
            Desk.Naming.NewZone -> show(store.placeZone(words, desk.chosen, desk.wall, near))
            Desk.Naming.NewColumn -> desk.newColumn(words)
            Desk.Naming.NewLink -> if (words.isNotEmpty()) desk.put(listOf(mapOf("type" to Kinds.link, "url" to if ("://" in words) words else "https://$words")))
        }
    }
}

@Composable
private fun Above(
    session: Session, desk: Desk, isPage: Boolean, page: (Boolean) -> Unit, find: () -> Unit, said: () -> Unit, tray: () -> Unit, delete: () -> Unit, back: () -> Unit,
) {
    val context = LocalContext.current
    val store = desk.store
    var menu by remember { mutableStateOf(false) }
    val round = RoundedCornerShape(26.dp)
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        Floating(shape = CircleShape) { Key(R.drawable.ic_back, R.string.back, Modifier.testTag("back"), act = back) }
        Box(Modifier.weight(1f)) {
            Floating {
                Row(Modifier.clip(round).clickable(role = Role.Button) { menu = true }.heightIn(min = 52.dp).padding(horizontal = 14.dp).testTag("wall menu"), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) {
                    session.version
                    BadgeMark(store.state.walls[desk.wall].badge, 24.dp)
                    Text(Words.title(context, store.title(desk.wall)), Modifier.weight(1f, fill = false), maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.titleMedium)
                    if (session.state in setOf(Sync.State.offline, Sync.State.signedOut, Sync.State.noRoom)) Symbol(Words.sync(session.state).second, size = 16.dp, tint = colours.muted.color)
                    Symbol(R.drawable.ic_down, size = 14.dp, tint = colours.muted.color)
                }
            }
            var isLooking by remember { mutableStateOf(false) }
            if (isLooking) LookSheet(session, desk.wall) { isLooking = false }
            fun pick(act: () -> Unit): () -> Unit = { menu = false; act() }
            DropdownMenu(menu, { menu = false }) {
                val up = store.trail(desk.wall).dropLast(1)
                for (id in up) DropdownMenuItem({ Text(Words.title(context, store.title(id))) }, pick { if (isPage) desk.went(id) else desk.board?.visit(id) }, leadingIcon = { BadgeMark(store.state.walls[id].badge, 24.dp) })
                if (up.isNotEmpty()) HorizontalDivider()
                if (isPage) Choice(R.string.see_as_a_wall, R.drawable.ic_wall, act = pick { page(false) }) else {
                    Choice(R.string.see_as_a_page, R.drawable.ic_page, act = pick { page(true) })
                    Choice(R.string.the_whole_wall, R.drawable.ic_map, act = pick { desk.board?.fit() })
                    Choice(R.string.search, R.drawable.ic_search, act = pick(find))
                    Choice(R.string.tidy_up, R.drawable.ic_tidy, act = pick { desk.select(emptySet()); desk.tidy() })
                    Choice(R.string.tidy_by_colour, R.drawable.ic_drop, act = pick { desk.select(emptySet()); desk.tidy(Order.colour) })
                }
                Choice(R.string.comments, R.drawable.ic_comment, act = pick(said))
                val waiting = store.asideOf(desk.wall).size
                DropdownMenuItem(
                    { Text(if (waiting == 0) stringResource(R.string.unsorted) else stringResource(R.string.unsorted_some, waiting), style = MaterialTheme.typography.bodyLarge) },
                    pick(tray), Modifier.testTag("unsorted"), leadingIcon = { Symbol(R.drawable.ic_tray) },
                )
                HorizontalDivider()
                Choice(R.string.rename, R.drawable.ic_pencil, act = pick { desk.naming = Desk.Naming.Here })
                Choice(R.string.colour_and_symbol, R.drawable.ic_palette, act = pick { isLooking = true })
                Choice(R.string.open_in_the_browser, R.drawable.ic_globe, act = pick { browse(context, "${session.api.origin}/w/${desk.wall}") })
                if (store.door(desk.wall) == null) {
                    if (store.state.walls[desk.wall]?.template == true) Choice(R.string.new_from_this, R.drawable.ic_double, act = pick { desk.board?.visit(session.copy(desk.wall)) ?: desk.went(session.copy(desk.wall)) })
                    else Choice(R.string.save_as_a_template, R.drawable.ic_template, act = pick { session.saveTemplate(desk.wall) })
                }
                if (store.door(desk.wall) == null) Choice(R.string.delete_this_wall, R.drawable.ic_trash, isDanger = true, act = pick(delete))
                HorizontalDivider()
                val (words, icon) = Words.sync(session.state)
                DropdownMenuItem({ Text(stringResource(words), color = colours.muted.color, style = MaterialTheme.typography.bodyMedium) }, {}, enabled = false, leadingIcon = { Symbol(icon, tint = colours.muted.color) })
            }
        }
        People(session.people, desk.wall) { if (store.isOpen(it.wall)) desk.board?.visit(it.wall) }
        Floating {
            session.version
            Key(R.drawable.ic_undo, R.string.undo, enabled = store.canUndo) { desk.undo() }
            Key(R.drawable.ic_redo, R.string.redo, enabled = store.canRedo) { desk.redo() }
        }
    }
}

/** Who else is here; the ones on another wall are paler. */
@Composable
private fun People(all: List<Onlooker>, wall: String, go: (Onlooker) -> Unit) = Row(horizontalArrangement = Arrangement.spacedBy((-10).dp)) {
    for (p in all.take(3)) Box(Modifier.size(36.dp, 48.dp).clickable(role = Role.Button) { go(p) }.semantics { contentDescription = p.name }, Alignment.Center) {
        Box(Modifier.alpha(if (p.wall == wall) 1f else 0.5f).size(32.dp).background(colours.accentSoft.color, CircleShape).border(2.dp, colours.wall.color, CircleShape), Alignment.Center) {
            Text(p.name.take(1).uppercase(), color = colours.accentText.color, style = MaterialTheme.typography.labelMedium)
        }
    }
}

@Composable
private fun Tools(desk: Desk, capture: (Way) -> Unit) {
    var menu by remember { mutableStateOf(false) }
    Floating {
        Key(R.drawable.ic_note, R.string.note, Modifier.testTag("note")) { desk.write(Desk.New.note) }
        Key(R.drawable.ic_list, R.string.list) { desk.write(Desk.New.todo) }
        Key(R.drawable.ic_image, R.string.photo) { capture(Way.photo) }
        Key(R.drawable.ic_pen, R.string.draw) { desk.draw(true) }
        Box {
            Key(R.drawable.ic_plus, R.string.add, Modifier.testTag("add")) { menu = true }
            fun pick(act: () -> Unit): () -> Unit = { menu = false; act() }
            val context = LocalContext.current
            DropdownMenu(menu, { menu = false }) {
                if (context.getSystemService(ClipboardManager::class.java).hasPrimaryClip()) {
                    Choice(R.string.paste, R.drawable.ic_paste, act = pick { paste(context, desk) })
                    HorizontalDivider()
                }
                Choice(R.string.camera, R.drawable.ic_camera, act = pick { capture(Way.camera) })
                Choice(R.string.voice, R.drawable.ic_mic, act = pick { capture(Way.voice) })
                Choice(R.string.file, R.drawable.ic_clip, act = pick { capture(Way.file) })
                Choice(R.string.link, R.drawable.ic_link, act = pick { desk.naming = Desk.Naming.NewLink })
                HorizontalDivider()
                Choice(R.string.headline, R.drawable.ic_heading, act = pick { desk.write(Desk.New.heading) })
                Choice(R.string.table, R.drawable.ic_table, act = pick { desk.newTable() })
                Choice(R.string.task, R.drawable.ic_task, act = pick { desk.write(Desk.New.task) })
                HorizontalDivider()
                Choice(R.string.section, R.drawable.ic_zone, act = pick { desk.naming = Desk.Naming.NewZone })
                Choice(R.string.column, R.drawable.ic_stack, act = pick { desk.naming = Desk.Naming.NewColumn })
                Choice(R.string.wall, R.drawable.ic_wall, act = pick { desk.naming = Desk.Naming.NewWall })
            }
        }
    }
}

/** What a phone's keyboard hides: a box, a bullet, a heading, and how words look. */
@Composable
private fun Writing(desk: Desk, type: String?) = Floating(Modifier.imePadding()) {
    val context = LocalContext.current
    fun change(how: (Selected) -> Selected) { desk.board?.written?.change(how) }
    if (type == Kinds.note) Row(Modifier.weight(1f, fill = false).horizontalScroll(rememberScrollState())) {
        Key(R.drawable.ic_list, R.string.to_do) { change { it.begun("[ ] ") } }
        Key(R.drawable.ic_bullets, R.string.list) { change { it.begun("- ") } }
        Key(R.drawable.ic_heading, R.string.heading) { change { it.begun("# ") } }
        Key(R.drawable.ic_bold, R.string.bold) { change { it.marked(Mark.BOLD) } }
        Key(R.drawable.ic_italic, R.string.italic) { change { it.marked(Mark.ITALIC) } }
        Key(R.drawable.ic_strike, R.string.strikethrough) { change { it.marked(Mark.STRIKE) } }
        Key(R.drawable.ic_link, R.string.link) {
            // Words selected go to the address that was copied, if there is one.
            change { s ->
                val copied = if (s.from == s.to) null else context.getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0)?.text?.toString()?.trim()
                s.linked(copied?.takeIf { (it.startsWith("https://") || it.startsWith("http://")) && it.none(Char::isWhitespace) } ?: "")
            }
        }
    }
    Key(R.drawable.ic_check, R.string.done, tint = colours.accentText.color) { desk.board?.finish() }
}

/** The colours, the lines and the rubber. */
@Composable
private fun Pens(desk: Desk) = Floating(Modifier.widthIn(max = 440.dp).testTag("pens")) {
    var lines by remember { mutableStateOf(false) }
    val ink = desk.ink
    for (color in Ink.colours) {
        val name = stringResource(Names.ink(color))
        val isOn = ink.color == color && !ink.rubs
        Box(
            Modifier.weight(1f).height(48.dp).clip(CircleShape).clickable(role = Role.RadioButton) { desk.ink = ink.copy(color = color, rubs = false) }
                .semantics { contentDescription = name; selected = isOn },
            Alignment.Center,
        ) {
            Box(
                Modifier.then(if (isOn) Modifier.border(2.dp, colours.text.color, CircleShape) else Modifier).padding(4.dp).size(22.dp)
                    .background(colours.ink(color, "").color, CircleShape),
            )
        }
    }
    Box {
        Key(if (ink.stroke == "marker") R.drawable.ic_marker else R.drawable.ic_line, R.string.line, tint = (if (ink.rubs) colours.text else colours.accentText).color) { lines = true }
        DropdownMenu(lines, { lines = false }) {
            for (stroke in Ink.strokes) DropdownMenuItem(
                { Text(stringResource(Names.stroke(stroke)), style = MaterialTheme.typography.bodyLarge) }, { lines = false; desk.ink = ink.copy(stroke = stroke, rubs = false) },
                leadingIcon = {
                    val color = colours.ink(ink.color, stroke).color
                    Canvas(Modifier.size(28.dp)) { drawLine(color, Offset(size.height * 0.2f, size.height / 2), Offset(size.width * 0.8f, size.height / 2), (Ink.width(stroke) * 0.6).dp.toPx(), StrokeCap.Round) }
                },
                trailingIcon = { if (ink.stroke == stroke) Symbol(R.drawable.ic_check, size = 18.dp, tint = colours.accentText.color) },
            )
        }
    }
    Key(R.drawable.ic_rubber, R.string.eraser, tint = (if (ink.rubs) colours.accentText else colours.text).color) { desk.ink = ink.copy(rubs = !ink.rubs) }
    Key(R.drawable.ic_check, R.string.done, tint = colours.accentText.color) { desk.draw(false) }
}

@Composable
private fun Chosen(desk: Desk, move: () -> Unit) {
    val context = LocalContext.current
    desk.session.version
    val cards = desk.chosen
    val one = cards.singleOrNull()
    val isLocked = cards.isNotEmpty() && cards.all { it.locked }
    var arranging by remember { mutableStateOf(false) }
    var more by remember { mutableStateOf(false) }
    Floating {
        if (one != null) {
            when (one.type) {
                Kinds.wall -> Key(R.drawable.ic_open, R.string.open) { desk.enter(one) }
                Kinds.image, Kinds.file -> Key(R.drawable.ic_eye, R.string.open) { desk.enter(one) }
                Kinds.link -> Key(R.drawable.ic_globe, R.string.open_its_page) { browse(context, one.url) }
                Kinds.note, Kinds.task, Kinds.table, Kinds.zone -> Key(R.drawable.ic_pencil, R.string.edit, enabled = !one.locked) { desk.enter(one) }
            }
            if (one.type != Kinds.zone) Key(R.drawable.ic_comment, R.string.comment) { desk.talking = one }
        } else {
            Text("${cards.size}", Modifier.padding(horizontal = 14.dp), style = MaterialTheme.typography.titleMedium)
            Key(R.drawable.ic_tidy, R.string.tidy_up) { desk.tidy() }
        }
        if (cards.any { it.type == Kinds.note && it.size != "big" && !it.locked }) Paints(Names.papers, { colours.papers[it] ?: colours.surface }) { desk.colour(Kinds.note, it) }
        else if (cards.any { it.type == Kinds.ink && !it.locked }) Paints(Ink.colours.map { it to Names.ink(it) }, { colours.ink(it, "") }) { desk.colour(Kinds.ink, it) }
        val inColumn = desk.column != null
        if (inColumn) Key(R.drawable.ic_plus, R.string.add_a_note, Modifier.testTag("add here")) { desk.write(Desk.New.note) }
        else Key(R.drawable.ic_double, R.string.duplicate) { desk.duplicate() }
        Box {
            Key(R.drawable.ic_more, R.string.more) { more = true }
            fun pick(act: () -> Unit): () -> Unit = { more = false; act() }
            DropdownMenu(arranging, { arranging = false }) {
                for (row in Names.aligned.chunked(4)) Row(Modifier.padding(horizontal = 8.dp)) { for ((how, icon, name) in row) Key(icon, name) { desk.align(how) } }
            }
            DropdownMenu(more, { more = false }) {
                Choice(R.string.copy, R.drawable.ic_copy, act = pick { copy(context, desk.clip(cut = false), CARDS) })
                if (!isLocked) Choice(R.string.cut, R.drawable.ic_cut, act = pick { copy(context, desk.clip(cut = true), CARDS) })
                if (inColumn) Choice(R.string.duplicate, R.drawable.ic_double, act = pick { desk.duplicate() })
                if (!isLocked) {
                    if (cards.size > 1) Choice(R.string.arrange, R.drawable.ic_left, act = pick { arranging = true })
                    Choice(R.string.to_the_front, R.drawable.ic_front, act = pick { desk.layer(front = true) })
                    Choice(R.string.to_the_back, R.drawable.ic_behind, act = pick { desk.layer(front = false) })
                }
                Choice(if (isLocked) R.string.unlock else R.string.lock, R.drawable.ic_lock, act = pick { desk.lock() })
                HorizontalDivider()
                if (!isLocked) Choice(R.string.to_another_wall, R.drawable.ic_send, act = pick(move))
                if (desk.free.any { it.type != Kinds.zone && it.type != Kinds.wall }) Choice(R.string.put_aside, R.drawable.ic_tray, act = pick { desk.putAside() })
                val pages = desk.pages
                if (pages.isNotEmpty()) Choice(if (pages.all { it.picture.isNotEmpty() }) R.string.hide_its_picture else R.string.show_its_picture, R.drawable.ic_image, act = pick { desk.showPages() })
                if (one?.type != Kinds.zone) {
                    Choice(R.string.section_around_it, R.drawable.ic_zone, act = pick { desk.naming = Desk.Naming.NewZone })
                    Choice(R.string.column_of_it, R.drawable.ic_stack, act = pick { desk.naming = Desk.Naming.NewColumn })
                }
                if (one != null) {
                    if (one.type == Kinds.zone && !one.locked) {
                        if (one.isColumn) Choice(R.string.make_it_a_section, R.drawable.ic_zone, act = pick { desk.turn() })
                        else Choice(R.string.make_it_a_column, R.drawable.ic_stack, act = pick { desk.turn() })
                    }
                    if (one.hasPicture && !one.locked) Choice(R.string.caption, R.drawable.ic_caption, act = pick { desk.begin(one.id, fresh = false) })
                    if (one.type == Kinds.image && !one.locked) Choice(R.string.crop, R.drawable.ic_crop, act = pick { desk.cropping = one })
                    for (link in one.links.take(5)) {
                        DropdownMenuItem({ Text(Uri.parse(link).host ?: link, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyLarge) }, pick { browse(context, link) }, leadingIcon = { Symbol(R.drawable.ic_globe) })
                    }
                    if (one.type == Kinds.wall) Choice(R.string.rename, R.drawable.ic_pencil, act = pick { desk.naming = Desk.Naming.OfCard(one.id) })
                    if (one.type == Kinds.link && !one.locked) Choice(R.string.edit, R.drawable.ic_pencil, act = pick { desk.enter(one) })
                    if (one.type == Kinds.image && one.colors.isNotEmpty()) Choice(R.string.take_its_colours, R.drawable.ic_drop, act = pick { desk.palette() })
                    if (one.type == Kinds.note && tasksIn(one.text).first.isNotEmpty()) Choice(R.string.make_tasks, R.drawable.ic_task, act = pick { desk.makeTasks() })
                }
            }
        }
        Key(R.drawable.ic_trash, R.string.delete, Modifier.testTag("delete"), enabled = !isLocked) { desk.remove() }
    }
}

/** The colours something can have. */
@Composable
private fun Paints(all: List<Pair<String, Int>>, paint: @Composable (String) -> Int, choose: (String) -> Unit) = Box {
    var isOpen by remember { mutableStateOf(false) }
    Key(R.drawable.ic_drop, R.string.colour) { isOpen = true }
    DropdownMenu(isOpen, { isOpen = false }) {
        Row(Modifier.padding(horizontal = 8.dp)) {
            for ((color, name) in all) {
                val said = stringResource(name)
                Box(
                    Modifier.size(44.dp).clip(CircleShape).clickable(role = Role.Button) { isOpen = false; choose(color) }.semantics { contentDescription = said }.padding(8.dp)
                        .background(paint(color).color, CircleShape).border(1.dp, colours.muted.color.copy(alpha = 0.5f), CircleShape),
                )
            }
        }
    }
}

/** What the papers, the inks, the lines and the ways to arrange are called. */
private object Names {
    val papers = listOf("" to R.string.white, "yellow" to R.string.yellow, "blue" to R.string.blue, "green" to R.string.green, "pink" to R.string.pink)
    fun ink(color: String) = when (color) {
        "red" -> R.string.red
        "orange" -> R.string.orange
        "green" -> R.string.green
        "blue" -> R.string.blue
        "purple" -> R.string.purple
        else -> R.string.ink
    }
    fun stroke(stroke: String) = when (stroke) { "fine" -> R.string.fine "broad" -> R.string.broad "marker" -> R.string.highlighter else -> R.string.medium }
    val aligned = listOf(
        Triple(Align.left, R.drawable.ic_left, R.string.align_left), Triple(Align.centre, R.drawable.ic_centre, R.string.align_centres),
        Triple(Align.right, R.drawable.ic_right, R.string.align_right), Triple(Align.across, R.drawable.ic_across, R.string.same_room_across),
        Triple(Align.top, R.drawable.ic_top, R.string.align_top), Triple(Align.middle, R.drawable.ic_middle, R.string.align_middles),
        Triple(Align.bottom, R.drawable.ic_bottom, R.string.align_bottom), Triple(Align.down, R.drawable.ic_even, R.string.same_room_down),
    )
}

/** Another wall to put things on. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Chooser(session: Session, without: Set<String> = emptySet(), here: String? = null, close: () -> Unit, done: (String) -> Unit) = ModalBottomSheet(close, containerColor = colours.surface.color) {
    Text(stringResource(R.string.to_another_wall), Modifier.padding(24.dp, 0.dp, 24.dp, 8.dp), style = MaterialTheme.typography.titleLarge)
    LazyColumn { items(session.places(without).filter { it.id != here }, { it.id }) { p -> PlaceRow(p) { close(); done(p.id) } } }
}
