package app.opentodo.wall

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/** The share menu: what another app hands over goes to a wall. */
class ShareActivity : ComponentActivity() {
    override fun onCreate(saved: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(saved)
        setContent { Theme { ShareSheet(intent, ::finish) } }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ShareSheet(shared: Intent, end: () -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    val to = remember { Destination.now(context) }
    var pieces by remember { mutableStateOf<List<Piece>?>(null) }
    var note by rememberSaveable { mutableStateOf("") }
    // One of the walls the share menu itself offers, or the one chosen last.
    var wall by rememberSaveable { mutableStateOf((if (Build.VERSION.SDK_INT >= 29) shared.getStringExtra(Intent.EXTRA_SHORTCUT_ID) else null) ?: to?.chosen?.id) }
    var isChoosing by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf("") }
    val place = to?.walls?.firstOrNull { it.id == wall } ?: to?.chosen
    LaunchedEffect(Unit) {
        if (place == null) { problem = context.getString(R.string.open_first); return@LaunchedEffect }
        pieces = Incoming.of(context, shared).also { if (it.isEmpty()) problem = context.getString(R.string.cannot_be_read) }
    }
    fun add() {
        busy = true
        scope.launch {
            try {
                Outbox.add(context, pieces!! + listOfNotNull(Piece.of(note)), place!!.id)
                Destination.chose(context, place.id)
                Toast.makeText(context, context.getString(R.string.kept_on, Words.title(context, place.title)), Toast.LENGTH_SHORT).show()
                end()
            } catch (e: Outbox.Problem) {
                problem = context.getString(e.words, e.name)
                busy = false
            }
        }
    }
    ModalBottomSheet(end, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = colours.surface.color) {
        if (isChoosing && to != null) {
            LazyColumn { items(to.walls, { it.id }) { p -> PlaceRow(p, p.id == place?.id) { wall = p.id; isChoosing = false } } }
            return@ModalBottomSheet
        }
        Column(Modifier.imePadding().padding(24.dp, 0.dp, 24.dp, 20.dp), Arrangement.spacedBy(16.dp)) {
            Text(stringResource(R.string.add_to_wall), style = MaterialTheme.typography.titleLarge)
            if (problem.isNotEmpty()) Text(problem, color = colours.danger.color)
            if (place != null) {
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable(role = Role.Button) { isChoosing = true }.heightIn(min = 48.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                    Symbol(R.drawable.ic_wall)
                    Text(Words.title(context, place.title), Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                    Symbol(R.drawable.ic_down, size = 16.dp, tint = colours.muted.color)
                }
                val all = pieces
                if (all == null) CircularProgressIndicator(Modifier.size(28.dp))
                else Row(Modifier.horizontalScroll(rememberScrollState()), Arrangement.spacedBy(10.dp)) { for (p in all) Thumb(p, null) }
                OutlinedTextField(
                    note, { note = it }, Modifier.fillMaxWidth(), placeholder = { Text(stringResource(R.string.add_a_note), color = colours.muted.color) }, minLines = 2, maxLines = 6,
                    shape = RoundedCornerShape(12.dp), keyboardOptions = KeyboardOptions(KeyboardCapitalization.Sentences),
                )
                Wide(stringResource(R.string.add), enabled = !all.isNullOrEmpty(), busy = busy, act = ::add)
            }
        }
    }
}
