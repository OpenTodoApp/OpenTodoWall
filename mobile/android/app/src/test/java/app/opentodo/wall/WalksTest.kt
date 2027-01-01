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
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.click
import androidx.compose.ui.test.pinch
import androidx.compose.ui.test.swipe
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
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
        board().written!!.append("# From my phone\nA note written in the app")
        idle(300)
        shot("06-writing")
        press(named(R.string.done))
        idle(900)
        shot("07-chosen")
        press(named(R.string.more))
        shot("08-more")
        press(text(R.string.copy_the_words))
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
        assertEquals("Festival Marea", wall.findViewById<TextView>(R.id.name).text.toString())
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
