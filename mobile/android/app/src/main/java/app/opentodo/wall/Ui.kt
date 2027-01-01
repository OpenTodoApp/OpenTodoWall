package app.opentodo.wall

import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Shapes
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.font.Typeface as FontFace
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties

val LocalColours = staticCompositionLocalOf { Colours.light }

/** OpenTodo's colours and typeface, for what is around the walls. */
val colours @Composable get() = LocalColours.current
val Int.color get() = Color(this)

@Composable
fun Theme(content: @Composable () -> Unit) {
    val c = Colours.of(isSystemInDarkTheme())
    fun o(v: Int) = Color(v)
    val scheme = (if (c.isDark) darkColorScheme() else lightColorScheme()).copy(
        primary = o(c.accentText), onPrimary = if (c.isDark) o(c.wall) else Color.White, primaryContainer = o(c.accentSoft), onPrimaryContainer = o(c.accentText),
        secondary = o(c.accentText), secondaryContainer = o(c.accentSoft), onSecondaryContainer = o(c.text), background = o(c.wall), onBackground = o(c.text),
        surface = o(c.surface), onSurface = o(c.text), surfaceVariant = o(c.selected), onSurfaceVariant = o(c.muted), surfaceContainer = o(c.surface),
        surfaceContainerLow = o(c.surface), surfaceContainerLowest = o(c.surface), surfaceContainerHigh = o(c.surface), surfaceContainerHighest = o(c.selected),
        outline = o(c.line), outlineVariant = o(c.line), error = o(c.danger), surfaceTint = Color.Transparent,
    )
    val family = remember {
        // One weight of the typeface for each that is used here.
        object { val normal = FontFamily(FontFace(Type.face(16.0, 400.0))); val strong = FontFamily(FontFace(Type.face(16.0, 620.0))); val large = FontFamily(FontFace(Type.face(28.0, 700.0))) }
    }
    val t = Typography()
    fun androidx.compose.ui.text.TextStyle.of(f: FontFamily) = copy(fontFamily = f, fontWeight = FontWeight.Normal, letterSpacing = 0.sp)
    val type = Typography(
        headlineLarge = t.headlineLarge.of(family.large).copy(letterSpacing = (-0.6).sp), headlineMedium = t.headlineMedium.of(family.large).copy(letterSpacing = (-0.5).sp),
        headlineSmall = t.headlineSmall.of(family.large).copy(letterSpacing = (-0.3).sp), titleLarge = t.titleLarge.of(family.strong), titleMedium = t.titleMedium.of(family.strong),
        titleSmall = t.titleSmall.of(family.strong), bodyLarge = t.bodyLarge.of(family.normal), bodyMedium = t.bodyMedium.of(family.normal),
        bodySmall = t.bodySmall.of(family.normal), labelLarge = t.labelLarge.of(family.strong).copy(fontSize = 15.sp), labelMedium = t.labelMedium.of(family.strong), labelSmall = t.labelSmall.of(family.normal),
    )
    CompositionLocalProvider(LocalColours provides c) { MaterialTheme(scheme, Shapes(extraSmall = RoundedCornerShape(14.dp)), type) { content() } }
}

@Composable
fun Symbol(@DrawableRes icon: Int, modifier: Modifier = Modifier, size: Dp = 22.dp, tint: Color = colours.text.color) =
    Icon(painterResource(icon), null, modifier.size(size), tint)

/** A button that is only an icon, with its name for those who listen. */
@Composable
fun Key(@DrawableRes icon: Int, @StringRes name: Int, modifier: Modifier = Modifier, enabled: Boolean = true, tint: Color = colours.text.color, act: () -> Unit) {
    IconButton(act, modifier.size(48.dp), enabled) { Icon(painterResource(icon), stringResource(name), Modifier.size(22.dp), if (enabled) tint else tint.copy(alpha = 0.3f)) }
}

