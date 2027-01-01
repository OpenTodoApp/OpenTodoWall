package app.opentodo.wall.core

import java.io.File
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The pictures and files on this device: those made here, until the server has them and after, and those asked for. */
class FileStore(private val folder: File, private val kept: Kept, private val disk: CoroutineDispatcher) {
    @Volatile var api: Api? = null
    private val coming = ConcurrentHashMap<String, CompletableDeferred<File>>()

    init { for (name in listOf("small", "whole")) File(folder, name).mkdirs() }

    private fun place(hash: String, small: Boolean) = File(File(folder, if (small) "small" else "whole"), hash)

    /** Where a file is, if it is here. */
    fun here(hash: String, small: Boolean): File? = place(hash, small).takeIf { it.exists() }

    private fun write(to: File, data: ByteArray) {
        val part = File(to.path + "." + newId())
        part.writeBytes(data)
        part.renameTo(to)
    }

    /** Takes a picture in, with its small version, and sends it when it can. */
    suspend fun add(picture: ByteArray, small: ByteArray): String {
        val hash = withContext(Dispatchers.IO) {
            Hash.of(picture).also {
                write(place(it, false), picture)
                write(place(it, true), small)
            }
        }
        withContext(disk) { kept.wait(Waiting(hash, isPicture = true)) }
        return hash
    }

    /** Takes a copy of any other file in. */
    suspend fun add(file: File): String {
        val hash = withContext(Dispatchers.IO) {
            Hash.of(file).also { h -> if (!place(h, false).exists()) file.copyTo(File(place(h, false).path + "." + newId())).renameTo(place(h, false)) }
        }
        withContext(disk) { kept.wait(Waiting(hash, isPicture = false)) }
        return hash
    }

    /** A picture's small version, from here or from the server. */
    suspend fun small(hash: String): File = bring(hash, true, "/pictures/$hash?small")

    /** A picture or a file whole. */
    suspend fun whole(hash: String, isPicture: Boolean): File = bring(hash, false, if (isPicture) "/pictures/$hash" else "/files/$hash")

    private suspend fun bring(hash: String, small: Boolean, path: String): File {
        here(hash, small)?.let { return it }
        val mine = CompletableDeferred<File>()
        coming.putIfAbsent("$small $hash", mine)?.let { return it.await() }
        try {
            val to = place(hash, small)
            (api ?: throw Refusal("offline")).download(path, to)
            mine.complete(to)
            return to
        } catch (e: Throwable) {
            mine.completeExceptionally(if (e is Refusal) e else Refusal("offline"))
            throw e
        } finally {
            coming.remove("$small $hash")
        }
    }

    /** Brings the small pictures of the walls here, for when there is no network. */
    suspend fun copy(hashes: Set<String>) {
        for (hash in hashes.sorted()) {
            if (here(hash, true) == null) try { small(hash) } catch (e: Refusal) { if (e.code == "offline") return }
        }
    }

    /** Makes room: whole files not opened for the longest go first, never one that waits for the server. */
    suspend fun tidy(most: Long = 600L shl 20) {
        val waiting = withContext(disk) { kept.waiting() }.map { it.hash }.toSet()
        withContext(Dispatchers.IO) {
            var room = most
            for (f in (File(folder, "whole").listFiles() ?: emptyArray()).filter { it.name !in waiting }.sortedByDescending { it.lastModified() }) {
                room -= f.length()
                if (room < 0) f.delete()
            }
        }
    }
}
