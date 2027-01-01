package app.opentodo.wall

import android.app.Application
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.opentodo.wall.core.badge
import app.opentodo.wall.core.Api
import app.opentodo.wall.core.Box
import app.opentodo.wall.core.Card
import app.opentodo.wall.core.FileStore
import app.opentodo.wall.core.Json
import app.opentodo.wall.core.Limits
import app.opentodo.wall.core.Person
import app.opentodo.wall.core.Refusal
import app.opentodo.wall.core.Store
import app.opentodo.wall.core.Sync
import app.opentodo.wall.core.Type as Kinds
import app.opentodo.wall.core.isUnnamed
import app.opentodo.wall.core.newId
import app.opentodo.wall.core.saveTemplate
import app.opentodo.wall.core.show
import java.io.File
import java.util.concurrent.Executors
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.cancel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class WallApp : Application() {
    lateinit var model: AppModel
        private set

    override fun onCreate() {
        super.onCreate()
        Type.begin(this)
        model = AppModel(this)
        model.begin()
    }
}

/** What the app is asked for from outside: a widget, a shortcut, the tile. */
sealed class Asked {
    data class Capture(val way: Way) : Asked()
    data class Wall(val id: String, val card: String? = null) : Asked()

    companion object {
        private const val SCHEME = "opentodowall"
        fun capture(c: Context, way: Way) = intent(c, "capture", way.name)
        fun wall(c: Context, id: String) = intent(c, "wall", id)
        private fun intent(c: Context, what: String, which: String) =
            Intent(Intent.ACTION_VIEW, Uri.Builder().scheme(SCHEME).authority(what).appendPath(which).build(), c, MainActivity::class.java)
        fun of(i: Intent): Asked? {
            val uri = i.data?.takeIf { it.scheme == SCHEME } ?: return null
            val which = uri.lastPathSegment ?: return null
            return when (uri.authority) {
                "capture" -> Capture(Way.entries.firstOrNull { it.name == which } ?: Way.text)
                "wall" -> Wall(which)
                else -> null
            }
        }
    }
}

/** Who is signed in, and their walls. */
class AppModel(private val c: Context) {
    sealed class Phase {
        object Starting : Phase()
        object Setup : Phase()
        class Walls(val session: Session) : Phase()
    }
    var phase by mutableStateOf<Phase>(Phase.Starting)
        private set
    var asked by mutableStateOf<Asked?>(null)

    /** What was shared to Wall and still waits for the server, and what it refused. */
    var waiting by mutableStateOf(0 to 0)
        private set

    val scope = MainScope()
    private val secrets = Secrets(c)
    private val prefs = c.getSharedPreferences("wall", Context.MODE_PRIVATE)
    private val home = File(c.filesDir, "walls")
    private var opening: Job? = null
    private var asking: Job? = null
    private var isSeen = false

    /** The server used last, to offer it again. */
    val lastOrigin: String get() = prefs.getString("origin", "") ?: ""

    fun api(origin: String, cookie: String? = null) = Api(origin, cookie, agent(c)) { ClientCert.secure(c, it) }

    fun begin() {
        opening = scope.launch {
            withContext(Dispatchers.IO) { Incoming.clear(c) }
            val cookie = secrets[Secrets.SESSION]
            val kept = prefs.getString("session", null)?.let(Json::map)
            if (cookie == null || kept == null || !open(kept, cookie)) phase = Phase.Setup
        }
    }

    private suspend fun open(k: Map<String, Any?>, cookie: String): Boolean {
        val person = Person.of(k["person"]) ?: return false
        val session = try {
            Session.open(c, api(k["origin"] as String, cookie), person, k["demo"] == true, File(home, k["folder"] as String))
        } catch (_: android.database.SQLException) {
            return false
        }
        phase = Phase.Walls(session)
        session.begin()
        key(session.api)
        look()
        return true
    }

    /** Someone signed in on a server. */
    suspend fun enter(api: Api, person: Person, demo: Boolean) {
        (phase as? Phase.Walls)?.session?.end()
        // The same person on the same server finds what the phone could not send yet.
        val old = prefs.getString("session", null)?.let(Json::map)
        val same = !demo && old != null && old["origin"] == api.origin && Person.of(old["person"])?.id == person.id
        if (!same) withContext(Dispatchers.IO) { home.deleteRecursively() }
        val k = mapOf(
            "origin" to api.origin, "person" to mapOf("id" to person.id, "email" to person.email, "name" to person.name), "demo" to demo,
            "folder" to if (same) old!!["folder"] else newId(),
        )
        secrets[Secrets.SESSION] = api.cookie
        prefs.edit().putString("origin", api.origin).putString("session", Json.write(k)).apply()
        if (!same) secrets[Secrets.KEY] = null
        open(k, api.cookie ?: "")
    }

    /** The key for what adds without the app; asked again until the server gives it. In the app's own time: the screen that asked may be gone. */
    private fun key(api: Api) {
        if (asking?.isActive == true || secrets[Secrets.KEY] != null) return
        asking = scope.launch {
            try { secrets[Secrets.KEY] = api.phoneKey() } catch (_: Refusal) { return@launch }
            Errands.ask(c)
        }
    }

