package app.opentodo.wall

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.opentodo.wall.core.Card
import app.opentodo.wall.core.Comment
import app.opentodo.wall.core.Kind
import app.opentodo.wall.core.Store
import app.opentodo.wall.core.TableText
import kotlinx.coroutines.launch

/** What was said about the cards of a wall, or about one. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TalkSheet(session: Session, wall: String, card: Card?, go: (String) -> Unit = {}, close: () -> Unit) {
    val context = LocalContext.current
    val store = session.store
    session.version
    var text by remember { mutableStateOf("") }
    var showsSettled by remember { mutableStateOf(false) }
    val all = store.commentsOf(wall).filter { card == null || it.card == card.id }
    val (settled, open) = all.partition { it.done }
    val threads = open.groupBy { it.card }.mapNotNull { (id, some) -> store.card(id)?.let { it to some } }.sortedByDescending { it.second.last().at }

    fun send() {
        val words = text.trim()
        if (card == null || words.isEmpty()) return
        store.edit {
            it.add(Kind.comment, mapOf(
                "wall" to wall, "card" to card.id, "text" to words, "by" to session.person.name, "when" to System.currentTimeMillis().toDouble(), "done" to false, "gone" to false,
            ))
        }
        text = ""
    }
    ModalBottomSheet(close, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = card != null), containerColor = colours.surface.color) {
        Column(Modifier.imePadding()) {
            Row(Modifier.padding(start = 24.dp, end = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.comments), Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
                if (card != null && open.isNotEmpty()) TextButton({ store.edit { d -> for (c in open) d.comment(c.id, "done" to true) } }) { Text(stringResource(R.string.settle)) }
            }
            LazyColumn(Modifier.weight(1f, fill = false).heightIn(min = 120.dp)) {
                if (all.isEmpty()) item { Text(stringResource(if (card == null) R.string.select_to_talk else R.string.nobody_said_anything), Modifier.padding(24.dp), colours.muted.color) }
                for ((about, some) in threads) {
                    if (card == null) item(about.id) {
                        Text(
                            Words.spoken(context, about, store), Modifier.fillMaxWidth().clickable(role = Role.Button) { close(); go(about.id) }.padding(24.dp, 14.dp, 24.dp, 4.dp),
                            colours.accentText.color, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.titleSmall,
                        )
                    }
                    items(some, { it.id }) { Said(it, store) }
                }
                if (settled.isNotEmpty()) {
                    item { TextButton({ showsSettled = !showsSettled }, Modifier.padding(horizontal = 12.dp)) { Text(if (showsSettled) stringResource(R.string.hide_settled) else stringResource(R.string.settled, settled.size)) } }
                    if (showsSettled) items(settled, { it.id }) { Said(it, store) }
                }
            }
            if (card != null) Floating(Modifier.fillMaxWidth().padding(12.dp)) {
                TextField(
                    text, { text = it }, Modifier.weight(1f), maxLines = 5, placeholder = { Text(stringResource(R.string.say_something), color = colours.muted.color) },
                    keyboardOptions = KeyboardOptions(KeyboardCapitalization.Sentences),
                    colors = TextFieldDefaults.colors(focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent, focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent),
                )
                Key(R.drawable.ic_send, R.string.send, enabled = text.isNotBlank(), tint = colours.accentText.color, act = ::send)
            }
        }
    }
}

@Composable
private fun Said(c: Comment, store: Store) = Row(Modifier.padding(start = 24.dp, end = 8.dp), verticalAlignment = Alignment.Top) {
    val context = LocalContext.current
    var menu by remember { mutableStateOf(false) }
    Column(Modifier.weight(1f).padding(vertical = 10.dp), Arrangement.spacedBy(2.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(c.by.ifEmpty { stringResource(R.string.guest) }, style = MaterialTheme.typography.titleSmall)
            Text(Words.ago(context, c.at.toLong()), color = colours.muted.color, style = MaterialTheme.typography.bodySmall)
        }
        Text(c.text)
    }
    Box {
        Key(R.drawable.ic_more, R.string.more, tint = colours.muted.color) { menu = true }
        DropdownMenu(menu, { menu = false }) {
            Choice(if (c.done) R.string.reopen else R.string.settle, R.drawable.ic_check) { menu = false; store.edit { it.comment(c.id, "done" to !c.done) } }
            Choice(R.string.delete, R.drawable.ic_trash, isDanger = true) { menu = false; store.edit { it.comment(c.id, "gone" to true) } }
        }
    }
}

/** Writes a table, a cell after another. */
@Composable
fun TableScreen(card: Card, store: Store, close: () -> Unit) {
    var rows by remember { mutableStateOf(TableText.rowsOf(card.text).ifEmpty { listOf(listOf("", ""), listOf("", "")) }) }
    var at by remember { mutableStateOf<Pair<Int, Int>?>(null) }
    var menu by remember { mutableStateOf(false) }
    val columns = rows.maxOf { it.size }
    fun keep() {
        val text = TableText.textOf(rows)
        if (text != card.text) store.edit { it.card(card.id, "text" to text) }
        close()
    }
    fun write(r: Int, c: Int, words: String) {
        rows = rows.mapIndexed { i, row -> if (i != r) row else List(maxOf(row.size, c + 1)) { j -> if (j == c) words.replace('\n', ' ').replace('\t', ' ') else row.getOrElse(j) { "" } } }
    }
    // Going back keeps what was written: undo takes it back.
    Over(stringResource(R.string.table), ::keep, {
        Key(R.drawable.ic_row, R.string.add_a_row, enabled = rows.size < TableText.ROWS) {
            val i = minOf(rows.size, (at?.first ?: (rows.size - 1)) + 1)
            rows = rows.take(i) + listOf(List(columns) { "" }) + rows.drop(i)
        }
        Key(R.drawable.ic_column, R.string.add_a_column, enabled = columns < TableText.COLUMNS) {
            val i = minOf(columns, (at?.second ?: (columns - 1)) + 1)
            rows = rows.map { row -> List(columns) { row.getOrElse(it) { "" } }.let { it.take(i) + "" + it.drop(i) } }
        }
        Box {
            Key(R.drawable.ic_trash, R.string.delete, enabled = at != null) { menu = true }
            DropdownMenu(menu, { menu = false }) {
                Choice(R.string.delete_the_row, R.drawable.ic_row, isDanger = true) { menu = false; at?.let { (r, _) -> if (rows.size > 1) rows = rows.filterIndexed { i, _ -> i != r } } }
                Choice(R.string.delete_the_column, R.drawable.ic_column, isDanger = true) { menu = false; at?.let { (_, c) -> if (columns > 1) rows = rows.map { row -> row.filterIndexed { i, _ -> i != c } } } }
            }
        }
        TextButton(::keep) { Text(stringResource(R.string.done)) }
    }) {
        val shape = RoundedCornerShape(12.dp)
        Column(
            Modifier.weight(1f, fill = false).imePadding().verticalScroll(rememberScrollState()).horizontalScroll(rememberScrollState()).padding(16.dp).clip(shape).background(colours.line.color)
                .border(1.dp, colours.line.color, shape),
            Arrangement.spacedBy(1.dp),
        ) {
            rows.forEachIndexed { r, row ->
                Row(Modifier.height(IntrinsicSize.Min), Arrangement.spacedBy(1.dp)) {
                    for (c in 0 until columns) {
                        val name = stringResource(R.string.row_and_column, r + 1, c + 1)
                        BasicTextField(
                            row.getOrElse(c) { "" }, { write(r, c, it) },
                            Modifier.width(150.dp).fillMaxHeight().heightIn(min = 46.dp).background(colours.surface.color).onFocusChanged { if (it.isFocused) at = r to c }
                                .padding(12.dp).semantics { contentDescription = name },
                            textStyle = (if (r == 0) MaterialTheme.typography.titleMedium else MaterialTheme.typography.bodyLarge).copy(color = colours.text.color), cursorBrush = SolidColor(colours.accentText.color),
                            keyboardOptions = KeyboardOptions(KeyboardCapitalization.Sentences),
                        )
                    }
                }
            }
        }
    }
}