/** The bars that float over the walls. */
@Composable
fun Floating(modifier: Modifier = Modifier, shape: Shape = RoundedCornerShape(26.dp), content: @Composable RowScope.() -> Unit) {
    val c = colours
    Surface(modifier, shape, c.surface.color.copy(alpha = 0.97f), border = BorderStroke(0.7.dp, c.line.color), shadowElevation = 6.dp) {
        Row(Modifier.heightIn(min = 52.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically, content = content)
    }
}

@Composable
fun Choice(@StringRes name: Int, @DrawableRes icon: Int, isDanger: Boolean = false, act: () -> Unit) {
    val tint = (if (isDanger) colours.danger else colours.text).color
    DropdownMenuItem({ Text(stringResource(name), color = tint, style = MaterialTheme.typography.bodyLarge) }, act, leadingIcon = { Symbol(icon, tint = tint) })
}

/** A button as wide as the page. */
@Composable
fun Wide(name: String, isFirst: Boolean = true, enabled: Boolean = true, busy: Boolean = false, act: () -> Unit) {
    val shape = RoundedCornerShape(14.dp)
    val size = Modifier.fillMaxWidth().heightIn(min = 52.dp)
    if (isFirst) {
        Button(act, size, enabled && !busy, shape, ButtonDefaults.buttonColors(colours.accent.color, Color.White, colours.accent.color.copy(alpha = if (busy) 1f else 0.4f), Color.White)) {
            if (busy) CircularProgressIndicator(Modifier.size(22.dp), Color.White, strokeWidth = 2.5.dp) else Text(name, style = MaterialTheme.typography.titleMedium)
        }
    } else {
        OutlinedButton(act, size, enabled && !busy, shape, ButtonDefaults.outlinedButtonColors(colours.surface.color, colours.text.color), border = BorderStroke(1.dp, colours.line.color)) {
            Text(name, style = MaterialTheme.typography.titleMedium)
        }
    }
}

/** As wide as they can be: the system's own width makes a dialog with a field lay itself out again and again. */
private object Asking {
    val size = Modifier.padding(horizontal = 32.dp).widthIn(max = 420.dp).fillMaxWidth()
    val own = DialogProperties(usePlatformDefaultWidth = false)
}

/** Asks for a name, or an address. */
@Composable
fun AskName(title: String, name: String, button: String, isAddress: Boolean = false, close: () -> Unit, done: (String) -> Unit) {
    var text by remember { mutableStateOf(TextFieldValue(name, TextRange(0, name.length))) }
    val focus = remember { FocusRequester() }
    fun end() {
        close()
        done(text.text.trim())
    }
    AlertDialog(
        close, { TextButton(::end) { Text(button) } }, dismissButton = { TextButton(close) { Text(stringResource(R.string.cancel)) } },
        title = { Text(title, style = MaterialTheme.typography.titleLarge) },
        text = {
            OutlinedTextField(
                text, { text = it }, Modifier.fillMaxWidth().focusRequester(focus), singleLine = true, shape = RoundedCornerShape(12.dp),
                placeholder = { Text(if (isAddress) "https://" else stringResource(R.string.name)) },
                keyboardOptions = KeyboardOptions(
                    if (isAddress) KeyboardCapitalization.None else KeyboardCapitalization.Sentences, keyboardType = if (isAddress) KeyboardType.Uri else KeyboardType.Text,
                    imeAction = ImeAction.Done,
                ),
                keyboardActions = KeyboardActions { end() },
            )
        },
        modifier = Asking.size, properties = Asking.own,
    )
    LaunchedEffect(Unit) { focus.requestFocus() }
}

/** Asks before something that cannot be taken back with a button. */
@Composable
fun AskFirst(title: String, words: String?, button: String, close: () -> Unit, done: () -> Unit) {
    AlertDialog(
        close, { TextButton({ close(); done() }) { Text(button, color = colours.danger.color) } },
        dismissButton = { TextButton(close) { Text(stringResource(R.string.cancel)) } },
        title = { Text(title, style = MaterialTheme.typography.titleLarge) }, text = words?.let { { Text(it, style = MaterialTheme.typography.bodyLarge) } },
        modifier = Asking.size, properties = Asking.own,
    )
}

/** A screen over the others, with its name and a way back. */
@Composable
fun Over(title: String, close: () -> Unit, end: @Composable RowScope.() -> Unit = {}, content: @Composable ColumnScope.() -> Unit) {
    Dialog(close, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Surface(Modifier.fillMaxSize(), color = colours.wall.color) {
            Column(Modifier.windowInsetsPadding(WindowInsets.safeDrawing)) {
                Row(Modifier.heightIn(min = 60.dp).padding(horizontal = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Key(R.drawable.ic_close, R.string.close, act = close)
                    Text(title, Modifier.weight(1f).padding(start = 6.dp), maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.titleLarge)
                    end()
                }
                content()
            }
        }
    }
}

/** A wall among those to choose from. */
@Composable
fun PlaceRow(p: Destination.Place, isChosen: Boolean = false, choose: () -> Unit) {
    val c = LocalContext.current
    Row(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = choose).heightIn(min = 56.dp).padding(horizontal = 24.dp, vertical = 8.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        BadgeMark(p.badge, 32.dp)
        Column(Modifier.weight(1f)) {
            Text(Words.title(c, p.title), style = MaterialTheme.typography.bodyLarge)
            if (p.path.isNotEmpty()) Text(p.path.joinToString(" › ") { Words.title(c, it) }, color = colours.muted.color, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (isChosen) Symbol(R.drawable.ic_check, tint = colours.accentText.color)
    }
}

@Composable
fun Centred(content: @Composable () -> Unit) = Box(Modifier.fillMaxSize(), Alignment.Center) { content() }
