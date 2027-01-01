package app.opentodo.wall

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.opentodo.wall.core.badge
import app.opentodo.wall.core.Kind
import app.opentodo.wall.core.land
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** The ways to take something in. */
enum class Way(@StringRes val title: Int, @DrawableRes val icon: Int) {
    text(R.string.note, R.drawable.ic_note), photo(R.string.photo, R.drawable.ic_image), camera(R.string.camera, R.drawable.ic_camera), film(R.string.film, R.drawable.ic_film),
    voice(R.string.voice, R.drawable.ic_mic), file(R.string.file, R.drawable.ic_clip),
}

/**
 * Takes something in, at once: words, photos, the voice, files. It goes to the section "From the phone" of a wall, or, opened from a
 * wall, beside what one looks at: `put` takes the cards.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun CaptureSheet(session: Session, way: Way, wall: String?, put: ((List<Map<String, Any?>>) -> Unit)? = null, close: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val store = session.store
    var text by rememberSaveable { mutableStateOf("") }
    var caught by remember { mutableStateOf(emptyList<Piece>()) }
    var coming by remember { mutableIntStateOf(0) }
    var isChoosing by remember { mutableStateOf(false) }
    var isAdding by remember { mutableStateOf(false) }
    var chosen by rememberSaveable { mutableStateOf(wall ?: Destination.now(context)?.last?.takeIf(store::isOpen) ?: store.recent().firstOrNull()?.first?.id) }
    var shot by rememberSaveable { mutableStateOf<String?>(null) }
    val voice = remember { Voice(context) }
    val focus = remember { FocusRequester() }
    DisposableEffect(Unit) { onDispose(voice::drop) }

    fun take(all: List<Uri>) {
        coming += all.size
        // Copied with the walls' own scope: the screen may turn meanwhile.
        session.launch {
            for (uri in all) {
                val piece = Incoming.keep(context, uri)
                coming--
                if (piece != null) caught = caught + piece
            }
        }
    }
    val photos = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(50), ::take)
    val files = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments(), ::take)
    fun taken(ok: Boolean) {
        val file = File(shot ?: return)
        if (ok && file.length() > 0) caught = caught + if (file.name.endsWith(".jpg")) Piece.Picture(file) else Piece.Other(file)
    }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture(), ::taken)
    val film = rememberLauncherForActivityResult(ActivityResultContracts.CaptureVideo(), ::taken)
    val microphone = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { if (it) voice.begin() else voice.refuse() }

    fun start(way: Way) {
        fun shoot(kind: String): Uri {
            val file = Incoming.place(context, "${context.getString(way.title)}.$kind")
            shot = file.path
            return Incoming.uri(context, file)
        }
        try {
            when (way) {
                Way.text -> focus.requestFocus()
                Way.photo -> photos.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo))
                Way.camera -> camera.launch(shoot("jpg"))
                Way.film -> film.launch(shoot("mp4"))
                Way.file -> files.launch(arrayOf("*/*"))
                Way.voice -> if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) voice.begin() else microphone.launch(Manifest.permission.RECORD_AUDIO)
            }
        } catch (_: ActivityNotFoundException) {} // a phone without that app
    }
    var isBegun by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        if (isBegun) return@LaunchedEffect
        isBegun = true
        delay(350) // once the sheet is up
        start(way)
    }

    val isEmpty = caught.isEmpty() && text.isBlank()
    fun add() {
        isAdding = true
        session.launch {
            val cards = session.cards(listOfNotNull(Piece.of(text)) + caught)
            if (put != null) put(cards) else if (cards.isNotEmpty()) {
                var to = chosen
                if (to == null) store.edit { to = it.add(Kind.wall, mapOf("title" to context.getString(R.string.my_wall), "gone" to false)) }
                store.land(cards, to!!, context.getString(R.string.from_the_phone))
                Destination.chose(context, to!!)
            }
            store.settled()
            close()
        }
    }

    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(close, sheetState = sheet, containerColor = colours.surface.color) {
        Column(Modifier.imePadding()) {
            Row(Modifier.padding(start = 12.dp, end = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                TextButton(close) { Text(stringResource(R.string.cancel), color = colours.muted.color) }
                Box(Modifier.weight(1f), Alignment.Center) {
                    if (put == null) TextButton({ isChoosing = true }) {
                        chosen?.let { BadgeMark(store.state.walls[it].badge, 22.dp, Modifier.padding(end = 8.dp)) }
                        Text(chosen?.let { Words.title(context, store.title(it)) } ?: stringResource(R.string.my_wall), Modifier.weight(1f, fill = false), colours.text.color, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Symbol(R.drawable.ic_down, Modifier.padding(start = 6.dp), 14.dp, colours.muted.color)
                    }
                }
                TextButton(::add, Modifier.testTag("keep"), enabled = !isEmpty && !isAdding && coming == 0 && !voice.isOn) { Text(stringResource(R.string.add)) }
            }
            Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()).padding(horizontal = 8.dp), Arrangement.spacedBy(12.dp)) {
                TextField(
                    text, { text = it }, Modifier.fillMaxWidth().heightIn(min = 120.dp).focusRequester(focus).testTag("capture text"), textStyle = MaterialTheme.typography.titleMedium.copy(fontFamily = MaterialTheme.typography.bodyLarge.fontFamily, fontSize = MaterialTheme.typography.titleLarge.fontSize * 0.9f),
                    placeholder = { Text(stringResource(R.string.write_or_paste), color = colours.muted.color, style = MaterialTheme.typography.bodyLarge) },
                    keyboardOptions = KeyboardOptions(KeyboardCapitalization.Sentences),
                    colors = TextFieldDefaults.colors(focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent, focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent),
                )
                if (voice.isOn) VoiceBar(voice) {
                    scope.launch {
                        val (sound, words) = voice.end() ?: return@launch
                        caught = caught + Piece.Other(sound)
                        if (words.isNotEmpty()) text = if (text.isEmpty()) words else "$text\n$words"
                    }
                }
                FlowRow(Modifier.padding(horizontal = 12.dp), Arrangement.spacedBy(10.dp), Arrangement.spacedBy(10.dp)) {
                    for (p in caught) Thumb(p) { caught = caught - p }
                    repeat(coming) { Box(Modifier.size(92.dp).background(colours.wall.color, RoundedCornerShape(12.dp)), Alignment.Center) { CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.5.dp) } }
                }
            }
            HorizontalDivider(color = colours.line.color)
            Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), Arrangement.SpaceEvenly) {
                for (w in Way.entries.drop(1)) Key(w.icon, w.title, enabled = w != Way.voice || !voice.isOn) { start(w) }
            }
        }
    }
    if (isChoosing) Chooser(session, close = { isChoosing = false }) { chosen = it }
}

