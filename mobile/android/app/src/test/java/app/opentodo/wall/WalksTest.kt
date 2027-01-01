package app.opentodo.wall

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.HardwareRenderer
import android.graphics.PixelFormat
import android.graphics.RenderNode
import android.hardware.HardwareBuffer
import android.media.ImageReader
import android.os.Looper
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.TextView
import android.view.inspector.WindowInspector
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.click
import androidx.compose.ui.test.pinch
import androidx.compose.ui.test.swipe
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import app.opentodo.wall.core.connect
import app.opentodo.wall.core.box
import app.opentodo.wall.core.part
import java.io.File
import java.time.Duration
import javax.crypto.KeyGenerator
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assume.assumeNotNull
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

/** Walks through the app on real servers, as a person does. `scripts/try-phones.sh` starts the servers; `SHOTS` keeps the screens. */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
class WalksTest {
    @get:Rule val rule = createEmptyComposeRule()
    private val shots = System.getenv("SHOTS")?.takeIf { it.isNotEmpty() }?.let(::File)
    private val look = System.getenv("LOOK") ?: "w411dp-h891dp-440dpi"
    private var activity: ActivityScenario<MainActivity>? = null

    @Before fun key() {
        // What draws learns Java's buffers here, on a quiet thread: the first of several at once would stop the tests.
        Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888).copyPixelsFromBuffer(java.nio.ByteBuffer.allocateDirect(4))
        val key = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
        Secrets.key = { key }
    }
    @After fun close() { activity?.close() }

    private fun begin(server: String) {
        RuntimeEnvironment.setQualifiers("+$look")
        val app = RuntimeEnvironment.getApplication()
        app.getSharedPreferences("wall", 0).edit().putString("origin", server).commit()
        activity = ActivityScenario.launch(MainActivity::class.java).moveToState(Lifecycle.State.RESUMED)
    }

    private fun idle(ms: Long) {
        // Both clocks go on: the one of Compose, and the one of the board; and what comes from the server has time to.
        repeat((ms / 50).toInt().coerceAtLeast(1)) {
            Thread.sleep(8)
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(50))
            rule.waitForIdle()
        }
    }
    private fun see(what: SemanticsMatcher, seconds: Int = 15): SemanticsMatcher {
        val until = System.nanoTime() + seconds * 1_000_000_000L
        while (rule.onAllNodes(what).fetchSemanticsNodes().isEmpty()) {
            check(System.nanoTime() < until) { shot("missing-${what.description.filter(Char::isLetter).takeLast(12)}"); "not there: ${what.description}" }
            idle(50)
        }
        return what
    }
    private fun press(what: SemanticsMatcher) { see(what); rule.onAllNodes(what)[0].performClick(); idle(400) }
    private fun text(id: Int) = hasText(RuntimeEnvironment.getApplication().getString(id))
    private fun named(id: Int) = hasContentDescription(RuntimeEnvironment.getApplication().getString(id))

    private fun shot(name: String) {
        val folder = shots ?: return
        idle(300)
        // The chip forgets a wall that was drawn for the picture before.
        runCatching(::board).getOrNull()?.ask()
        idle(300)
        val windows = WindowInspector.getGlobalWindowViews().filter { it.isShown && it.width > 0 }
        val all = windows.first().rootView
        val (w, h) = all.width to all.height
        val node = RenderNode("all").apply { setPosition(0, 0, w, h) }
        val c = node.beginRecording()
        for (v in windows) {
            val p = v.layoutParams as? WindowManager.LayoutParams
            if (p != null && p.flags and WindowManager.LayoutParams.FLAG_DIM_BEHIND != 0) c.drawColor((p.dimAmount * 255).toInt() shl 24)
            val at = IntArray(2).also(v::getLocationOnScreen)
            c.save()
            c.translate(at[0].toFloat(), at[1].toFloat())
            v.draw(c)
            c.restore()
        }
        node.endRecording()
        val reader = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 1, HardwareBuffer.USAGE_GPU_SAMPLED_IMAGE or HardwareBuffer.USAGE_GPU_COLOR_OUTPUT)
        val renderer = HardwareRenderer()
        renderer.setSurface(reader.surface)
        renderer.setContentRoot(node)
        renderer.setLightSourceGeometry(w / 2f, 0f, 1800f, 2400f)
        renderer.setLightSourceAlpha(0.04f, 0.19f)
        renderer.createRenderRequest().setWaitForPresent(true).syncAndDraw()
        reader.acquireNextImage().use { image ->
            val plane = image.planes[0]
            val b = Bitmap.createBitmap(plane.rowStride / plane.pixelStride, h, Bitmap.Config.ARGB_8888)
            b.copyPixelsFromBuffer(plane.buffer)
            folder.mkdirs()
            File(folder, "$name.png").outputStream().use { Bitmap.createBitmap(b, 0, 0, w, h).compress(Bitmap.CompressFormat.PNG, 90, it) }
        }
        renderer.destroy()
        reader.close()
    }

    private fun board(): BoardView {
        fun find(v: View): BoardView? = v as? BoardView ?: (v as? android.view.ViewGroup)?.let { g -> (0 until g.childCount).firstNotNullOfOrNull { find(g.getChildAt(it)) } }
        return WindowInspector.getGlobalWindowViews().firstNotNullOf(::find)
    }

    @Test fun demo() {
        val server = System.getenv("WALL_TEST_DEMO")
        assumeNotNull(server)
        begin(server!!)
        see(text(R.string.go_on))
        shot("01-setup")
        press(text(R.string.go_on))
        see(hasText("Festival Marea"), 30)
        idle(9000)
        shot("02-walls")
        press(hasText("Festival Marea"))
        idle(9000)
        shot("03-wall")
        val all = rule.onAllNodes(isRoot())[0]
        all.performTouchInput { pinch(center + Offset(-60f, -60f), center + Offset(-200f, -200f), center + Offset(60f, 60f), center + Offset(200f, 200f)) }
        idle(1500)
        shot("04-closer")
        all.performTouchInput { swipe(Offset(width * 0.9f, height * 0.5f), Offset(width * 0.1f, height * 0.5f), 120) }
        idle(1500)
        shot("05-moved")

        press(hasTestTag("note"))
        board().written!!.append("# From my phone\nA note written in the app, see https://open-todo.app")
        idle(300)
        board().written!!.setSelection(18, 24)
        press(named(R.string.bold))
        press(named(R.string.bold))
        board().written!!.setSelection(18, 22)
        press(named(R.string.bold))
        shot("06-writing")
        press(named(R.string.done))
        idle(900)
        shot("07-chosen")
        press(named(R.string.more))
        shot("08-more")
        press(text(R.string.copy))
        press(hasTestTag("delete"))
        press(hasTestTag("add"))
        shot("09-add")
        press(text(R.string.table))
        idle(600)
        shot("10-table")
        press(text(R.string.done))
        press(hasTestTag("wall menu"))
        shot("11-menu")
        press(text(R.string.see_as_a_page))
        idle(1200)
        shot("12-page")
        press(hasTestTag("back"))
        press(hasTestTag("capture"))
        see(hasTestTag("capture text"))
        rule.onNode(hasTestTag("capture text")).performTextInput("Remember the light in this room")
        idle(600)
        shot("13-capture")
        press(hasTestTag("keep"))
        idle(1200)
        press(hasTestTag("search"))
        rule.onNode(hasTestTag("query")).performTextInput("light")
        idle(900)
        shot("14-search")
        press(named(R.string.close))
        press(hasTestTag("account"))
        idle(900)
        shot("15-account")
    }

    /** A column, a pen and its rubber, a picture cut and read up close. */
    @Test fun arranging() {
        val server = System.getenv("WALL_TEST_DEMO")
        assumeNotNull(server)
        begin(server!!)
        press(text(R.string.go_on))
        press(hasTestTag("new wall"))
        rule.onNode(androidx.compose.ui.test.hasSetTextAction()).performTextInput("Trip")
        press(text(R.string.create))
        see(hasTestTag("note"))
        val store = board().desk.store
        val wall = board().desk.wall
        press(hasTestTag("add"))
        press(text(R.string.column))
        rule.onNode(androidx.compose.ui.test.hasSetTextAction()).performTextInput("To do")
        press(text(R.string.save))
        for (words in listOf("**Book** the train", "[ ] tent\n[ ] *dry* towel", "Ask ~~Ugo~~ Ada, https://example.com/boat")) {
            press(hasTestTag("add here"))
            board().written!!.append(words)
            press(named(R.string.done))
        }
        fun cards() = store.cardsOf(wall)
        fun order() = cards().filter { it.type == "note" }.sortedBy { it.y }.map { it.text.take(5) }
        assertEquals(listOf("**Boo", "[ ] t", "Ask ~"), order())
        board().desk.select(emptySet())
        board().fit()
        idle(900)
        shot("40-column")

        // The last one is held, and goes above the others.
        val all = rule.onAllNodes(isRoot())[0]
        fun on(c: app.opentodo.wall.core.Card) = board().let { b -> val d = b.resources.displayMetrics.density; b.cam.screen(c.box.middle).let { Offset((it.x * d).toFloat(), (it.y * d).toFloat()) } }
        val last = on(cards().first { it.text.startsWith("Ask") })
        val first = on(cards().first { it.text.startsWith("**") })
        all.performTouchInput { down(last) }
        idle(500)
        for (i in 1..8) { all.performTouchInput { moveTo(last + Offset(40f, (first.y - last.y - 60) * i / 8)) }; idle(50) }
        idle(400)
        shot("41-held")
        all.performTouchInput { up() }
        idle(600)
        assertEquals(listOf("Ask ~", "**Boo", "[ ] t"), order())
        shot("42-dropped")

        board().desk.select(emptySet())
        press(named(R.string.draw))
        press(named(R.string.blue))
        fun line(y: Float) = all.performTouchInput { swipe(Offset(width * 0.2f, height * y), Offset(width * 0.7f, height * (y + 0.05f)), 200) }
        line(0.2f)
        press(named(R.string.line))
        shot("43-lines")
        press(text(R.string.highlighter))
        line(0.3f)
        idle(500)
        shot("44-pens")
        assertEquals(listOf("blue", "blue marker"), cards().filter { it.type == "ink" }.map { "${it.color} ${it.stroke}".trim() })
        press(named(R.string.eraser))
        all.performTouchInput { swipe(Offset(width * 0.45f, height * 0.18f), Offset(width * 0.45f, height * 0.26f), 200) }
        idle(500)
        assertEquals(listOf("marker"), cards().filter { it.type == "ink" }.map { it.stroke })
        press(named(R.string.done))
        press(named(R.string.more))
        shot("45-more")
        press(text(R.string.lock))
        assertEquals(true, cards().first { it.type == "ink" }.locked)
        press(named(R.string.undo))
        joined()
        press(hasTestTag("wall menu"))
        press(text(R.string.colour_and_symbol))
        press(named(R.string.sign_plane))
        press(named(R.string.teal))
        idle(600)
        shot("55-look")
        assertEquals("plane" to "teal", store.state.walls.getValue(wall).let { it.icon to it.color })
        rule.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsActions.Dismiss))[0].performSemanticsAction(SemanticsActions.Dismiss)
        idle(600)
        beside()
        pictures()
    }

    /** A card waits beside the wall and comes back, and a wall kept as a template begins another. */
    private fun beside() {
        val desk = board().desk
        val store = desk.store
        val wall = desk.wall
        val note = store.cardsOf(wall).first { it.type == "note" && it.text.startsWith("**") }
        desk.select(setOf(note.id))
        press(named(R.string.more))
        shot("56-put-aside")
        press(text(R.string.put_aside))
        shot("57-aside")
        assertEquals(listOf(note.id), store.asideOf(wall).map { it.id })
        press(hasTestTag("wall menu"))
        shot("58-wall-menu")
        press(hasTestTag("unsorted"))
        press(hasTestTag("keep aside"))
        rule.onNode(androidx.compose.ui.test.hasSetTextAction()).performTextInput("# For later")
        press(text(R.string.add))
        idle(600)
        shot("59-unsorted")
        see(hasText("For later"))
        assertEquals(2, store.asideOf(wall).size)
        press(hasText("Book the train", substring = true))
        idle(1500)
        shot("60-back")
        assertEquals(listOf("# For later"), store.asideOf(wall).map { it.text })
        assertEquals(setOf(note.id), desk.chosen.map { it.id }.toSet())
        desk.select(emptySet())
        press(hasTestTag("wall menu"))
        rule.onNode(text(R.string.save_as_a_template)).performScrollTo()
        shot("61-more-of-the-menu")
        press(text(R.string.save_as_a_template))
        shot("61-saved")
        press(hasTestTag("back"))
        see(hasTestTag("new wall"))
        rule.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.ScrollToIndex)).performScrollToNode(text(R.string.your_templates))
        shot("62-templates")
        press(hasTestTag("new wall"))
        rule.onNode(androidx.compose.ui.test.hasSetTextAction()).performTextInput("Summer")
        press(text(R.string.create))
        val begin = hasContentDescription(RuntimeEnvironment.getApplication().getString(R.string.begin_from, "Trip"))
        see(begin)
        shot("63-begin")
        press(begin)
        idle(900)
        shot("64-begun")
        val new = board().desk.wall
        assertEquals("Summer", store.title(new))
        assertEquals(store.cardsOf(wall).size, store.cardsOf(new).size)
    }

    /** Two cards and their line: how it looks, then a copy on another wall, and words from another app. */
    private fun joined() {
        val desk = board().desk
        val store = desk.store
        val wall = desk.wall
        val (a, b) = store.cardsOf(wall).filter { it.type == "note" }.sortedBy { it.y }
        store.edit {
            it.card(a.id, "x" to 420.0, "y" to 20.0)
            it.card(b.id, "x" to 860.0, "y" to 260.0)
        }
        store.connect(a.id, b.id, wall)
        desk.select(emptySet())
        board().fit()
        idle(900)
        desk.select(emptySet(), store.linesOf(wall).single().id)
        idle(600)
        shot("46-line")
        press(named(R.string.colour))
        press(named(R.string.green))
        press(named(R.string.dashed))
        press(named(R.string.one_arrow))
        press(named(R.string.the_other_way))
        idle(500)
        shot("47-dashed")
        store.linesOf(wall).single().let { assertEquals(listOf("green", "dashed", "both", b.id, a.id), listOf(it.color, it.style, it.ends, it.a, it.b)) }
        desk.select(setOf(a.id, b.id))
        press(named(R.string.more))
        press(text(R.string.cut))
        assertEquals(1, store.cardsOf(wall).count { it.type == "note" })
        press(hasTestTag("add"))
        shot("48-paste")
        press(text(R.string.paste))
        idle(700)
        assertEquals(setOf(a.id, b.id), desk.chosen.map { it.id }.toSet())
        // What another app copies later takes the place of the cards.
        copy(RuntimeEnvironment.getApplication(), "From elsewhere")
        desk.select(emptySet())
        press(hasTestTag("add"))
        press(text(R.string.paste))
        idle(900)
        assertEquals("From elsewhere", desk.chosen.single().text)
        desk.select(emptySet())
        idle(600)
        shot("49-pasted")
    }

    /** A picture of the demo: some words under it, a part of it, and up close. In the same demo, as one address gets three. */
    private fun pictures() {
        press(hasTestTag("back"))
        rule.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.ScrollToIndex)).performScrollToNode(hasText("Festival Marea"))
        press(hasText("Festival Marea"))
        idle(6000)
        val desk = board().desk
        val card = desk.store.cardsOf(desk.wall).first { it.type == "image" && it.caption.isEmpty() }
        board().visit(desk.wall, card.id)
        idle(1500)
        press(named(R.string.more))
        press(text(R.string.caption))
        board().written!!.append("The pier, *early*")
        idle(400)
        shot("50-caption")
        press(named(R.string.done))
        idle(600)
        press(named(R.string.more))
        press(text(R.string.crop))
        idle(1500)
        rule.onNode(hasTestTag("crop")).performTouchInput { swipe(center, center, 50) }
        rule.onNode(hasTestTag("crop")).performTouchInput {
            val frame = desk.store.card(card.id)!!.let { c -> val k = minOf((width - 48 * density) / c.w, (height - 48 * density) / c.h); Offset((c.w * k / 2).toFloat(), (c.h * k / 2).toFloat()) }
            swipe(center + frame, center + frame * 0.4f, 300)
        }
        idle(300)
        shot("51-crop")
        press(text(R.string.done))
        idle(900)
        shot("52-cropped")
        assertEquals("The pier, *early*", desk.store.card(card.id)!!.caption)
        check(desk.store.card(card.id)!!.part.w < 0.8) { desk.store.card(card.id)!!.crop }
        press(named(R.string.open))
        idle(2500)
        shot("53-close")
        rule.onNode(hasTestTag("viewer")).performTouchInput { swipe(Offset(width * 0.9f, centerY), Offset(width * 0.1f, centerY), 150) }
        idle(2500)
        shot("54-next")
        press(named(R.string.close))
    }

    /** Another app shares some words; the widgets show a wall. */
    @Test fun shared() {
        val server = System.getenv("WALL_TEST_DEMO")
        assumeNotNull(server)
        begin(server!!)
        press(text(R.string.go_on))
        see(hasText("Festival Marea"), 30)
        idle(6000)
        val app = RuntimeEnvironment.getApplication() as WallApp
        activity!!.moveToState(Lifecycle.State.CREATED)
        val sent = Intent(Intent.ACTION_SEND).setClass(app, ShareActivity::class.java).setType("text/plain")
            .putExtra(Intent.EXTRA_SUBJECT, "The tide tables").putExtra(Intent.EXTRA_TEXT, "https://example.com/tides")
        ActivityScenario.launch<ShareActivity>(sent).use {
            see(hasText("The tide tables"))
            idle(600)
            shot("30-share")
            press(text(R.string.add))
        }
        assertEquals(1, Outbox.waiting(app).first)
        activity!!.moveToState(Lifecycle.State.RESUMED)
        val session = (app.model.phase as AppModel.Phase.Walls).session
        val until = System.nanoTime() + 20_000_000_000
        while (session.store.state.cards.values.none { it.url == "https://example.com/tides" }) {
            check(System.nanoTime() < until) {
                "what was shared never came back: ${Outbox.waiting(app)} ${session.state} ${Secrets(app)[Secrets.KEY]?.length} ${app.model.waiting}"
            }
            idle(100)
        }
        assertEquals(0, Outbox.waiting(app).first)

        val screen = FrameLayout(app).apply { setBackgroundColor(0xff7a8fa6.toInt()) }
        val d = app.resources.displayMetrics.density
        val wall = WallWidget.view(app, 1).apply(app, screen)
        val capture = CaptureWidget.view(app).apply(app, screen)
        screen.addView(wall, FrameLayout.LayoutParams((280 * d).toInt(), (200 * d).toInt()).apply { setMargins((20 * d).toInt(), (20 * d).toInt(), 0, 0) })
        screen.addView(capture, FrameLayout.LayoutParams((280 * d).toInt(), (56 * d).toInt()).apply { setMargins((20 * d).toInt(), (240 * d).toInt(), 0, 0) })
        val (w, h) = (320 * d).toInt() to (320 * d).toInt()
        screen.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
        screen.layout(0, 0, w, h)
        assertEquals("House by the sea", wall.findViewById<TextView>(R.id.name).text.toString())
        shots?.let { folder ->
            val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            screen.draw(android.graphics.Canvas(b))
            File(folder, "31-widgets.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 90, it) }
        }
    }

    @Test fun firstOwner() {
        val server = System.getenv("WALL_TEST_FRESH")
        assumeNotNull(server)
        begin(server!!)
        press(text(R.string.go_on))
        see(hasTestTag("code"))
        rule.onNode(hasTestTag("code")).performTextInput(System.getenv("WALL_TEST_CODE2") ?: "")
        rule.onNode(hasTestTag("name")).performTextInput("Ada")
        rule.onNode(hasTestTag("email")).performTextInput("ada@example.com")
        rule.onNode(hasTestTag("password")).performTextInput("correct horse battery")
        shot("20-first")
        press(text(R.string.create_account))
        press(hasTestTag("new wall"))
        shot("21-new")
        rule.onNode(androidx.compose.ui.test.hasSetTextAction()).performTextInput("Kitchen")
        press(text(R.string.create))
        see(hasTestTag("note"))
        idle(600)
        shot("22-empty")
    }
}