/** The server, this phone, and what there is to know. */
@Composable
fun AccountScreen(model: AppModel, session: Session, close: () -> Unit) {
    val context = LocalContext.current
    val store = session.store
    var unsent by remember { mutableIntStateOf(0) }
    var isLeaving by remember { mutableStateOf(false) }
    var showsDeleted by remember { mutableStateOf(false) }
    LaunchedEffect(session.version, session.state) { unsent = store.onDisk { it.waits() } }

    @Composable
    fun group(content: @Composable () -> Unit) = Surface(Modifier.fillMaxWidth(), RoundedCornerShape(16.dp), colours.surface.color) { Column { content() } }

    @Composable
    fun row(name: String, icon: Int? = null, color: Color = colours.text.color, act: (() -> Unit)? = null, end: @Composable () -> Unit = {}) = Row(
        Modifier.fillMaxWidth().then(if (act != null) Modifier.clickable(role = Role.Button, onClick = act) else Modifier).heightIn(min = 54.dp).padding(horizontal = 18.dp, vertical = 6.dp),
        Arrangement.spacedBy(14.dp), Alignment.CenterVertically,
    ) {
        if (icon != null) Symbol(icon, tint = color)
        Text(name, Modifier.weight(1f), color)
        end()
    }

    @Composable
    fun pale(words: String) = Text(words, color = colours.muted.color, style = MaterialTheme.typography.bodyMedium)

    Over(stringResource(R.string.account), close) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), Arrangement.spacedBy(16.dp)) {
            group {
                row(session.person.name) { if (session.isDemo) pale(stringResource(R.string.demo)) }
                HorizontalDivider(color = colours.line.color)
                row(stringResource(R.string.server)) { pale(session.api.origin.substringAfter("://")) }
                HorizontalDivider(color = colours.line.color)
                val (words, icon) = Words.sync(session.state)
                row(stringResource(words), icon)
                if (unsent > 0) Box(Modifier.padding(start = 54.dp, bottom = 14.dp)) { pale(stringResource(R.string.changes_wait, unsent)) }
            }
            session.version
            val deleted = store.deleted()
            if (deleted.isNotEmpty()) group {
                row(stringResource(R.string.deleted_walls), R.drawable.ic_trash, act = { showsDeleted = !showsDeleted }) { pale("${deleted.size}") }
                if (showsDeleted) for (w in deleted) {
                    HorizontalDivider(color = colours.line.color)
                    row(Words.title(context, w.title)) { TextButton({ store.edit { it.wall(w.id, "gone" to false) } }) { Text(stringResource(R.string.restore)) } }
                }
            }
            group {
                row(stringResource(R.string.open_wall_in_browser), R.drawable.ic_globe, act = { browse(context, session.api.origin) })
                row(stringResource(R.string.guide), R.drawable.ic_info, act = { browse(context, "https://wall.open-todo.app/docs/") })
                row(stringResource(R.string.report_a_problem), R.drawable.ic_comment, act = { browse(context, "https://github.com/OpenTodoApp/OpenTodoWall/issues") })
                row(stringResource(R.string.source_code), R.drawable.ic_open, act = { browse(context, "https://github.com/OpenTodoApp/OpenTodoWall") })
            }
            group { row(stringResource(R.string.sign_out), color = colours.danger.color, act = { isLeaving = true }) }
            pale(stringResource(R.string.about_signing_out))
            pale("OpenTodo Wall ${AppModel.agent(context).substringAfter('/').substringBefore(' ')} · AGPL-3.0")
        }
    }
    if (isLeaving) AskFirst(
        stringResource(R.string.sign_out_ask), if (unsent > 0) stringResource(R.string.unsent_will_go) else null,
        stringResource(if (unsent > 0) R.string.delete_them_and_sign_out else R.string.sign_out), { isLeaving = false },
    ) { model.scope.launch { model.leave() } }
}
