package app.opentodo.wall.core

import java.io.File
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.nio.file.Files
import java.util.Base64
import java.util.concurrent.Executors
import kotlin.concurrent.thread
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume.assumeTrue
import org.junit.Test

/** Two phones and a real server: run by scripts/try-phones.sh, which starts one that nobody has set up. */
class LiveTest {
    private class Phone(val store: Store, val sync: Sync, val files: FileStore)

    private fun folder(): File = Files.createTempDirectory("wall").toFile()

    private suspend fun CoroutineScope.phone(api: Api, now: () -> Long = System::currentTimeMillis): Phone {
        val kept = MemoryKept()
        val disk = Executors.newSingleThreadExecutor { Thread(it).apply { isDaemon = true } }.asCoroutineDispatcher()
        val store = Store.open(kept, this, disk, now)
        val files = FileStore(folder(), kept, disk)
        return Phone(store, Sync(store, api, files, "Ada", this), files)
    }

    private suspend fun until(what: String, ok: () -> Boolean) {
        repeat(100) {
            if (ok()) return
            delay(50)
        }
        fail("not yet: $what")
    }

    @Test fun twoPhones() {
        val origin = System.getenv("WALL_TEST_SERVER")
        val code = System.getenv("WALL_TEST_CODE")
        assumeTrue("no server", origin != null && code != null)
        // Java keeps this header to itself; Android does not.
        System.setProperty("sun.net.http.allowRestrictedHeaders", "true")
        runBlocking {
            val door = Api(origin, agent = "OpenTodoWall/test (Android)")
            assertTrue(door.status().setup)
            try { door.setUp("wrong", "Ada", "ada@example.com", "correct horse"); fail() } catch (e: Refusal) { assertEquals("wrong_code", e.code) }
            val (api, ada) = door.setUp(code, "Ada", "ada@example.com", "correct horse")
            assertEquals("Ada", ada.name)
            val (other, _) = door.signIn("ada@example.com", "correct horse")

            val a = phone(api)
            val b = phone(other)
            b.sync.start()
            assertEquals(Sync.State.saved, b.sync.state)

            // Written before there was a network, it arrives by itself where the other looks.
            var wall = ""
            var note = ""
            a.store.edit {
                wall = it.add(Kind.wall, mapOf("title" to "Città"))
                note = it.add(Kind.card, mapOf("wall" to wall, "text" to "one", "x" to 1.5))
            }
            a.sync.start()
            until("the note at b") { b.store.cardsOf(wall).map { it.text } == listOf("one") }

            // Each changes another field of the same card, and both end with the same.
            a.store.edit { it.card(note, "x" to 300.0) }
            b.store.edit { it.card(note, "text" to "two") }
            until("the same card") {
                val (one, two) = a.store.cardsOf(wall) to b.store.cardsOf(wall)
                one == two && one.first().text == "two" && one.first().x == 300.0
            }

            // A picture goes before the card that shows it.
            val png = Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")
            val hash = a.files.add(png, png)
            a.store.edit { it.add(Kind.card, mapOf("wall" to wall, "type" to "image", "picture" to hash, "h" to 50.0)) }
            until("the picture at b") { b.store.cardsOf(wall).any { it.picture == hash } }
            val small = b.files.small(hash)
            val whole = b.files.whole(hash, isPicture = true)
            assertArrayEquals(png, small.readBytes())
            assertArrayEquals(png, whole.readBytes())
            val plan = File(folder(), "plan.pdf").apply { writeText("%PDF-1.7 a plan") }
            val file = a.files.add(plan)
            a.sync.run()
            assertArrayEquals(plan.readBytes(), b.files.whole(file, isPicture = false).readBytes())

            // One that the server cannot read holds back nothing.
            a.store.edit { it.card(note, "text" to "a".repeat(200_000)) }
            a.store.edit { it.card(note, "y" to 77.0) }
            until("what came after") { b.store.cardsOf(wall).first { it.id == note }.y == 77.0 }
            assertEquals(0, a.store.kept.waits())

            // Who looks at the same wall.
            a.sync.here(wall, Box(0.0, 0.0, 100.0, 50.0))
            until("a at b") { b.sync.people.firstOrNull()?.view == listOf(0.0, 0.0, 100.0, 50.0) }

            // Caught while the app was closed, and sent twice.
            val key = api.phoneKey()
            val caught = Caught(wall = wall, section = "Phone", cards = listOf(
                Caught.Item("note", "Ciao è"), Caught.Item("image", picture = hash), Caught.Item("file", "Plan", file = file, size = "15 pdf"),
            ))
            val body = File(folder(), "body")
            caught.write(listOf(Caught.Part("picture", hash, whole), Caught.Part("small", hash, small), Caught.Part("file", file, plan)), body)
            repeat(2) { api.sendCaught(caught.id, body, key) }
            until("what was caught") { a.store.cardsOf(wall).any { it.text == "Ciao è" } }
            assertEquals(1, a.store.cardsOf(wall).count { it.type == Type.zone })
            assertEquals(1, a.store.cardsOf(wall).count { it.type == Type.file })

            // With the file as it was beside the picture, from a server that says how much it takes.
            if (api.status().limits != null) {
                val more = Caught(wall = wall, section = "Phone", cards = listOf(Caught.Item("image", picture = hash, original = file, size = "15 jpg")))
                more.write(listOf(Caught.Part("picture", hash, whole), Caught.Part("file", file, plan)), body)
                api.sendCaught(more.id, body, key)
                until("the original") { a.store.cardsOf(wall).any { it.original == file && it.about.kind == "jpg" } }
            }

            // A phone whose clock is a day ahead.
            val c = phone(other) { System.currentTimeMillis() + 86_400_000 }
            c.store.edit { it.add(Kind.card, mapOf("wall" to wall, "text" to "from tomorrow")) }
            c.sync.start()
            assertEquals(Sync.State.saved, c.sync.state)
            until("what the early phone wrote") { a.store.cardsOf(wall).any { it.text == "from tomorrow" } }

            // Signed out: it says so, and keeps what was not sent.
            other.signOut()
            b.store.edit { it.card(note, "text" to "later") }
            until("signed out") { b.sync.state == Sync.State.signedOut }
            assertEquals(1, b.store.kept.waits())
            for (p in listOf(a, b, c)) p.sync.stop()

            // Nobody there.
            val d = phone(Api("http://127.0.0.1:9", agent = "test"))
            d.sync.start()
            assertEquals(Sync.State.offline, d.sync.state)
            d.sync.stop()
        }
    }