@Composable
fun Thumb(p: Piece, remove: (() -> Unit)?) {
    val file = when (p) { is Piece.Picture -> p.file; is Piece.Other -> p.file; else -> null }
    val name = when (p) { is Piece.Words -> p.text; is Piece.Link -> p.title.ifEmpty { p.url }; else -> file!!.name }
    val image by produceState<Bitmap?>(null, p) {
        value = withContext(Dispatchers.IO) { when (p) { is Piece.Picture -> PictureFile.reduced(p.file, 320); is Piece.Other -> Pictures.still(p.file, p.file.name); else -> null } }
    }
    Box(Modifier.size(92.dp).clip(RoundedCornerShape(12.dp)).background(colours.wall.color).semantics { contentDescription = name }) {
        val found = image
        if (found != null) Image(found.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) else {
            Column(Modifier.fillMaxSize().padding(8.dp), Arrangement.Center, Alignment.CenterHorizontally) {
                Symbol(if (p is Piece.Link) R.drawable.ic_link else if (p is Piece.Words) R.drawable.ic_note else if (name.endsWith(".m4a")) R.drawable.ic_mic else R.drawable.ic_file)
                Text(name, maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center, style = MaterialTheme.typography.labelSmall)
            }
        }
        if (remove != null) {
            val said = stringResource(R.string.remove_named, name)
            Box(Modifier.align(Alignment.TopEnd).size(40.dp).clickable(role = Role.Button, onClick = remove).semantics { contentDescription = said }, Alignment.TopEnd) {
                Box(Modifier.padding(5.dp).size(22.dp).background(Color.Black.copy(alpha = 0.55f), CircleShape), Alignment.Center) { Symbol(R.drawable.ic_close, size = 14.dp, tint = Color.White) }
            }
        }
    }
}

@Composable
private fun VoiceBar(voice: Voice, done: () -> Unit) = Row(
    Modifier.fillMaxWidth().padding(horizontal = 12.dp).background(colours.wall.color, RoundedCornerShape(18.dp)).heightIn(min = 68.dp).padding(horizontal = 16.dp, vertical = 10.dp),
    Arrangement.spacedBy(14.dp), Alignment.CenterVertically,
) {
    val problem = voice.problem
    when {
        problem != 0 -> {
            Text(stringResource(problem), Modifier.weight(1f), colours.danger.color)
            Key(R.drawable.ic_close, R.string.close) { voice.drop() }
        }
        voice.isWriting -> {
            CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.5.dp)
            Text(stringResource(R.string.writing_it_down), color = colours.muted.color)
        }
        else -> {
            val color = colours.accentText.color
            val levels = voice.levels
            Canvas(Modifier.weight(1f).height(36.dp)) {
                val step = size.width / 60
                levels.forEachIndexed { i, level ->
                    val h = maxOf(3.dp.toPx(), level * size.height)
                    drawRoundRect(color, Offset(size.width - (levels.size - i) * step, (size.height - h) / 2), Size(step * 0.55f, h), CornerRadius(step * 0.28f))
                }
            }
            Text("%d:%02d".format(voice.seconds / 60, voice.seconds % 60), color = colours.muted.color)
            val said = stringResource(R.string.stop_recording)
            Box(Modifier.size(48.dp).clip(CircleShape).background(colours.danger.color).clickable(role = Role.Button, onClick = done).semantics { contentDescription = said }, Alignment.Center) {
                Box(Modifier.size(16.dp).background(colours.surface.color, RoundedCornerShape(3.dp)))
            }
        }
    }
}