    /** Signs out and takes everything off the phone. */
    suspend fun leave() {
        val s = (phase as? Phase.Walls)?.session ?: return
        phase = Phase.Setup
        asking?.cancel()
        s.end()
        try {
            s.api.signOut()
            secrets[Secrets.KEY]?.let { s.api.forgetKey(it) }
        } catch (_: Refusal) {}
        secrets[Secrets.SESSION] = null
        secrets[Secrets.KEY] = null
        prefs.edit().remove("session").apply()
        ClientCert.forget(c)
        withContext(Dispatchers.IO) {
            Destination.set(c, null)
            Outbox.clear(c)
            Previews.clear(c)
            home.deleteRecursively()
            Incoming.clear(c)
        }
        Shortcuts.publish(c, emptyList())
        Widgets.update(c)
        look()
    }

    fun look() { waiting = Outbox.waiting(c) }

    /** The app is on the screen, or went away. */
    fun seen(now: Boolean) {
        isSeen = now
        val s = (phase as? Phase.Walls)?.session ?: return
        if (now) {
            s.begin()
            key(s.api)
            scope.launch { if (waiting.first > 0 || Outbox.waiting(c).first > 0) { Outbox.send(c); look(); s.sync.run() } }
            look()
        } else {
            s.rest { isSeen }
        }
    }

    /** What is to be done when there is a network; says whether it is. The system gives it ten minutes. */
    suspend fun errands(): Boolean {
        opening?.join()
        val sent = Outbox.send(c)
        look()
        val s = (phase as? Phase.Walls)?.session ?: return sent
        if (!isSeen) s.sync.start() else s.sync.run()
        val saved = s.sync.state == Sync.State.saved || s.sync.state == Sync.State.signedOut
        s.publish()
        if (!isSeen) s.sync.stop()
        return sent && saved
    }

    companion object {
        const val DEMO = "https://demo-wall.open-todo.app"
        fun agent(c: Context): String {
            val version = c.packageManager.getPackageInfo(c.packageName, 0).versionName
            // A header takes plain letters only.
            return "OpenTodoWall/$version (${Build.MODEL.filter { it in ' '..'~' && it !in "()" }})"
        }
    }
}

