package app.opentodo.wall

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import app.opentodo.wall.core.Badge
import app.opentodo.wall.core.Api
import app.opentodo.wall.core.Caught
import app.opentodo.wall.core.Hash
import app.opentodo.wall.core.Json
import app.opentodo.wall.core.Limits
import app.opentodo.wall.core.Refusal
import app.opentodo.wall.core.newId
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** Where what is caught goes: the walls to choose from, as the app last saw them. For the share menu and the widgets. */
class Destination(val origin: String, val walls: List<Place>, val last: String?, val limits: Limits) {
    /** `path` is the names of the walls it is in, the outermost first. */
    data class Place(val id: String, val title: String, val path: List<String>, val badge: Badge)

    val chosen get() = walls.firstOrNull { it.id == last } ?: walls.firstOrNull()

    companion object {
        private fun file(c: Context) = File(c.filesDir, "destination.json")
        fun now(c: Context): Destination? = try {
            val m = Json.map(file(c).readText())
            Destination(
                m["origin"] as String, (m["walls"] as List<*>).map { (it as Map<*, *>).let { p -> Place(p["id"] as String, p["title"] as String, (p["path"] as List<*>).map { s -> s as String }, Badge.of(p["id"] as String, p["icon"] as? String ?: "", p["color"] as? String ?: "")) } },
                m["last"] as? String, Limits.of(m["limits"]),
            )
        } catch (_: Exception) {
            null // not written yet, or by another version of the app
        }

        fun set(c: Context, d: Destination?) {
            if (d == null) { file(c).delete(); return }
            val part = File(c.filesDir, "destination.part")
            part.writeText(Json.write(mapOf(
                "origin" to d.origin, "walls" to d.walls.map { mapOf("id" to it.id, "title" to it.title, "path" to it.path, "icon" to it.badge.sign, "color" to it.badge.colour) }, "last" to d.last,
                "limits" to d.limits.fields,
            )))
            part.renameTo(file(c))
        }
        fun chose(c: Context, wall: String) = now(c)?.let { set(c, Destination(it.origin, it.walls, wall, it.limits)) }
    }
}

/**
 * What was caught by the share menu and the server does not have yet. Each is a folder with the whole request in it, which the system
 * lets the app send when there is a network, also when it is closed.
 */
object Outbox {
    class Problem(val words: Int, val name: String = "") : Exception()

    private fun folder(c: Context) = File(c.filesDir, "outbox")
    private val sending = Mutex()

    /** Keeps the pieces and begins to send them. */
    suspend fun add(c: Context, pieces: List<Piece>, wall: String) = withContext(Dispatchers.IO) {
        val to = Destination.now(c) ?: throw Problem(R.string.open_first)
        val id = newId()
        val work = File(c.cacheDir, "sending-$id").apply { mkdirs() }
        try {
            val parts = ArrayList<Caught.Part>()
            val cards = pieces.map { piece ->
                when (piece) {
                    is Piece.Words -> Caught.Item("note", piece.text.take(20_000))
                    is Piece.Link -> Caught.Item("link", piece.title.take(500), piece.url)
                    is Piece.Picture -> {
                        val p = try { PictureFile.of(piece.file, to.limits) } catch (_: TooHeavy) { throw Problem(R.string.too_large_named, piece.file.name) }
                            ?: throw Problem(R.string.cannot_be_read)
                        val hash = Hash.of(p.data)
                        fun kept(kind: String, data: ByteArray) { parts += Caught.Part(kind, hash, File(work, "$kind $hash").apply { writeBytes(data) }) }
                        kept("picture", p.data)
                        kept("small", p.small)
                        val original = p.original?.let { f -> Hash.of(f).also { parts += Caught.Part("file", it, f) } }
                        Caught.Item("image", picture = hash, original = original ?: "", size = p.original?.let { Pictures.sizeOf(it, piece.file.name) } ?: "")
                    }
                    is Piece.Other -> {
                        if (piece.file.length() > to.limits.file) throw Problem(R.string.too_large_named, piece.file.name)
                        val hash = Hash.of(piece.file)
                        parts += Caught.Part("file", hash, piece.file)
                        Caught.Item("file", piece.file.name.take(500), file = hash, size = Pictures.sizeOf(piece.file, piece.file.name))
                    }
                }
            }
            if (cards.isEmpty()) throw Problem(R.string.nothing_to_add)
            val body = File(work, "body")
            Caught(id, wall, c.getString(R.string.from_the_phone), cards).write(parts.distinctBy { it.kind + it.hash }, body)
            val place = File(folder(c), id).apply { mkdirs() }
            if (!body.renameTo(File(place, "body"))) throw Problem(R.string.cannot_be_read)
        } finally {
            work.deleteRecursively()
        }
        Errands.ask(c)
    }

    /** What still waits, the ones the server refused apart. */
    fun waiting(c: Context): Pair<Int, Int> {
        val all = folder(c).listFiles() ?: emptyArray()
        val refused = all.count { File(it, "refused").exists() }
        return all.size - refused to refused
    }

    /** Sends what waits, and says whether all is done. */
    suspend fun send(c: Context): Boolean = sending.withLock {
        val key = Secrets(c)[Secrets.KEY] ?: return true
        val to = Destination.now(c) ?: return true
        val api = Api(to.origin, null, AppModel.agent(c)) { ClientCert.secure(c, it) }
        var all = true
        for (place in (folder(c).listFiles() ?: emptyArray()).sortedBy { it.lastModified() }) {
            val body = File(place, "body")
            if (File(place, "refused").exists() || !body.exists()) continue
            try {
                api.sendCaught(place.name, body, key)
                place.deleteRecursively()
            } catch (e: Refusal) {
                // No room for a picture now: it waits, and the rest goes on.
                if (e.code == "no_room") { all = false; continue }
                if (!e.isFinal) return e.isSignedOut
                // The server will not take it: it stays, and the app says so.
                File(place, "refused").createNewFile()
            }
        }
        all
    }

    fun clear(c: Context) { folder(c).deleteRecursively() }
}

/** What the system lets the app do once there is a network, also when it is closed: send what was caught and what was changed. */
class Errands : JobService() {
    private var work: Job? = null

    override fun onStartJob(p: JobParameters): Boolean {
        val model = (application as WallApp).model
        work = model.scope.launch {
            val done = model.errands()
            jobFinished(p, !done)
        }
        return true
    }
    override fun onStopJob(p: JobParameters): Boolean {
        work?.cancel()
        return true
    }

    companion object {
        fun ask(c: Context) {
            val job = JobInfo.Builder(1, ComponentName(c, Errands::class.java)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true).setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL).build()
            c.getSystemService(JobScheduler::class.java).schedule(job)
        }
    }
}
