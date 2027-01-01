package app.opentodo.wall

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.view.Gravity
import android.widget.FrameLayout
import android.widget.MediaController
import android.widget.Toast
import android.widget.VideoView
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateCentroid
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import app.opentodo.wall.core.Card
import app.opentodo.wall.core.Refusal
import app.opentodo.wall.core.Type as Kinds
import app.opentodo.wall.core.about
import app.opentodo.wall.core.bare
import app.opentodo.wall.core.partsOf
import java.io.File
import kotlin.math.abs
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** A picture, a film or a file, close up. From one picture one goes to the others of the wall. */
@Composable
fun Viewer(session: Session, card: Card, others: List<Card>, close: () -> Unit) {
    val context = LocalContext.current
    val cards = remember {
        val all = if (card.type == Kinds.image) partsOf(others).flatMap { it.blocks.flatten() }.filter { it.type == Kinds.image && it.picture.isNotEmpty() } else emptyList()
        if (all.any { it.id == card.id }) all else listOf(card)
    }
    val at = rememberPagerState(cards.indexOfFirst { it.id == card.id }) { cards.size }
    val files = remember { mutableStateMapOf<String, File>() }
    fun hand(action: String, file: File? = files[cards[at.currentPage].id]) {
        val uri = Incoming.uri(context, file ?: return)
        val type = context.contentResolver.getType(uri) ?: "*/*"
        val i = Intent(action).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (action == Intent.ACTION_SEND) i.setType(type).putExtra(Intent.EXTRA_STREAM, uri).clipData = ClipData.newRawUri("", uri) else i.setDataAndType(uri, type)
        try { context.startActivity(Intent.createChooser(i, null)) } catch (_: ActivityNotFoundException) {}
    }

    Dialog(close, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Box(Modifier.fillMaxSize().background(Color.Black).testTag("viewer")) {
            // The ones beside it are brought before one goes there.
            HorizontalPager(at, Modifier.fillMaxSize(), beyondViewportPageCount = 1, pageSpacing = 16.dp, key = { cards[it].id }) { i ->
                One(session, cards[i], i == at.settledPage, files[cards[i].id], { files[cards[i].id] = it }, { hand(Intent.ACTION_VIEW) }, close)
            }
            Row(Modifier.fillMaxWidth().safeDrawingPadding().padding(6.dp), Arrangement.SpaceBetween) {
                Key(R.drawable.ic_close, R.string.close, tint = Color.White, act = close)
                val now = cards[at.currentPage]
                if (now.id in files) Box {
                    var chooses by remember { mutableStateOf(false) }
                    Key(R.drawable.ic_export, R.string.share, tint = Color.White) { if (now.original.isEmpty()) hand(Intent.ACTION_SEND) else chooses = true }
                    DropdownMenu(chooses, { chooses = false }) {
                        Choice(R.string.share, R.drawable.ic_export) { chooses = false; hand(Intent.ACTION_SEND) }
                        DropdownMenuItem({ Text(stringResource(R.string.share_original, now.about.line), style = MaterialTheme.typography.bodyLarge) }, {
                            chooses = false
                            session.launch {
                                try {
                                    val whole = session.files.whole(now.original, isPicture = false)
                                    hand(Intent.ACTION_SEND, withContext(Dispatchers.IO) { named(context, now, whole) })
                                } catch (_: Refusal) {
                                    Toast.makeText(context, R.string.not_here_yet, Toast.LENGTH_LONG).show()
                                }
                            }
                        }, leadingIcon = { Symbol(R.drawable.ic_image) })
                    }
                }
            }
            val caption = cards[at.currentPage].caption
            if (caption.isNotEmpty()) {
                Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.7f)))).safeDrawingPadding(), Alignment.Center) {
                    Text(bare(caption), Modifier.padding(24.dp, 28.dp, 24.dp, 16.dp), Color.White, textAlign = TextAlign.Center)
                }
            }
        }
    }
}