/** The walls of whoever is signed in. */
class Session private constructor(
    private val c: Context, val store: Store, val api: Api, val files: FileStore, val person: Person, val isDemo: Boolean, private val kept: KeptInFile,
    private val scope: CoroutineScope, limits: Limits,
) {
    val sync = Sync(store, api, files, person.name, scope)
    val pictures = Pictures(files, scope, c.getString(R.string.update_wall))

    /** How much the server takes, as it said last. */
    var limits by mutableStateOf(limits)
        private set

    /** Goes up with every change of the walls, for what is on the screen. */
    var version by mutableIntStateOf(0)
        private set
    var state by mutableStateOf(sync.state)
        private set
    var people by mutableStateOf(sync.people)
        private set

    /** A word on what was done, for a moment. */
    var told by mutableStateOf<Int?>(null)
        private set
    private var telling: Job? = null
    fun tell(words: Int?, stays: Boolean = false) {
        telling?.cancel()
        told = words
        if (words != null && !stays) telling = scope.launch { delay(3500); told = null }
    }

    /** Has the server ask the pages of links for their names and pictures. Nobody is asked before the person says so. */
    suspend fun showPages(links: List<Card>, change: (() -> Unit) -> Unit) {
        tell(R.string.asking_the_page, stays = true)
        val got = coroutineScope { links.map { c -> async { c.id to about(c) } }.awaitAll() }.toMap()
        change { store.show(got) }
        tell(if (got.values.any { it.isEmpty() }) R.string.page_has_nothing else null)
    }
    private suspend fun about(c: Card): Map<String, Any?> {
        val (title, address) = try { api.page(c.url) } catch (_: Refusal) { return emptyMap() }
        val name = if (title.isNotEmpty() && c.isUnnamed) mapOf("text" to title) else emptyMap()
        if (address.isEmpty()) return name
        val file = Incoming.place(this.c, "page")
        try {
            api.picture(address, file)
            val p = withContext(Dispatchers.IO) { try { PictureFile.of(file) } catch (_: TooHeavy) { null } } ?: return name
            return name + pictures.add(p).filterKeys { it == "picture" || it == "colors" }
        } catch (_: Refusal) {
            return name
        } finally {
            file.parentFile?.deleteRecursively()
        }
    }

    /** A new wall like another; from a template, it has its name. */
    fun copy(wall: String): String {
        val w = store.state.walls[wall]
        val title = w?.title ?: ""
        var id = ""
        store.edit { id = store.copyWall(it, wall, if (w?.template == true || title.isEmpty()) title else c.getString(R.string.a_copy, title)) }
        return id
    }
    fun saveTemplate(wall: String) {
        store.saveTemplate(wall)
        tell(R.string.saved_template)
    }

    /** The names of what was too large, or could not be read. */
    var refused by mutableStateOf(emptyList<String>())

    /** The cards copied last, to be pasted on any wall. Cut, they went from where they were. */
    class Clip(val ids: List<String>, val cut: Boolean)
    var clip: Clip? = null
    private var copying: Job? = null
    private var drawing: Job? = null

    init {
        store.onChange = { version++ }
        sync.onChange = {
            state = sync.state
            people = sync.people.filter { it.id != sync.window }
        }
    }

    fun launch(what: suspend CoroutineScope.() -> Unit) = scope.launch(block = what)

    fun begin() {
        scope.launch {
            sync.start()
            try {
                api.status().limits?.let { l -> if (l != limits) { limits = l; store.onDisk { it.setAbout("limits", Json.write(l.fields)) } } }
            } catch (_: Refusal) {}
            publish()
            copy()
        }
    }

    /** Brings the small pictures here while there is a network. */
    private fun copy() {
        if (copying?.isActive == true || sync.state != Sync.State.saved && sync.state != Sync.State.noRoom) return
        val all = store.state.cards.values.filter { !it.gone && it.picture.isNotEmpty() }.map { it.picture }.toSet()
        copying = scope.launch {
            files.copy(all)
            files.tidy()
        }
    }

    /** The app goes away: what was written last is still sent, then it stops listening. Without a network, the system lets it later. */
    fun rest(isSeen: () -> Boolean) {
        scope.launch {
            sync.run()
            if (isSeen()) return@launch
            sync.stop()
            if (store.onDisk { it.waits() } > 0) Errands.ask(c)
            publish()
        }
    }

    suspend fun end() {
        sync.stop()
        store.settled()
        store.onDisk { kept.close() }
        scope.cancel()
    }

    /** Tells the others which wall is looked at. */
    fun look(wall: String, view: Box? = null) { scope.launch { sync.here(wall, view) } }

    /** The walls and the walls in them, without some and what is in those. */
    fun places(without: Set<String> = emptySet()): List<Destination.Place> {
        val all = LinkedHashMap<String, Destination.Place>()
        fun put(wall: String, path: List<String>) {
            if (wall in all || wall in without || store.state.walls[wall]?.gone != false) return
            val title = store.title(wall)
            all[wall] = Destination.Place(wall, title, path, store.state.walls[wall].badge)
            for (card in store.cardsOf(wall)) if (card.type == Kinds.wall) put(card.to, path + title)
        }
        for ((w, _) in store.recent()) put(w.id, emptyList())
        return all.values.toList()
    }

    /** Tells the share menu and the widgets which walls there are, and how they look. */
    fun publish() {
        val all = places()
        Destination.set(c, Destination(api.origin, all, Destination.now(c)?.last, limits))
        val tops = all.filter { it.path.isEmpty() }
        Shortcuts.publish(c, tops)
        drawing?.cancel()
        drawing = scope.launch {
            for (round in 0..1) {
                // The pictures are fetched while the walls are drawn the first time.
                if (round > 0) delay(2500)
                for (p in tops.take(12)) Previews.draw(c, Sight(store, p.id), p.id, pictures)
                coroutineScope { ensureActive() }
                Widgets.update(c)
            }
        }
    }

    /** What was caught, as cards, with its pictures and files kept here. What cannot be read is told apart. */
    suspend fun cards(pieces: List<Piece>): List<Map<String, Any?>> {
        val no = ArrayList<String>()
        val cards = pieces.mapNotNull { piece ->
            when (piece) {
                is Piece.Words -> mapOf("type" to Kinds.note, "text" to piece.text.take(20_000))
                is Piece.Link -> mapOf("type" to Kinds.link, "url" to piece.url, "text" to piece.title)
                is Piece.Picture -> {
                    val p = withContext(Dispatchers.IO) { try { PictureFile.of(piece.file, limits) } catch (_: TooHeavy) { null } }
                    if (p == null) null.also { no += piece.file.name } else pictures.add(p, name = piece.file.name)
                }
                is Piece.Other -> if (piece.file.length() > limits.file) null.also { no += piece.file.name } else pictures.add(piece.file, piece.file.name)
            }
        }
        refused = no
        return cards
    }

    companion object {
        suspend fun open(c: Context, api: Api, person: Person, demo: Boolean, folder: File): Session {
            val disk = Executors.newSingleThreadExecutor { Thread(it, "disk") }.asCoroutineDispatcher()
            val kept = withContext(disk) {
                folder.mkdirs()
                KeptInFile(File(folder, "wall.db"))
            }
            val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
            val store = Store.open(kept, scope, disk)
            val limits = store.onDisk { it.about("limits") }?.let { Limits.of(Json.map(it)) } ?: if (demo) Limits(file = Limits().picture) else Limits()
            return Session(c, store, api, FileStore(folder, kept, disk), person, demo, kept, scope, limits)
        }
    }
}
