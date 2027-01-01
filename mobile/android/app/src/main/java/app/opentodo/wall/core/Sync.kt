package app.opentodo.wall.core

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/** Sends what this device did and takes in what others did, whenever there is a network (web/src/data/sync.ts). */
class Sync(private val store: Store, val api: Api, private val files: FileStore, private val name: String, private val scope: CoroutineScope) {
    enum class State { saved, saving, offline, signedOut, /** For pictures and files: the words are saved. */ noRoom }
    var state = State.saving
        private set(v) { if (field != v) { field = v; onChange() } }

    /** Who is here. */
    var people: List<Onlooker> = emptyList()
        private set(v) { if (field != v) { field = v; onChange() } }

    /** What the server does not take, by its hash. */
    val lost = HashSet<String>()
    var onChange: () -> Unit = {}

    /** This window, among those of everyone who is here. */
    val window = newId()
    private var seq = 0L

    /** The change at that place, by which the server tells whether it is still the one this device knows. */
    private var last = ""
    private var running: Job? = null
    private var again = false
    private var retry: Job? = null
    private var wait = 2000L
    private var news: Job? = null
    private var stopped = true

    /** Begins, or goes on after the app was away. */
    suspend fun start() {
        if (!stopped) return run()
        stopped = false
        files.api = api
        val (at, id) = store.onDisk { (it.about("seq")?.toLongOrNull() ?: 0L) to (it.about("last") ?: "") }
        seq = at
        last = id
        store.onWrite = { scope.launch { run() } }
        listen()
        run()
    }

    fun stop() {
        stopped = true
        store.onWrite = {}
        retry?.cancel()
        news?.cancel()
        people = emptyList()
    }

    private fun listen() {
        news?.cancel()
        news = scope.launch {
            while (isActive) {
                api.news(window, name) { told -> if (told is News.People) people = told.all else scope.launch { run() } }
                people = emptyList()
                if (stopped || state == State.signedOut) return@launch
                delay(5000)
            }
        }
    }

    /** Tells the others which part of a wall is seen here. */
    suspend fun here(wall: String, view: Box?) { try { api.here(window, wall, view) } catch (_: Refusal) {} }

    /** One exchange at a time; one asked for meanwhile follows it. */
    suspend fun run() {
        again = true
        if (running?.isActive != true) running = scope.launch { loop() }
        running?.join()
    }

    private suspend fun loop() {
        retry?.cancel()
        try {
            while (again && !stopped) {
                again = false
                store.settled()
                push()
                pull()
            }
            wait = 2000
            state = if (noRoom > 0) State.noRoom else State.saved
            if (noRoom > 0) retry = scope.launch {
                delay(ROOM_AGAIN)
                scope.launch { run() }
            }
        } catch (e: Refusal) {
            if (stopped) return
            if (e.isSignedOut) {
                state = State.signedOut
                return
            }
            state = State.offline
            val pause = wait
            wait = minOf(wait * 2, 60_000)
            retry = scope.launch {
                delay(pause)
                // Not as a child of this wait, which the next exchange ends.
                scope.launch { run() }
            }
        }
    }

    private suspend fun push() {
        // Pictures first: a card must not arrive elsewhere before its picture can be asked for. Other files last: a long film must
        // not keep the words of a wall waiting.
        pushFiles(pictures = true)
        pushChanges()
        pushFiles(pictures = false)
    }

    /** The server's space is full: until this time what waits is not sent again. */
    private var noRoom = 0L

    private suspend fun pushFiles(pictures: Boolean) {
        if (System.nanoTime() / 1_000_000 < noRoom) return
        if (pictures) noRoom = 0
        for (w in store.onDisk { it.waiting() }) {
            if (w.isPicture != pictures) continue
            state = State.saving
            try {
                api.put(if (w.isPicture) "/pictures/${w.hash}" else "/files/${w.hash}", files.here(w.hash, false) ?: throw Refusal("not_found"))
                if (w.isPicture) files.here(w.hash, true)?.let { api.put("/pictures/${w.hash}/small", it) }
            } catch (e: Refusal) {
                // No room now is not no for ever: the file waits here, and the words go on.
                if (e.code == "no_room") {
                    noRoom = System.nanoTime() / 1_000_000 + ROOM_AGAIN
                    return
                }
                if (!e.isFinal) throw e
                lost.add(w.hash) // the server will never take it: the card stays without it
            }
            store.onDisk { it.fileSent(w.hash) }
        }
    }

    private suspend fun pushChanges() {
        // No room on the device: what was done goes straight to the server.
        while (store.broken && store.unkept.isNotEmpty()) {
            val batch = store.unkept.take(BATCH)
            api.send(batch)
            store.keeps(batch)
        }
        var most = BATCH
        while (true) {
            val batch = store.onDisk { kept ->
                var bytes = 0
                val all = kept.outbox(most)
                all.take(maxOf(1, all.takeWhile { bytes += Json.write(it.change.value).length * 2 + 250; bytes < BYTES }.size))
            }
            if (batch.isEmpty()) return
            state = State.saving
            try {
                api.send(batch.map { it.change })
                store.onDisk { it.sent(batch.map { b -> b.n }) }
                most = minOf(BATCH, most * 2)
            } catch (e: Refusal) {
                when {
                    e.code == "clock" -> restamp()
                    !e.isFinal -> throw e
                    // One change the server does not take must not hold back the others: it is looked for by halves.
                    batch.size > 1 -> most = (batch.size + 1) / 2
                    else -> store.onDisk { it.sent(batch.map { b -> b.n }) }
                }
            }
        }
    }

    private suspend fun pull() {
        var more = true
        while (more) {
            val page = api.changes(seq, last)
            if (page.again && seq > 0) {
                store.onDisk { it.again() }
                seq = 0
                last = ""
                again = true
                continue
            }
            val end = page.changes.lastOrNull()
            if (end?.seq != null) {
                store.onDisk { it.keep(page.changes, mine = false, seq = end.seq) }
                seq = end.seq
                last = end.id
                store.take(page.changes)
            }
            more = page.more
        }
    }

    /** This device's clock runs ahead, so its changes are stamped again with the server's time. */
    private suspend fun restamp() {
        store.clock.correct(api.status().now)
        val waiting = store.onDisk { it.outbox(1_000_000) }.map { Queued(it.n, it.change.copy(at = store.clock.stamp())) }
        store.onDisk { it.rewrite(waiting) }
        store.state.restamp(waiting.map { it.change })
    }

    companion object {
        private const val BATCH = 400
        private const val BYTES = 2 shl 20

        /** How long a file waits that the server had no room for. */
        private const val ROOM_AGAIN = 5 * 60_000L
    }
}
