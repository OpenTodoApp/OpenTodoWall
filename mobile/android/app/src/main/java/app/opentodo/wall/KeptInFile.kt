package app.opentodo.wall

import android.content.ContentValues
import android.database.sqlite.SQLiteDatabase
import app.opentodo.wall.core.Change
import app.opentodo.wall.core.Json
import app.opentodo.wall.core.Kept
import app.opentodo.wall.core.Queued
import app.opentodo.wall.core.Waiting
import java.io.File

/** What the phone keeps, in a database of its own (Kept). */
class KeptInFile(file: File) : Kept {
    private val db = SQLiteDatabase.openOrCreateDatabase(file, null).apply {
        enableWriteAheadLogging()
        execSQL("CREATE TABLE IF NOT EXISTS held (entity TEXT, field TEXT, kind TEXT, id TEXT, step TEXT, value TEXT, at TEXT, PRIMARY KEY (entity, field)) WITHOUT ROWID")
        execSQL("CREATE TABLE IF NOT EXISTS outbox (n INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT, field TEXT, kind TEXT, id TEXT, step TEXT, value TEXT, at TEXT)")
        execSQL("CREATE TABLE IF NOT EXISTS about (name TEXT PRIMARY KEY, value TEXT)")
        execSQL("CREATE TABLE IF NOT EXISTS files (hash TEXT PRIMARY KEY, picture INTEGER)")
    }

    private inline fun <T> together(what: () -> T): T {
        db.beginTransactionNonExclusive()
        try {
            return what().also { db.setTransactionSuccessful() }
        } finally {
            db.endTransaction()
        }
    }

    private fun <T> read(sql: String, vararg args: String, row: (android.database.Cursor) -> T): List<T> =
        db.rawQuery(sql, args).use { c -> ArrayList<T>(c.count).apply { while (c.moveToNext()) add(row(c)) } }

    private fun change(c: android.database.Cursor) =
        Change(c.getString(3), c.getString(2), c.getString(0), c.getString(1), Json.read(c.getString(5)), c.getString(6), c.getString(4))

    private fun row(c: Change) = ContentValues(8).apply {
        put("entity", c.entity)
        put("field", c.field)
        put("kind", c.kind)
        put("id", c.id)
        put("step", c.step)
        put("value", Json.write(c.value))
        put("at", c.at)
    }

    override fun held() = read("SELECT entity, field, kind, id, step, value, at FROM held", row = ::change)

    override fun keep(changes: List<Change>, mine: Boolean, seq: Long?) = together {
        db.compileStatement(
            "INSERT INTO held (entity, field, kind, id, step, value, at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (entity, field) DO UPDATE SET " +
                "kind = excluded.kind, id = excluded.id, step = excluded.step, value = excluded.value, at = excluded.at WHERE excluded.at > at",
        ).use { s ->
            for (c in changes) {
                listOf(c.entity, c.field, c.kind, c.id, c.step, Json.write(c.value), c.at).forEachIndexed { i, v -> s.bindString(i + 1, v) }
                s.executeInsert()
                if (mine) db.insertOrThrow("outbox", null, row(c))
            }
        }
        if (seq != null) {
            setAbout("seq", "$seq")
            setAbout("last", changes.last().id)
        }
    }

    override fun outbox(most: Int) =
        read("SELECT entity, field, kind, id, step, value, at, n FROM outbox ORDER BY n LIMIT $most") { Queued(it.getLong(7), change(it)) }

    override fun sent(places: List<Long>) = together { for (n in places) db.delete("outbox", "n = ?", arrayOf("$n")) }

    override fun rewrite(changes: List<Queued>) = together {
        for (q in changes) {
            db.update("outbox", row(q.change), "n = ?", arrayOf("${q.n}"))
            db.insertWithOnConflict("held", null, row(q.change), SQLiteDatabase.CONFLICT_REPLACE)
        }
    }

    override fun again() = together {
        db.execSQL("DELETE FROM outbox")
        db.execSQL("INSERT INTO outbox (entity, field, kind, id, step, value, at) SELECT entity, field, kind, id, step, value, at FROM held ORDER BY at")
        setAbout("seq", "0")
        setAbout("last", "")
    }

    override fun waits() = read("SELECT (SELECT count(*) FROM outbox) + (SELECT count(*) FROM files)") { it.getInt(0) }.first()
    override fun about(name: String) = read("SELECT value FROM about WHERE name = ?", name) { it.getString(0) }.firstOrNull()
    override fun setAbout(name: String, value: String) = db.execSQL("INSERT OR REPLACE INTO about VALUES (?, ?)", arrayOf(name, value))
    override fun waiting() = read("SELECT hash, picture FROM files") { Waiting(it.getString(0), it.getInt(1) == 1) }
    override fun wait(w: Waiting) = db.execSQL("INSERT OR IGNORE INTO files VALUES (?, ?)", arrayOf<Any>(w.hash, if (w.isPicture) 1 else 0))
    override fun fileSent(hash: String) { db.delete("files", "hash = ?", arrayOf(hash)) }

    fun close() = db.close()
}
