package app.opentodo.wall

import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.offset
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.clickable
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.opentodo.wall.core.Refusal
import app.opentodo.wall.core.ServerAddress
import kotlinx.coroutines.launch

/** The first start: the address of one's server, then signing in there. Or the demo, which needs nothing. */
@Composable
fun SetupScreen(model: AppModel) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var step by rememberSaveable { mutableStateOf(0) } // the address, signing in, the first account
    var address by rememberSaveable { mutableStateOf(model.lastOrigin) }
    var origin by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var name by rememberSaveable { mutableStateOf("") }
    var code by rememberSaveable { mutableStateOf("") }
    var problem by remember { mutableStateOf("") }
    var isPlain by rememberSaveable { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var asksCertificate by remember { mutableStateOf(false) }

    fun run(what: suspend () -> Unit) {
        if (busy) return
        busy = true
        problem = ""
        asksCertificate = false
        scope.launch {
            try { what() } catch (e: Refusal) { problem = context.getString(Words.refusal(e)) }
            busy = false
        }
    }
    suspend fun play(demo: String) {
        val (mine, person) = model.api(demo).demo()
        model.enter(mine, person, demo = true)
    }
    fun connect() = when (val found = ServerAddress.parse(address)) {
        ServerAddress.Result.Invalid -> problem = context.getString(R.string.write_an_address)
        is ServerAddress.Result.NeedsHttps -> problem = context.getString(R.string.needs_https, found.suggestion)
        is ServerAddress.Result.Ok -> {
            origin = found.origin
            isPlain = found.insecure
            ClientCert.asking = null
            run {
                val status = try { model.api(origin).status() } catch (_: Refusal) {
                    asksCertificate = ClientCert.asking != null
                    problem = context.getString(if (asksCertificate) R.string.wants_a_certificate else R.string.no_wall_here)
                    return@run
                }
                if (status.demo) play(origin) else step = if (status.setup) 2 else 1
            }
        }
    }
    fun signIn() = run {
        val api = model.api(origin)
        val (mine, person) = if (step == 2) api.setUp(code.trim(), name.trim(), email.trim(), password) else api.signIn(email.trim(), password)
        model.enter(mine, person, demo = false)
    }
    val back = { step = 0; problem = "" }
    androidx.activity.compose.BackHandler(step > 0, back)

    @Composable
    fun said() {
        if (problem.isNotEmpty()) Text(problem, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, colours.danger.color)
        else if (isPlain) Text(stringResource(R.string.plain_http), color = colours.warningText.color)
    }

    Box(Modifier.fillMaxSize().background(colours.wall.color).safeDrawingPadding().imePadding(), Alignment.Center) {
        AnimatedContent(step, label = "step") { now ->
            Column(Modifier.verticalScroll(rememberScrollState()).widthIn(max = 440.dp).fillMaxWidth().padding(24.dp), Arrangement.spacedBy(20.dp)) {
                when (now) {
                    0 -> {
                        Image(painterResource(R.drawable.mark), null, Modifier.size(64.dp))
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("OpenTodo Wall", style = MaterialTheme.typography.headlineLarge)
                            Text(stringResource(R.string.everything_together), color = colours.muted.color, style = MaterialTheme.typography.bodyLarge)
                        }
                        Typed(stringResource(R.string.your_servers_address), address, { address = it; problem = "" }, "address", KeyboardType.Uri, hint = "wall.example.com", last = true, go = ::connect)
                        said()
                        if (asksCertificate) Wide(stringResource(R.string.choose_a_certificate), isFirst = false) { activity(context)?.let { ClientCert.choose(it, origin, ::connect) } }
                        Wide(stringResource(R.string.go_on), enabled = address.isNotBlank(), busy = busy, act = ::connect)
                        Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally) {
                            Wide(stringResource(R.string.try_the_demo), isFirst = false, enabled = !busy) { run { play(AppModel.DEMO) } }
                            Text(stringResource(R.string.about_the_demo), color = colours.muted.color, style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center)
                        }
                    }
                    else -> {
                        Box(Modifier.offset(x = (-8).dp).clip(RoundedCornerShape(8.dp)).clickable(role = Role.Button, onClick = back).padding(8.dp)) {
                            Row(Modifier.heightIn(min = 32.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) {
                                Symbol(R.drawable.ic_back, size = 18.dp, tint = colours.accentText.color)
                                Text(origin.substringAfter("://"), color = colours.accentText.color, style = MaterialTheme.typography.titleSmall)
                            }
                        }
                        Text(stringResource(if (now == 1) R.string.sign_in else R.string.make_your_account), style = MaterialTheme.typography.headlineLarge)
                        if (now == 2) {
                            Text(stringResource(R.string.about_the_code), color = colours.muted.color)
                            Typed(stringResource(R.string.code), code, { code = it }, "code")
                            Typed(stringResource(R.string.your_name), name, { name = it }, "name", fill = ContentType.PersonFullName, isName = true)
                        }
                        Typed(stringResource(R.string.email_address), email, { email = it }, "email", KeyboardType.Email, fill = ContentType.Username)
                        Typed(
                            stringResource(if (now == 1) R.string.password else R.string.new_password), password, { password = it }, "password", KeyboardType.Password,
                            fill = if (now == 1) ContentType.Password else ContentType.NewPassword, last = true, go = ::signIn,
                        )
                        said()
                        Wide(
                            stringResource(if (now == 1) R.string.sign_in else R.string.create_account), busy = busy,
                            enabled = email.isNotBlank() && password.isNotEmpty() && (now == 1 || code.isNotBlank()), act = ::signIn,
                        )
                    }
                }
            }
        }
    }
}

/** A field to write in, with its name above. */
@Composable
private fun ColumnScope.Typed(
    label: String, text: String, set: (String) -> Unit, tag: String, type: KeyboardType = KeyboardType.Text, hint: String = "", fill: ContentType? = null,
    isName: Boolean = false, last: Boolean = false, go: () -> Unit = {},
) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Text(label, style = MaterialTheme.typography.titleSmall)
    OutlinedTextField(
        text, set, Modifier.fillMaxWidth().testTag(tag).semantics { fill?.let { contentType = it } }, singleLine = true, shape = RoundedCornerShape(12.dp),
        placeholder = { Text(hint, color = colours.muted.color) },
        visualTransformation = if (type == KeyboardType.Password) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(
            if (isName) KeyboardCapitalization.Words else KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = type,
            imeAction = if (last) ImeAction.Go else ImeAction.Next,
        ),
        keyboardActions = KeyboardActions(onGo = { go() }),
        colors = OutlinedTextFieldDefaults.colors(focusedContainerColor = colours.surface.color, unfocusedContainerColor = colours.surface.color),
    )
}
