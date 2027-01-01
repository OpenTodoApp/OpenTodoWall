package app.opentodo.wall.core

import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** What the server refused, or "offline" when it did not answer. */
class Refusal(val code: String, message: String = "") : Exception(message.ifEmpty { code }) {
    /** The server will never take this. */
    val isFinal get() = code in setOf("unclear", "too_large", "picture", "hash", "not_found", "not_yours", "role", "full")
    val isSignedOut get() = code == "signed_out"
}

data class Person(val id: String, val email: String, val name: String) {
    companion object {
        fun of(m: Any?) = (m as? Map<*, *>)?.let { Person(it["id"] as? String ?: "", it["email"] as? String ?: "", it["name"] as? String ?: "") }
    }
}

/** `setup` when nobody has an account there yet. */
class Status(val version: String, val setup: Boolean, val now: Long, val demo: Boolean, /** Missing when nobody is signed in, or from an older server. */ val limits: Limits?)

/** `again` when the server does not have the last change this device took from it: it went back to a backup. */
class Page(val changes: List<Change>, val more: Boolean, val again: Boolean)

/** Someone who looks at a wall right now. */
data class Onlooker(
    val id: String, val name: String, val wall: String,
    /** What they see, as x, y, w, h, and where they point, on the wall. */
    val view: List<Double>? = null, val at: List<Double>? = null,
) {
    companion object {
        fun of(m: Map<*, *>): Onlooker {
            fun numbers(v: Any?) = (v as? List<*>)?.filterIsInstance<Double>()
            return Onlooker(m["id"] as? String ?: "", m["name"] as? String ?: "", m["wall"] as? String ?: "", numbers(m["view"]), numbers(m["at"]))
        }
    }
}

sealed class News {
    /** The server listens: what happened before is to be asked for. */
    object Opened : News()
    object Changed : News()
    class People(val all: List<Onlooker>) : News()
}

