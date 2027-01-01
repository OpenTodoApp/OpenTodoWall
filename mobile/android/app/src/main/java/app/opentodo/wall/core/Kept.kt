package app.opentodo.wall.core

/** A file that waits for the server. A picture has a small version beside it; any other file has none. */
data class Waiting(val hash: String, val isPicture: Boolean)

/** A change that waits for the server, with its place in the queue. */
class Queued(val n: Long, val change: Change)

/**
 * What the device keeps, so that the walls open and change without a network: the change that holds for each field, the changes the
 * server has not had yet, and which files it has not had (web/src/data/db.ts). Called from one thread, away from the screen's.
 */
interface Kept {
    fun held(): List<Change>

    /** Keeps changes; those made here also wait for the server. With `seq` they came from it, up to that place. */
    fun keep(changes: List<Change>, mine: Boolean, seq: Long? = null)
    fun outbox(most: Int): List<Queued>
    fun sent(places: List<Long>)

    /** Writes waiting changes again, with new stamps (Sync.restamp). */
    fun rewrite(changes: List<Queued>)

    /**
     * The server went back to a backup: everything that holds here waits for it again, and its changes are asked for from the first.
     */
    fun again()

    /** How many changes and files wait for the server. */
    fun waits(): Int
    fun about(name: String): String?
    fun setAbout(name: String, value: String)
    fun waiting(): List<Waiting>
    fun wait(w: Waiting)
    fun fileSent(hash: String)
}
