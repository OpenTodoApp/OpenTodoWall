package app.opentodo.wall.core

/** What the device keeps, in memory: the phone's own is the database (KeptInFile). */
class MemoryKept : Kept {
    private val held = HashMap<Pair<String, String>, Change>()
    private val out = java.util.TreeMap<Long, Change>()
    private val about = HashMap<String, String>()
    private val files = LinkedHashSet<Waiting>()
    private var n = 0L

    override fun held() = held.values.toList()
    override fun keep(changes: List<Change>, mine: Boolean, seq: Long?) {
        for (c in changes) {
            val now = held[c.entity to c.field]
            if (now == null || now.at < c.at) held[c.entity to c.field] = c
            if (mine) out[++n] = c
        }
        if (seq != null) {
            about["seq"] = "$seq"
            about["last"] = changes.last().id
        }
    }
    override fun outbox(most: Int) = out.entries.take(most).map { Queued(it.key, it.value) }
    override fun sent(places: List<Long>) { out.keys.removeAll(places.toSet()) }
    override fun rewrite(changes: List<Queued>) {
        for (q in changes) {
            out[q.n] = q.change
            held[q.change.entity to q.change.field] = q.change
        }
    }
    override fun again() {
        out.clear()
        for (c in held.values) out[++n] = c
        about["seq"] = "0"
        about["last"] = ""
    }
    override fun waits() = out.size + files.size
    override fun about(name: String) = about[name]
    override fun setAbout(name: String, value: String) { about[name] = value }
    override fun waiting() = files.toList()
    override fun wait(w: Waiting) { files.add(w) }
    override fun fileSent(hash: String) { files.removeAll { it.hash == hash } }
}