/** The server's API, as its owner. */
class Api(
    val origin: String,
    /** The cookie of the sign-in, as "name=value": the app keeps it, not the system among those of websites. */
    val cookie: String? = null,
    /** What the server calls this device in Account. */
    private val agent: String,
    /** Offers the phone's certificate to a server that asks for one. */
    private val secure: (HttpURLConnection) -> Unit = {},
) {
    private fun open(method: String, path: String, wait: Int = 30_000): HttpURLConnection {
        val c = URL("$origin/api/v1$path").openConnection() as HttpURLConnection
        secure(c)
        c.requestMethod = method
        c.connectTimeout = 15_000
        c.readTimeout = wait
        c.useCaches = false
        // Another address is another server.
        c.instanceFollowRedirects = false
        c.setRequestProperty("Origin", origin)
        c.setRequestProperty("User-Agent", agent)
        if (cookie != null) c.setRequestProperty("Cookie", cookie)
        return c
    }

    /** Sends a request and reads its answer away from the screen's thread; cancelled, it hangs up. */
    private suspend fun <T> call(method: String, path: String, send: (HttpURLConnection) -> Unit = {}, read: (HttpURLConnection) -> T): T =
        withContext(Dispatchers.IO) {
            val c = open(method, path)
            try {
                hangingUp(c) {
                    send(c)
                    if (c.responseCode !in 200..299) throw refusal(c)
                    read(c)
                }
            } catch (e: IOException) {
                currentCoroutineContext().ensureActive()
                throw Refusal("offline", e.message ?: "")
            }
        }

    /** Ends a visit when its work does, or is cancelled: reading waits for nothing but the server. */
    private suspend fun <T> hangingUp(c: HttpURLConnection, work: suspend () -> T): T = coroutineScope {
        val watch = launch(Dispatchers.IO, CoroutineStart.UNDISPATCHED) { try { awaitCancellation() } finally { c.disconnect() } }
        try { work() } finally { watch.cancel() }
    }

    private fun refusal(c: HttpURLConnection): Refusal {
        // What is in front of the server takes less than the server does.
        if (c.responseCode == 413) return Refusal("too_large")
        val said = try { Json.map(c.errorStream?.use { it.readBytes().decodeToString() } ?: "")["error"] as? Map<*, *> } catch (_: Json.Malformed) { null }
        return Refusal(said?.get("code") as? String ?: "offline", said?.get("message") as? String ?: "")
    }

    private fun body(c: HttpURLConnection): Map<String, Any?> = try {
        Json.map(c.inputStream.use { it.readBytes().decodeToString() })
    } catch (_: Json.Malformed) {
        throw Refusal("offline") // a page of something else at this address is no answer of Wall
    }

    private fun write(c: HttpURLConnection, v: Any?) {
        val data = Json.write(v).toByteArray()
        c.doOutput = true
        c.setRequestProperty("Content-Type", "application/json")
        c.outputStream.use { it.write(data) }
    }

    private suspend fun get(path: String): Map<String, Any?> = call("GET", path) { body(it) }
    private suspend fun post(path: String, v: Any?) = call("POST", path, { write(it, v) }) { }

    suspend fun put(path: String, file: File) = call("PUT", path, { c ->
        c.doOutput = true
        c.setFixedLengthStreamingMode(file.length())
        c.outputStream.use { out -> file.inputStream().use { it.copyTo(out, 1 shl 16) } }
    }) { }

    /** Brings a file without holding it in memory. */
    suspend fun download(path: String, to: File) = call("GET", path) { c ->
        val part = File(to.path + "." + newId())
        try {
            c.inputStream.use { from -> part.outputStream().use { from.copyTo(it, 1 shl 16) } }
            if (!part.renameTo(to)) throw IOException("cannot keep it")
        } finally {
            part.delete()
        }
    }

    suspend fun status(): Status = get("/status").let {
        Status(it["version"] as? String ?: throw Refusal("offline"), it["setup"] == true, (it["now"] as? Double ?: 0.0).toLong(), it["demo"] == true, (it["me"] as? Map<*, *>)?.get("limits")?.let(Limits::of))
    }

    /** Signs in and returns the API for whoever is signed in. */
    suspend fun signIn(email: String, password: String) = enter("/signin", mapOf("email" to email, "password" to password))
    suspend fun setUp(code: String, name: String, email: String, password: String) =
        enter("/setup", mapOf("code" to code, "name" to name, "email" to email, "password" to password))
    suspend fun demo() = enter("/demo", emptyMap())

    private suspend fun enter(path: String, v: Map<String, String>): Pair<Api, Person> = call("POST", path, { write(it, v) }) { c ->
        val cookie = c.getHeaderField("Set-Cookie")?.substringBefore(';') ?: throw Refusal("offline")
        Api(origin, cookie, agent, secure) to (Person.of(body(c)["me"]) ?: throw Refusal("offline"))
    }

    suspend fun signOut() = post("/signout", emptyMap<String, Any?>())

    /** Makes the key with which the share menu and the widgets add things (internal/server/phone.go). */
    suspend fun phoneKey(): String = call("POST", "/phone/key", { write(it, emptyMap<String, Any?>()) }) { body(it)["key"] as? String ?: throw Refusal("offline") }

    /** Takes that key back. */
    suspend fun forgetKey(key: String) = Api(origin, null, agent, secure).call("DELETE", "/phone/key", { it.setRequestProperty("Authorization", "Bearer $key") }) { }

    /** What a page says of itself: its name, and the address of its picture. The server asks it; the phone never does. */
    suspend fun page(url: String): Pair<String, String> = call("POST", "/fetch-page", { write(it, mapOf("url" to url)) }) { c ->
        body(c).let { (it["title"] as? String ?: "") to (it["picture"] as? String ?: "") }
    }

    /** A picture of the web, brought by the server. */
    suspend fun picture(url: String, to: File) = call("POST", "/fetch-picture", { write(it, mapOf("url" to url)) }) { c -> to.outputStream().use { c.inputStream.copyTo(it) } }

    suspend fun changes(after: Long, last: String): Page = get("/changes?after=$after" + if (last.isEmpty()) "" else "&last=$last").let { m ->
        @Suppress("UNCHECKED_CAST")
        val all = m["changes"] as? List<Map<String, Any?>> ?: throw Refusal("offline")
        Page(all.map(Change::of), m["more"] == true, m["again"] == true)
    }
    suspend fun send(changes: List<Change>) = post("/changes", mapOf("changes" to changes.map { it.json() }))
    suspend fun here(me: String, wall: String, view: Box?) =
        post("/here", mapOf("me" to me, "wall" to wall) + if (view == null) emptyMap() else mapOf("view" to listOf(view.x, view.y, view.w, view.h)))

    /** Sends what was caught while the app was closed: a whole request, in a file. */
    suspend fun sendCaught(id: String, file: File, key: String) = Api(origin, null, agent, secure).call("POST", "/phone/cards", { c ->
        c.setRequestProperty("Authorization", "Bearer $key")
        c.setRequestProperty("Content-Type", "multipart/form-data; boundary=wall-$id")
        c.doOutput = true
        c.readTimeout = 120_000
        c.setFixedLengthStreamingMode(file.length())
        c.outputStream.use { out -> file.inputStream().use { it.copyTo(out, 1 shl 16) } }
    }) { }

    /** Tells the news for as long as the server does, one at a time, and ends with it. */
    suspend fun news(me: String, name: String, tell: suspend (News) -> Unit) {
        val q = { s: String -> URLEncoder.encode(s, "UTF-8") }
        // The server says something every 25 seconds.
        val c = withContext(Dispatchers.IO) { open("GET", "/news?me=${q(me)}&name=${q(name)}", 60_000) }
        try {
            hangingUp(c) { listen(c, tell) }
        } catch (_: IOException) {
        } catch (_: Json.Malformed) {
        }
    }

    private suspend fun listen(c: HttpURLConnection, tell: suspend (News) -> Unit) {
        val lines = withContext(Dispatchers.IO) {
            if (c.responseCode != 200 || c.contentType?.startsWith("text/event-stream") != true) null else c.inputStream.bufferedReader()
        } ?: return
        tell(News.Opened)
        var event = ""
        while (true) {
            val line = withContext(Dispatchers.IO) { lines.readLine() } ?: return
            when {
                line.isEmpty() -> event = ""
                line.startsWith("event: ") -> event = line.substring(7)
                !line.startsWith("data: ") -> {}
                event == "people" -> (Json.read(line.substring(6)) as? List<*>)?.let { all ->
                    tell(News.People(all.mapNotNull { (it as? Map<*, *>)?.let(Onlooker::of) }))
                }
                else -> tell(News.Changed)
            }
        }
    }
}