@Composable
private fun One(session: Session, card: Card, isSeen: Boolean, file: File?, have: (File) -> Unit, open: () -> Unit, close: () -> Unit) = Box(Modifier.fillMaxSize()) {
    val context = LocalContext.current
    val isPicture = card.type == Kinds.image
    var image by remember { mutableStateOf<Bitmap?>(null) }
    var problem by remember { mutableIntStateOf(0) }
    LaunchedEffect(Unit) {
        try {
            if (isPicture) image = session.pictures.image(card.picture, 500.0) // what there is, until the whole one has come
            val whole = session.files.whole(if (isPicture) card.picture else card.file, isPicture)
            have(withContext(Dispatchers.IO) { named(context, card, whole) })
            if (isPicture) image = withContext(Dispatchers.IO) { PictureFile.reduced(whole, 4096) } ?: image
        } catch (e: Refusal) {
            problem = if (e.code == "offline") R.string.not_here_yet else Words.refusal(e)
        }
    }
    val found = image
    when {
        isPicture && found != null -> Zoomable(found, Words.spoken(context, card, session.store), isSeen, close)
        problem != 0 -> Centred { Text(stringResource(problem), Modifier.padding(32.dp), Color.White, textAlign = TextAlign.Center) }
        file == null || isPicture -> Centred { CircularProgressIndicator(color = Color.White) }
        card.about.isFilm -> Film(file)
        else -> Centred {
            Column(Modifier.widthIn(max = 320.dp).padding(24.dp), Arrangement.spacedBy(16.dp), Alignment.CenterHorizontally) {
                Symbol(R.drawable.ic_file, size = 56.dp, tint = Color.White)
                Text(file.name, color = Color.White, textAlign = TextAlign.Center, style = MaterialTheme.typography.titleMedium)
                Text(card.about.line, color = Color.White.copy(alpha = 0.7f))
                Wide(stringResource(R.string.open), act = open)
            }
        }
    }
}

/** A copy of the file, under a name that says what it is. */
private fun named(c: android.content.Context, card: Card, whole: File): File {
    val name = if (card.type == Kinds.image) {
        val o = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
        android.graphics.BitmapFactory.decodeFile(whole.path, o)
        c.getString(R.string.picture) + "." + (o.outMimeType?.substringAfter('/')?.replace("jpeg", "jpg") ?: "jpg")
    } else if ('.' in card.text || card.about.kind.isEmpty()) card.text else card.text.ifEmpty { c.getString(R.string.file) } + "." + card.about.kind
    return Incoming.place(c, name).also { whole.copyTo(it) }
}

@Composable
private fun Zoomable(image: Bitmap, name: String, isSeen: Boolean, close: () -> Unit) {
    var scale by remember { mutableFloatStateOf(1f) }
    var at by remember { mutableStateOf(Offset.Zero) }
    LaunchedEffect(isSeen) { if (!isSeen) { scale = 1f; at = Offset.Zero } }
    Image(
        image.asImageBitmap(), name,
        Modifier.fillMaxSize()
            .pointerInput(Unit) {
                detectTapGestures(onDoubleTap = { p ->
                    if (scale > 1.1f) { scale = 1f; at = Offset.Zero } else {
                        scale = 2.8f
                        at = (Offset(size.width / 2f, size.height / 2f) - p) * 1.8f
                    }
                })
            }
            .pointerInput(Unit) {
                awaitEachGesture {
                    awaitFirstDown(requireUnconsumed = false)
                    // A finger that goes sideways over a whole picture goes to the next one.
                    var mine = scale > 1f
                    var gone = Offset.Zero
                    while (true) {
                        val e = awaitPointerEvent()
                        if (e.changes.none { it.pressed }) break
                        val (zoom, pan) = e.calculateZoom() to e.calculatePan()
                        gone += pan
                        if (e.changes.count { it.pressed } > 1 || (abs(gone.y) > viewConfiguration.touchSlop && abs(gone.y) > abs(gone.x))) mine = true
                        else if (!mine && abs(gone.x) > viewConfiguration.touchSlop) return@awaitEachGesture
                        val middle = e.calculateCentroid()
                        if (!mine || middle == Offset.Unspecified) continue
                        val next = (scale * zoom).coerceIn(1f, 12f)
                        val from = middle - Offset(size.width / 2f, size.height / 2f)
                        at = from - (from - at) * (next / scale) + pan
                        scale = next
                        for (c in e.changes) if (c.positionChanged()) c.consume()
                    }
                    // Pulled away far enough, it closes.
                    if (scale == 1f && abs(at.y) > size.height / 7f) close()
                    if (scale == 1f) at = Offset.Zero
                    val (x, y) = size.width * (scale - 1) / 2 to size.height * (scale - 1) / 2
                    at = Offset(at.x.coerceIn(-x, x), at.y.coerceIn(-y, y))
                }
            }
            .graphicsLayer { scaleX = scale; scaleY = scale; translationX = at.x; translationY = at.y },
        contentScale = ContentScale.Fit,
    )
}

/** A film or a sound, with the system's own player. */
@Composable
private fun Film(file: File) = AndroidView({ c ->
    FrameLayout(c).apply {
        val v = VideoView(c)
        addView(v, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
        v.setMediaController(MediaController(c).apply { setAnchorView(v) })
        v.setVideoURI(Uri.fromFile(file))
        v.start()
    }
}, Modifier.fillMaxSize().safeDrawingPadding(), onRelease = { (it.getChildAt(0) as VideoView).stopPlayback() })