    /** A server whose space is full takes the words, and the picture waits on the phone. */
    @Test fun noRoom() {
        System.setProperty("sun.net.http.allowRestrictedHeaders", "true")
        val heard = java.util.Collections.synchronizedList(ArrayList<String>())
        ServerSocket(0, 50, InetAddress.getLoopbackAddress()).use { server ->
            thread(isDaemon = true) {
                while (true) {
                    val visit = try { server.accept() } catch (_: IOException) { break }
                    visit.use {
                        val from = it.getInputStream().buffered()
                        fun line() = generateSequence { from.read().takeIf { b -> b >= 0 && b != 10 } }.map(Int::toChar).joinToString("").trim()
                        val what = line()
                        val length = generateSequence { line().takeIf(String::isNotEmpty) }.toList().firstOrNull { h -> h.startsWith("Content-Length", true) }?.substringAfter(':')?.trim()?.toInt() ?: 0
                        repeat(length) { from.read() }
                        heard += what.substringBeforeLast(' ')
                        val (code, said) = when {
                            "/pictures/" in what -> "507 Insufficient Storage" to """{"error":{"code":"no_room","message":""}}"""
                            "/news" in what -> "404 Not Found" to "{}"
                            else -> "200 OK" to """{"changes":[],"more":false}"""
                        }
                        it.getOutputStream().write("HTTP/1.1 $code\r\nContent-Length: ${said.length}\r\nConnection: close\r\n\r\n$said".toByteArray())
                    }
                }
            }
            runBlocking {
                val a = phone(Api("http://127.0.0.1:${server.localPort}", "s=1", "test"))
                val hash = a.files.add(byteArrayOf(1, 2, 3), byteArrayOf(1))
                a.store.edit { it.add(Kind.card, mapOf("wall" to "w", "type" to "image", "picture" to hash)) }
                a.sync.start()
                assertEquals(Sync.State.noRoom, a.sync.state)
                assertEquals(listOf(hash), a.store.onDisk { it.waiting() }.map { it.hash })
                assertEquals(1, a.store.onDisk { it.waits() })
                a.sync.run()
                assertEquals("it is not sent again at once", 1, heard.count { "/pictures/" in it })
                assertTrue(a.sync.lost.isEmpty())
                a.sync.stop()
                coroutineContext[kotlinx.coroutines.Job]!!.children.forEach { it.cancel() }
            }
        }
    }
}
