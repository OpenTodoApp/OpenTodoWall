package app.opentodo.wall

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Path
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Choreographer
import android.view.DragEvent
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.accessibility.AccessibilityNodeProvider
import android.view.inputmethod.InputMethodManager
import android.widget.FrameLayout
import app.opentodo.wall.core.Box
import app.opentodo.wall.core.Card
import app.opentodo.wall.core.Curve
import app.opentodo.wall.core.Guide
import app.opentodo.wall.core.Kind
import app.opentodo.wall.core.Lens
import app.opentodo.wall.core.Metrics
import app.opentodo.wall.core.Point
import app.opentodo.wall.core.Style
import app.opentodo.wall.core.Type as Kinds
import app.opentodo.wall.core.bounds
import app.opentodo.wall.core.box
import app.opentodo.wall.core.carried
import app.opentodo.wall.core.connect
import app.opentodo.wall.core.draw
import app.opentodo.wall.core.drop
import app.opentodo.wall.core.lineAt
import app.opentodo.wall.core.linesOf
import app.opentodo.wall.core.move
import app.opentodo.wall.core.place
import app.opentodo.wall.core.resize
import app.opentodo.wall.core.resized
import app.opentodo.wall.core.rounded
import app.opentodo.wall.core.smooth
import app.opentodo.wall.core.snap
import app.opentodo.wall.core.tick
import app.opentodo.wall.core.words
import app.opentodo.wall.core.wordsTop
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.pow
import kotlin.math.sin

/** Where the board looks: a point of the wall is on the screen, in dp, at x + X·z, y + Y·z. */
data class Camera(val x: Double, val y: Double, val z: Double) {
    fun screen(p: Point) = Point(x + p.x * z, y + p.y * z)
    fun screen(b: Box) = Box(x + b.x * z, y + b.y * z, b.w * z, b.h * z)
    fun wall(p: Point) = Point((p.x - x) / z, (p.y - y) / z)

    /** The same view from inside a wall that is shown through a lens, and back. */
    fun into(l: Lens) = Camera(x + z * l.x, y + z * l.y, z * l.m)
    fun out(l: Lens) = Camera(x - z / l.m * l.x, y - z / l.m * l.y, z / l.m)
}

/** Room the controls take, in dp, so that what is shown fits beside them. */
data class Room(val top: Double, val bottom: Double)

/**
 * The wall on the screen: what is seen of it, moving around it, and changing it with the fingers or a pen.
 *
 * The part of the wall that is seen, and some around it, is drawn on another thread into a recording, which the graphics chip then
 * moves and stretches with the fingers, so that no wall is too large to be smooth. What is being moved lies above it. All lengths
 * here are in dp.
 */
@SuppressLint("ViewConstructor")
class BoardView(context: Context, val desk: Desk) : FrameLayout(context) {
    private val store get() = desk.store
    private val density = resources.displayMetrics.density.toDouble()
    private val wide get() = width / density
    private val high get() = height / density
    var cam = Camera(0.0, 0.0, 1.0)
        private set
    var room = Room(100.0, 110.0)
    var keyboard = 0.0
        set(v) { if (field != v) { field = v; placeField() } }
    private var colours = Colours.of(context)
    private val isCalm get() = !ValueAnimator.areAnimatorsEnabled()

    /** A recording of a part of the wall, or of the wall one came from: then it is `k` times as large here, and its zero is at x, y. */
    private class Sheet(val seen: Box, val z: Double, val recording: Recording, val k: Double = 1.0, val x: Double = 0.0, val y: Double = 0.0) {
        fun into(l: Lens) = Sheet(seen, z, recording, k / l.m, (x - l.x) / l.m, (y - l.y) / l.m)
        fun out(l: Lens) = Sheet(seen, z, recording, k * l.m, l.x + x * l.m, l.y + y * l.m)
    }
    private var sheet: Sheet? = null
    private var sight: Sight? = null
    private var sightAt = -1 to ""
    private var painting = false
    private var dirty = true

    /** Goes up when the wall shown is another one: a drawing of the one before comes too late. */
    private var era = 0

    private sealed class Drag {
        object Camera : Drag()
        class Move(val from: Point, val cards: List<Card>, val others: List<Box>) : Drag()
        class Size(val card: Card, val from: Point) : Drag()
        class Wire(val from: Card, var to: Point, var over: Card?) : Drag()
        class Lasso(val from: Point, var box: Box) : Drag()
        class Pen(val points: ArrayList<Point>) : Drag()
    }
    private var drag: Drag? = null

    /** Where cards are shown while they move, instead of where they are. */
    private val shown = HashMap<String, Box>()

    /** The cards that are drawn by themselves, from the bottom to the top, and each one's size when it was. */
    private class Lifted(val card: Card, val box: Box, val recording: Recording)
    private var lifted: List<Lifted> = emptyList()
    private var isUp = false
    private var guides: List<Guide> = emptyList()
    private var target: Card? = null
    private var finger = Point(0.0, 0.0)
    private var snapped = false to false

    private sealed class Motion {
        class Glide(var vx: Double, var vy: Double) : Motion()
        class Flight(val from: app.opentodo.wall.Camera, val to: app.opentodo.wall.Camera, val start: Long, val lasts: Double, val then: () -> Unit) : Motion()
        class Cards(val moves: List<Triple<String, Box, Box>>, val start: Long) : Motion()
    }
    private var motion: Motion? = null
    private var ticking = false
    private var lastFrame = 0L
    private var lastEmptyTap = 0L to Point(0.0, 0.0)

    private var field: Field? = null
    private var fieldCard: Card? = null
    private var leaving: Field? = null
    private var before: Camera? = null

    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val main = Handler(Looper.getMainLooper())

    init {
        desk.board = this
        setWillNotDraw(false)
        isFocusable = true
        isFocusableInTouchMode = true
        // Nothing of the system's is drawn when it is focused.
        defaultFocusHighlightEnabled = false
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
        setOnDragListener { _, e -> dropped(e) }
    }

    /** The wall is no longer on the screen. */
    fun close() {
        finish()
        ticking = false
        if (desk.board === this) desk.board = null
    }

    fun recolour() {
        val now = Colours.of(context)
        if (now === colours) return
        colours = now
        ask()
    }

    private var isFirst = true
    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        if (w == 0 || h == 0) return
        if (isFirst) {
            isFirst = false
            look(fitting(content))
        }
        ask()
    }

    fun feel(f: Feel) {
        performHapticFeedback(when (f) {
            Feel.select -> if (Build.VERSION.SDK_INT >= 27) HapticFeedbackConstants.TEXT_HANDLE_MOVE else HapticFeedbackConstants.CLOCK_TICK
            Feel.tick -> HapticFeedbackConstants.VIRTUAL_KEY
            Feel.lift -> HapticFeedbackConstants.LONG_PRESS
            Feel.done -> if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY
        })
    }

    // What is there

    private val cards get() = store.cardsOf(desk.wall)
    private fun box(c: Card) = shown[c.id] ?: c.box
    private val content get() = bounds(cards.map { it.box })

    private fun sightNow(): Sight {
        val at = store.version to desk.wall
        return sight?.takeIf { sightAt == at } ?: Sight(store, desk.wall).also { sight = it; sightAt = at }
    }

    /** The walls changed, here or elsewhere. */
    fun changed() {
        desk.changed()
        ask()
        spoken.changed()
    }

    fun show(found: Set<String>?) {
        ask()
        val all = cards.filter { found != null && it.id in found && it.type != Kinds.zone }.map { it.box }
        if (all.isNotEmpty()) fly(fitting(bounds(all), most = 1.1))
    }

    // Drawing

    /** The wall is to be recorded again. */
    fun ask() {
        dirty = true
        record()
        invalidate()
    }

    private fun look(to: Camera) {
        cam = to
        placeField()
        // Another part is seen, or words have become large enough to read.
        val s = sheet
        val view = window_
        if (s == null || !s.seen.holds(view) || cam.z / s.z !in 0.66..1.5) dirty = true
        record()
        invalidate()
        seen()
    }

    private fun record() {
        if (!dirty || painting || width == 0) return
        dirty = false
        painting = true
        val view = window_
        val seen = view.grown(maxOf(view.w, view.h) * 0.45)
        val z = cam.z
        val now = sightNow()
        val wall = desk.wall
        val hidden = shown.keys.toMutableSet().apply { fieldCard?.let { add(it.id) } }
        val (found, line, colours, pictures) = Look4(desk.found, desk.line, colours, desk.session.pictures)
        val era = era
        val onChip = isHardwareAccelerated
        val scale = z * density
        fun make() = Recording(seen.w.toInt() + 1, seen.h.toInt() + 1, onChip) { g ->
            g.translate(-seen.x.toFloat(), -seen.y.toFloat())
            paint(g, now, wall, seen, scale, hidden, found, line, colours, pictures)
        }
        fun have(r: Recording) {
            painting = false
            if (era == this.era) {
                sheet = Sheet(seen, z, r)
                // What was lifted is part of the wall again.
                if (shown.isEmpty() && hidden.isEmpty()) lifted = emptyList()
                if (fieldCard?.id !in hidden) leaving?.let { removeView(it); leaving = null }
                invalidate()
            } else {
                dirty = true
            }
            record()
        }
        if (!onChip) return have(make()) // a picture of the screen for the tests
        painter.execute {
            val r = make()
            main.post { have(r) }
        }
    }
    private data class Look4(val found: Set<String>?, val line: String?, val colours: Colours, val pictures: Pictures)

    private fun paint(
        g: Canvas, sight: Sight, wall: String, seen: Box, scale: Double, hidden: Set<String>, found: Set<String>?, line: String?, colours: Colours,
        pictures: Pictures,
    ) {
        val sheet = sight.sheets[wall] ?: return
        val p = Painter(g, scale, colours, pictures, sight)
        fun dimmed(on: Boolean, r: Box, draw: () -> Unit) {
            if (on) return draw()
            val a = r.grown(20.0).rect
            g.saveLayerAlpha(a, 31)
            draw()
            g.restore()
        }
        fun isFound(id: String) = found == null || id in found
        val boxes = HashMap<String, Box>()
        sheet.cards.forEachIndexed { i, c -> boxes[c.id] = sheet.boxes[i] }
        for (c in sheet.cards) {
            val r = boxes.getValue(c.id)
            if (c.type == Kinds.zone && c.id !in hidden && r.meets(seen)) dimmed(isFound(c.id), r) { p.zone(c, r) }
        }
        for (l in sheet.lines) {
            if (l.a in hidden || l.b in hidden) continue
            val (a, b) = (boxes[l.a] ?: continue) to (boxes[l.b] ?: continue)
            val r = bounds(listOf(a, b))
            if (r.meets(seen)) dimmed(isFound(l.a) && isFound(l.b), r) { p.line(l.text, a, b, l.id == line) }
        }
        for (c in sheet.cards) {
            val r = boxes.getValue(c.id)
            if (c.type == Kinds.zone || c.id in hidden || !r.meets(seen)) continue
            dimmed(isFound(c.id), r) {
                p.card(c, r)
                sight.said[c.id]?.let { p.said(it, r) }
            }
        }
    }

    override fun onDraw(g: Canvas) {
        g.drawColor(colours.wall)
        g.save()
        g.scale(density.toFloat(), density.toFloat())
        val z = cam.z
        g.save()
        g.translate(cam.x.toFloat(), cam.y.toFloat())
        g.scale(z.toFloat(), z.toFloat())
        Painter(g, z * density, colours, desk.session.pictures, Sight.none).dots(window_, z)
        sheet?.let { s ->
            g.save()
            g.translate(s.x.toFloat(), s.y.toFloat())
            g.scale(s.k.toFloat(), s.k.toFloat())
            g.translate(s.seen.x.toFloat(), s.seen.y.toFloat())
            if (!s.recording.draw(g)) post(::ask)
            g.restore()
        }
        for (l in lifted) drawLifted(g, l)
        g.restore()
        drawOver(g)
        g.restore()
    }

    private fun drawLifted(g: Canvas, l: Lifted) {
        val r = shown[l.card.id] ?: l.card.box
        g.save()
        g.translate(r.x.toFloat(), r.y.toFloat())
        g.scale((r.w / l.box.w).toFloat(), (r.h / l.box.h).toFloat())
        if (isUp && l.card.type != Kinds.zone && l.card.type != Kinds.ink) {
            // A soft shadow, of a few pale edges.
            for (i in 1..6) {
                val by = i * 2.5f
                fill.color = if (colours.isDark) 0x12000000 else 0x07000000
                g.drawRoundRect(-by, -by + 8, l.box.w.toFloat() + by, l.box.h.toFloat() + by + 8, 10 + by, 10 + by, fill)
            }
        }
        if (target?.type == Kinds.wall) g.saveLayerAlpha(-4f, -4f, l.box.w.toFloat() + 4, l.box.h.toFloat() + 4, 150)
        l.recording.draw(g)
        g.restore()
    }

    /** The lines, frames and handles of what is going on. */
    private fun drawOver(g: Canvas) {
        fun line(color: Int, wide: Double) = stroke.apply { this.color = color; strokeWidth = wide.toFloat() }
        if (shown.isNotEmpty()) {
            val all = cards.associateBy { it.id }
            for (l in store.linesOf(desk.wall)) {
                if (l.a !in shown && l.b !in shown) continue
                val (a, b) = (all[l.a] ?: continue) to (all[l.b] ?: continue)
                g.drawPath(wire(box(a), box(b)), line(colours.muted, 2.2 * cam.z))
            }
        }
        val chosen = desk.chosen
        for (c in chosen) if (c.id != fieldCard?.id) {
            val r = cam.screen(box(c)).grown(2.0)
            val k = minOf((if (c.type == Kinds.zone) 18 else 10) * cam.z + 2, r.w / 2, r.h / 2).toFloat()
            g.drawRoundRect(r.rect, k, k, line(colours.accentText, 2.0))
        }
        handles(chosen)?.let { (c, sizer, wirer) ->
            if (c.isKnown) handle(g, sizer, colours.accentText, colours.surface)
            if (c.type != Kinds.zone) handle(g, wirer, colours.surface, colours.accentText)
        }
        for (d in guides) {
            val a = cam.screen(if (d.upright) Point(d.at, d.from) else Point(d.from, d.at))
            val b = cam.screen(if (d.upright) Point(d.at, d.to) else Point(d.to, d.at))
            g.drawLine(a.x.toFloat(), a.y.toFloat(), b.x.toFloat(), b.y.toFloat(), line(colours.accentText, 1.4))
        }
        target?.let {
            val k = (12 * cam.z).toFloat()
            g.drawRoundRect(cam.screen(it.box).grown(3.0).rect, k, k, line(colours.accentText, 3.0))
        }
        when (val d = drag) {
            is Drag.Wire -> g.drawPath(wire(box(d.from), d.over?.let(::box) ?: Box(d.to.x, d.to.y, 0.0, 0.0)), line(colours.accentText, 3 * cam.z))
            is Drag.Lasso -> {
                val r = cam.screen(d.box).rect
                fill.color = colours.accentText and 0xffffff or (0x1a shl 24)
                g.drawRect(r, fill)
                line(colours.accentText, 1.4).pathEffect = DashPathEffect(floatArrayOf(6f, 5f), 0f)
                g.drawRect(r, stroke)
                stroke.pathEffect = null
            }
            is Drag.Pen -> {
                val path = Path()
                d.points.map(cam::screen).forEachIndexed { i, p -> if (i == 0) path.moveTo(p.x, p.y) else path.lineTo(p.x, p.y) }
                g.drawPath(path, line(colours.text, 4 * cam.z))
            }
            else -> {}
        }
    }

    private fun handle(g: Canvas, p: Point, inside: Int, edge: Int) {
        fill.color = 0x22000000
        g.drawCircle(p.x.toFloat(), p.y.toFloat() + 1, 10f, fill)
        fill.color = inside
        g.drawCircle(p.x.toFloat(), p.y.toFloat(), 8f, fill)
        stroke.color = edge
        stroke.strokeWidth = 2f
        g.drawCircle(p.x.toFloat(), p.y.toFloat(), 8f, stroke)
    }

    /** Where the handles of the one chosen card are: of its size, and of a new line. */
    private fun handles(chosen: List<Card> = desk.chosen): Triple<Card, Point, Point>? {
        val c = chosen.singleOrNull()?.takeIf { field == null && desk.found == null && drag !is Drag.Move } ?: return null
        val r = cam.screen(box(c))
        return Triple(c, Point(r.right, r.bottom), Point(r.right + 14, r.middle.y))
    }

    private fun wire(a: Box, b: Box): Path {
        val c = Curve(a, b)
        val (cs, sn) = cos(c.turn) to sin(c.turn)
        val (from, one, two, to) = listOf(c.from, c.c1, c.c2, c.to).map(cam::screen)
        return Path().apply {
            moveTo(from.x, from.y)
            cubicTo(one.x, one.y, two.x, two.y, to.x, to.y)
            for (s in intArrayOf(1, -1)) {
                moveTo(to.x, to.y)
                cam.screen(Point(c.to.x - cs * 10 + s * sn * 6, c.to.y - sn * 10 - s * cs * 6)).let { lineTo(it.x, it.y) }
            }
        }
    }

    /** Draws the cards that move by themselves, to follow the finger without drawing the wall again. */
    private fun lift(cards: List<Card>, up: Boolean) {
        isUp = up
        val now = sightNow()
        lifted = cards.map { c ->
            val r = box(c)
            Lifted(c, r, Recording(r.w.toInt() + 1, r.h.toInt() + 1, isHardwareAccelerated) { g ->
                Painter(g, cam.z * density, colours, desk.session.pictures, now).card(c, Box(0.0, 0.0, r.w, r.h))
            })
        }
    }

    // The camera

    val centre get() = cam.wall(Point(wide / 2, (room.top + high - room.bottom) / 2))
    private val window_ get() = cam.wall(Point(0.0, 0.0)).let { Box(it.x, it.y, wide / cam.z, high / cam.z) }

    private val tell = Runnable { if (isAttachedToWindow) desk.session.look(desk.wall, window_) }

    /** Another part of the wall is seen: the others are told once it rests. */
    private fun seen() {
        main.removeCallbacks(tell)
        main.postDelayed(tell, 600)
    }

    private fun fitting(r: Box, most: Double = 1.0, side: Double = 24.0): Camera {
        val free = maxOf(60.0, high - room.top - room.bottom)
        val z = minOf((wide - 2 * side) / r.w, free / r.h).coerceIn(LEAST, most)
        return Camera((wide - r.w * z) / 2 - r.x * z, room.top + (free - r.h * z) / 2 - r.y * z, z)
    }

    fun fit() = fly(fitting(content))

    /** Shows a card of this wall or of another. */
    fun visit(wall: String, card: String? = null) {
        finish()
        fun arrive() {
            val c = card?.let(store::card)
            if (c != null && c.wall == desk.wall) {
                fly(fitting(c.box, most = 1.3))
                desk.select(setOf(c.id))
            } else {
                fly(fitting(content))
            }
        }
        if (wall == desk.wall) return arrive()
        // Through its card, when it is on this wall.
        val door = cards.firstOrNull { it.type == Kinds.wall && it.to == wall }
        if (door != null && store.cardsOf(wall).isNotEmpty() && !isCalm) {
            fly(fitting(door.box, most = 9.0, side = 0.0), 0.42) {
                into(door)
                arrive()
            }
        } else {
            go(wall)
            look(fitting(content))
            arrive()
        }
    }

    /** Back to the wall around this one. */
    fun leave(): Boolean {
        val door = store.door(desk.wall)?.takeIf { store.isOpen(it.wall) } ?: return false
        finish()
        val small = if (cards.isEmpty()) null else Lens(door.box, content)
        fly(fitting(content, most = maxOf(cam.z * 0.8, 0.05)), 0.16) {
            if (small != null) out(door, small) else {
                go(door.wall)
                look(fitting(content))
            }
            fly(fitting(content))
        }
        return true
    }

    private fun go(wall: String, kept: Sheet? = null) {
        lifted = emptyList()
        drag = null
        motion = null
        lastEmptyTap = 0L to lastEmptyTap.second
        shown.clear()
        era++
        sheet = kept
        desk.went(wall)
        dirty = true
    }

    private fun into(door: Card) {
        val lens = Lens(door.box, bounds(store.cardsOf(door.to).map { it.box }))
        val to = cam.into(lens)
        go(door.to, sheet?.into(lens))
        look(to)
    }
    private fun out(door: Card, lens: Lens) {
        val to = cam.out(lens)
        go(door.wall, sheet?.out(lens))
        look(to)
    }

    /**
     * Zoomed far enough into a wall's card, one is in that wall; far enough out of a wall, back in the one around it. The drawing does
     * not jump: the card shows the wall itself, smaller.
     */
    private fun through() {
        if (desk.found != null || (drag != null && drag !is Drag.Camera) || field != null) return
        val mid = cam.wall(Point(wide / 2, high / 2))
        cards.firstOrNull { c ->
            c.type == Kinds.wall && c.box.holds(mid) && (c.w * cam.z > wide * 0.96 || c.h * cam.z > high * 0.98) && store.cardsOf(c.to).isNotEmpty()
        }?.let {
            feel(Feel.select)
            return into(it)
        }
        val door = store.door(desk.wall)?.takeIf { store.isOpen(it.wall) && cards.isNotEmpty() } ?: return
        val lens = Lens(door.box, content)
        if (door.w * cam.z / lens.m < wide * 0.6 && door.h * cam.z / lens.m < high * 0.66) {
            feel(Feel.select)
            out(door, lens)
        }
    }

    private fun zoom(p: Point, by: Double) {
        val z = (cam.z * by).coerceIn(LEAST, MOST)
        val k = z / cam.z
        look(Camera(p.x - (p.x - cam.x) * k, p.y - (p.y - cam.y) * k, z))
    }

    /** Moves the window as little as it takes to see some cards. */
    fun reveal(ids: List<String>) {
        val boxes = ids.mapNotNull(store::card).map { it.box }
        if (boxes.isEmpty()) return
        val r = cam.screen(bounds(boxes))
        fun over(from: Double, to: Double, a: Double, b: Double) = if (from < a) a - from else if (to > b) maxOf(b - to, a - from) else 0.0
        val dx = over(r.x, r.right, 20.0, wide - 20)
        val dy = over(r.y, r.bottom, room.top, high - room.bottom)
        if (dx != 0.0 || dy != 0.0) fly(Camera(cam.x + dx, cam.y + dy, cam.z), 0.35)
    }

    fun fly(to: Camera, lasts: Double = 0.5, then: () -> Unit = {}) {
        if (isCalm || !isAttachedToWindow) {
            motion = null
            look(to)
            return then()
        }
        move(Motion.Flight(cam, to, System.nanoTime(), lasts, then))
    }

    /** Shows a change of places as a movement. */
    fun glide(change: () -> Unit) {
        if (isCalm || !isAttachedToWindow) return change()
        val was = cards.associate { it.id to it.box }
        change()
        val seen = window_.grown(200 / cam.z)
        val moves = cards.mapNotNull { c ->
            val from = was[c.id] ?: return@mapNotNull null
            if (from == c.box || !(from.meets(seen) || c.box.meets(seen))) null else c to from
        }
        // More than this take longer to lift than the movement lasts.
        if (moves.isEmpty() || moves.size > 220) return ask()
        lift(moves.map { it.first }, up = false)
        for ((c, from) in moves) shown[c.id] = from
        move(Motion.Cards(moves.map { (c, from) -> Triple(c.id, from, c.box) }, System.nanoTime()))
        ask()
    }

    private fun move(m: Motion?) {
        if (motion is Motion.Cards) settle()
        motion = m
        if (ticking) return
        ticking = true
        lastFrame = System.nanoTime()
        Choreographer.getInstance().postFrameCallback(::step)
    }

    /** Some of the wall stays on the screen: nobody gets lost beside it. */
    private fun inSight(c: Camera): Camera {
        if (cards.isEmpty()) return c
        val r = c.screen(content)
        val edge = minOf(120.0, wide / 2, high / 2)
        return Camera(c.x + 0.0.coerceIn(edge - r.x - r.w, wide - edge - r.x), c.y + 0.0.coerceIn(edge - r.y - r.h, high - edge - r.y), c.z)
    }

    private fun halt() {
        if (motion is Motion.Cards) settle()
        motion = null
    }

    /** What moved is where it is. */
    private fun settle() {
        shown.clear()
        ask()
    }

    private fun step(now: Long) {
        if (!ticking) return
        val dt = ((now - lastFrame) / 1e9).coerceIn(0.0, 0.05)
        lastFrame = now
        when (val m = motion) {
            is Motion.Glide -> {
                val k = exp(-2.0 * dt)
                m.vx *= k
                m.vy *= k
                val to = Camera(cam.x + m.vx * dt, cam.y + m.vy * dt, cam.z)
                val kept = inSight(to)
                if (kept.x != to.x) m.vx = 0.0
                if (kept.y != to.y) m.vy = 0.0
                if (hypot(m.vx, m.vy) < 12) motion = null
                look(kept)
            }
            is Motion.Flight -> {
                val p = ((now - m.start) / 1e9 / m.lasts).coerceIn(0.0, 1.0)
                if (p == 1.0) {
                    motion = null
                    look(m.to)
                    m.then()
                } else {
                    val e = if (p < 0.5) 4 * p * p * p else 1 - (-2 * p + 2).pow(3) / 2
                    val mid = Point(wide / 2, high / 2)
                    val (a, b) = m.from.wall(mid) to m.to.wall(mid)
                    val z = m.from.z * (m.to.z / m.from.z).pow(e)
                    // As the scale goes, so the middle goes: what is flown to stays on its way straight.
                    val k = if (abs(m.to.z / m.from.z - 1) < 0.01) e else (1 / z - 1 / m.from.z) / (1 / m.to.z - 1 / m.from.z)
                    look(Camera(mid.x - (a.x + (b.x - a.x) * k) * z, mid.y - (a.y + (b.y - a.y) * k) * z, z))
                }
            }
            is Motion.Cards -> {
                val p = ((now - m.start) / 1e9 / 0.48).coerceIn(0.0, 1.0)
                val e = 1 - (1 - p).pow(4)
                fun mix(a: Double, b: Double) = a + (b - a) * e
                for ((id, a, b) in m.moves) shown[id] = Box(mix(a.x, b.x), mix(a.y, b.y), mix(a.w, b.w), mix(a.h, b.h))
                if (p == 1.0) {
                    motion = null
                    settle()
                }
                invalidate()
            }
            null -> if (drag == null || drag is Drag.Camera) {
                ticking = false
                return ask() // all rests: what is seen is drawn for this size
            } else {
                edge(dt)
            }
        }
        Choreographer.getInstance().postFrameCallback(::step)
    }

    // Fingers

    private var down = Point(0.0, 0.0)
    private var isWaiting = false
    private var isPressed_ = false
    private var span = 0.0
    private var middle = Point(0.0, 0.0)
    private var speed: VelocityTracker? = null
    private val press = Runnable { pressed() }

    private fun MotionEvent.at(i: Int = 0) = Point(getX(i) / density, getY(i) / density)
    private fun MotionEvent.middle(skip: Int = -1): Point {
        val some = (0 until pointerCount).filter { it != skip }.map { at(it) }
        return Point(some.sumOf { it.x } / some.size, some.sumOf { it.y } / some.size)
    }
    private fun MotionEvent.span(): Double = middle().let { m -> (0 until pointerCount).sumOf { at(it).distance(m) } / pointerCount }

    override fun onInterceptTouchEvent(e: MotionEvent) = false

    @SuppressLint("ClickableViewAccessibility") // the cards are there for a screen reader, each by itself: see Spoken
    override fun onTouchEvent(e: MotionEvent): Boolean {
        val tracker = speed ?: VelocityTracker.obtain().also { speed = it }
        tracker.addMovement(e)
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                parent?.requestDisallowInterceptTouchEvent(true)
                halt()
                down = e.at()
                finger = down
                isWaiting = true
                isPressed_ = false
                // A pen draws, wherever it is put down.
                if (e.getToolType(0) == MotionEvent.TOOL_TYPE_STYLUS && e.buttonState == 0) {
                    finish()
                    isWaiting = false
                    drag = Drag.Pen(arrayListOf(cam.wall(down)))
                } else if (!desk.pen) {
                    postDelayed(press, 300)
                }
            }
            MotionEvent.ACTION_POINTER_DOWN -> {
                removeCallbacks(press)
                isWaiting = false
                if (drag != null && drag !is Drag.Camera) cancel()
                if (field != null) finish()
                drag = Drag.Camera
                span = e.span()
                middle = e.middle()
            }
            MotionEvent.ACTION_MOVE -> moved(e)
            MotionEvent.ACTION_POINTER_UP -> {
                // The others go on from where they are.
                middle = e.middle(skip = e.actionIndex)
                finger = middle
                span = 0.0
                tracker.clear()
            }
            MotionEvent.ACTION_UP -> {
                removeCallbacks(press)
                when {
                    isWaiting && !isPressed_ -> tapped(e.at())
                    drag is Drag.Camera -> {
                        drag = null
                        tracker.computeCurrentVelocity(1000)
                        val (vx, vy) = tracker.xVelocity / density to tracker.yVelocity / density
                        if (hypot(vx, vy) > 80 && !isCalm) move(Motion.Glide(vx, vy)) else ask()
                    }
                    drag != null -> {
                        finger = e.at()
                        if (drag !is Drag.Pen) carry()
                        release()
                    }
                }
                end()
            }
            MotionEvent.ACTION_CANCEL -> {
                removeCallbacks(press)
                cancel()
                end()
            }
        }
        return true
    }
    private fun end() {
        speed?.recycle()
        speed = null
        isWaiting = false
    }

    private fun moved(e: MotionEvent) {
        if (e.pointerCount > 1 && drag is Drag.Camera) {
            val (now, wider) = e.middle() to e.span()
            look(Camera(cam.x + now.x - middle.x, cam.y + now.y - middle.y, cam.z))
            if (span > 12 && wider > 12) zoom(now, wider / span)
            middle = now
            span = wider
            through()
            if (drag == null) drag = Drag.Camera
            return
        }
        val p = e.at()
        if (isWaiting) {
            if (p.distance(down) < 9) return
            isWaiting = false
            removeCallbacks(press)
            if (drag == null) {
                if (field != null) finish()
                drag = begin(down)
                if (drag !is Drag.Camera) move(null)
            }
            finger = if (drag is Drag.Camera) p else finger
        }
        when (val d = drag) {
            is Drag.Camera -> {
                look(inSight(Camera(cam.x + p.x - finger.x, cam.y + p.y - finger.y, cam.z)))
                finger = p
            }
            is Drag.Pen -> {
                for (i in 0 until e.historySize) pen(d, Point(e.getHistoricalX(i) / density, e.getHistoricalY(i) / density))
                pen(d, p)
                invalidate()
            }
            null -> {}
            else -> {
                finger = p
                carry()
            }
        }
    }

    private fun pen(d: Drag.Pen, p: Point) = cam.wall(p).let { if (d.points.last().distance(it) > 1 / cam.z) d.points.add(it) }

    override fun onGenericMotionEvent(e: MotionEvent): Boolean {
        if (e.action != MotionEvent.ACTION_SCROLL) return super.onGenericMotionEvent(e)
        halt()
        val (x, y) = e.getAxisValue(MotionEvent.AXIS_HSCROLL).toDouble() to e.getAxisValue(MotionEvent.AXIS_VSCROLL).toDouble()
        if (e.metaState and android.view.KeyEvent.META_CTRL_ON != 0) {
            zoom(e.at(), 1.2.pow(y))
            through()
        } else {
            look(Camera(cam.x - x * 60, cam.y + y * 60, cam.z))
        }
        return true
    }

    /** The card under a point. A zone is taken by its title, or anywhere once it is chosen. */
    private fun cardAt(p: Point): Card? = cards.lastOrNull { c ->
        val r = box(c)
        r.holds(p) && (c.type != Kinds.zone || p.y < r.y + Metrics.ZONE_TITLE || c.id in desk.selected)
    }

    private fun tapped(p: Point) {
        val w = cam.wall(p)
        if (field != null) return finish()
        if (desk.pen) return
        val c = cardAt(w)
        if (c == null) {
            val now = System.currentTimeMillis()
            if (now - lastEmptyTap.first < 400 && p.distance(lastEmptyTap.second) < 24) {
                lastEmptyTap = 0L to p
                return desk.write(Desk.New.note, w)
            }
            lastEmptyTap = now to p
            val all = cards.associate { it.id to it.box }
            val l = lineAt(store.linesOf(desk.wall), all::get, w, 18 / cam.z)
            if (l != null) feel(Feel.select)
            desk.select(emptySet(), l?.id)
            return ask()
        }
        tickAt(c, w)?.let {
            store.tick(c, it)
            return feel(Feel.tick)
        }
        if (desk.selected == setOf(c.id)) return desk.enter(c)
        feel(Feel.select)
        desk.select(setOf(c.id))
    }

    /** The line of the box under a point, in a note or a task. */
    private fun tickAt(c: Card, p: Point): Int? {
        if ((c.type != Kinds.note && c.type != Kinds.task) || cam.z <= 0.4) return null
        val r = box(c)
        val reach = maxOf(14.0, 20 / cam.z)
        return linesOf(c.words(Day::short), c.w - 2 * Metrics.PAD_X, c.size).firstOrNull { l ->
            l.first && (l.style == Style.todo || l.style == Style.done) &&
                abs(p.y - (r.y + c.wordsTop + l.y + l.height / 2)) < maxOf(12.0, minOf(reach, 15.0)) && p.x < r.x + Metrics.PAD_X + 9 + reach
        }?.source
    }

    private fun begin(p: Point): Drag {
        val w = cam.wall(p)
        if (desk.pen) return Drag.Pen(arrayListOf(w))
        handles()?.let { (c, sizer, wirer) ->
            if (c.isKnown && sizer.distance(p) < 24) return Drag.Size(c, w)
            if (c.type != Kinds.zone && wirer.distance(p) < 24) return Drag.Wire(c, w, null)
        }
        // A finger moves the wall, and the cards it has chosen.
        return if (cardAt(w)?.id in desk.selected) take(w) else Drag.Camera
    }

    private fun take(w: Point): Drag {
        val mine = store.carried(desk.chosen, desk.wall).filter { it.isKnown }
        val ids = mine.map { it.id }.toSet()
        val seen = window_
        for (c in mine) shown[c.id] = c.box
        lift(mine, up = true)
        ask()
        return Drag.Move(w, mine, cards.filter { it.id !in ids }.map { it.box }.filter { it.meets(seen) })
    }

    private fun pressed() {
        if (!isWaiting) return
        isPressed_ = true
        val w = cam.wall(down)
        if (field != null) finish()
        feel(Feel.lift)
        val c = cardAt(w)
        if (c != null) {
            if (c.id !in desk.selected) desk.select(setOf(c.id))
            drag = take(w)
        } else {
            desk.select(emptySet())
            drag = Drag.Lasso(w, Box(w.x, w.y, 0.0, 0.0))
        }
        move(null)
        invalidate()
    }

    /** Near the edge of the screen, what is carried takes the wall along. */
    private fun edge(dt: Double) {
        if (drag !is Drag.Move && drag !is Drag.Wire && drag !is Drag.Lasso) return
        fun push(v: Double, from: Double, to: Double) = if (v < from) minOf(1.0, (from - v) / 40) else if (v > to) -minOf(1.0, (v - to) / 40) else 0.0
        val dx = push(finger.x, 36.0, wide - 36)
        val dy = push(finger.y, room.top - 30, high - room.bottom + 50)
        if (dx == 0.0 && dy == 0.0) return
        look(Camera(cam.x + dx * 620 * dt, cam.y + dy * 620 * dt, cam.z))
        carry()
    }

    private fun carry() {
        val w = cam.wall(finger)
        when (val d = drag) {
            is Drag.Move -> hold(d, w.x - d.from.x, w.y - d.from.y, w)
            is Drag.Size -> {
                val r = resized(d.card, w.x - d.from.x, w.y - d.from.y)
                val isNew = d.card.id !in shown
                shown[d.card.id] = r
                lift(listOf(d.card.copy(w = maxOf(1.0, rounded(r.w)), h = if (d.card.h == 0.0) 0.0 else r.h)), up = false)
                if (isNew) ask()
            }
            is Drag.Wire -> {
                val over = cardAt(w)?.takeIf { it.id != d.from.id && it.type != Kinds.zone }
                if (over != null && over.id != target?.id) feel(Feel.select)
                target = over
                d.to = w
                d.over = over
            }
            is Drag.Lasso -> {
                d.box = Box(minOf(d.from.x, w.x), minOf(d.from.y, w.y), abs(d.from.x - w.x), abs(d.from.y - w.y))
                val now = cards.filter { if (it.type == Kinds.zone) d.box.holds(it.box) else d.box.meets(it.box) }.map { it.id }.toSet()
                if (now != desk.selected) {
                    feel(Feel.select)
                    desk.select(now)
                }
            }
            else -> {}
        }
        invalidate()
    }

    private fun hold(d: Drag.Move, x: Double, y: Double, w: Point) {
        val ids = d.cards.map { it.id }.toSet()
        // Over the card of a wall, they go into it.
        val door = cards.lastOrNull { it.type == Kinds.wall && it.id !in ids && it.box.holds(w) }
        if (door?.id != target?.id) {
            if (door != null) feel(Feel.lift)
            target = door
        }
        var (dx, dy) = x to y
        guides = emptyList()
        if (door == null && cam.z > 0.2) {
            val s = snap(bounds(d.cards.map { it.box }).moved(x, y), d.others, 7 / cam.z)
            dx += s.dx
            dy += s.dy
            guides = s.guides
            val now = s.guides.any { it.upright } to s.guides.any { !it.upright }
            if ((now.first && !snapped.first) || (now.second && !snapped.second)) feel(Feel.select)
            snapped = now
        }
        for (c in d.cards) shown[c.id] = c.box.moved(dx, dy)
    }

    private fun clean() {
        drag = null
        target = null
        guides = emptyList()
        isUp = false
        snapped = false to false
    }

    private fun cancel() {
        clean()
        shown.clear()
        lifted = emptyList()
        ask()
    }

    private fun release() {
        val was = drag
        val moved = HashMap(shown)
        val door = target
        clean()
        when (was) {
            is Drag.Move -> if (door != null) {
                store.move(was.cards, desk.wall, door.to)
                desk.select(emptySet())
                lifted = emptyList()
                feel(Feel.done)
            } else if (was.cards.any { moved[it.id] != it.box }) {
                store.drop(moved, desk.wall)
            }
            is Drag.Size -> moved[was.card.id]?.let { if (it != was.card.box) store.resize(was.card, it) }
            is Drag.Wire -> {
                val over = was.over
                if (over != null) {
                    store.connect(was.from.id, over.id, desk.wall)
                    feel(Feel.done)
                } else if (!was.from.box.grown(40.0).holds(was.to)) {
                    // Let go over the wall, a new note is at the end of the line.
                    val id = store.place(listOf(mapOf("type" to Kinds.note)), desk.wall, Point(was.to.x + 130, was.to.y), exactly = true).first()
                    store.edit(join = true) { it.add(Kind.line, mapOf("wall" to desk.wall, "a" to was.from.id, "b" to id, "gone" to false)) }
                    shown.clear()
                    return desk.begin(id, fresh = true)
                }
            }
            is Drag.Pen -> store.draw(was.points, desk.wall)
            else -> {}
        }
        shown.clear()
        ask()
    }

    // Writing

    fun write(id: String) {
        val c = store.card(id) ?: return
        closeField()
        halt()
        val f = Field(context, c, colours) { finish() }
        field = f
        fieldCard = c
        addView(f, LayoutParams(1, WRAP_CONTENT))
        // Close enough to read what one writes, above the keyboard.
        before = if (cam.z < 0.6) cam else null
        val z = if (c.size == "big") ((wide - 40) / c.w).coerceIn(0.3, 1.0) else cam.z.coerceIn(1.0, maxOf(1.0, minOf(1.25, (wide - 24) / c.w)))
        placeField()
        fly(Camera(maxOf(12.0, (wide - c.w * z) / 2) - c.x * z, room.top + 12 - c.y * z, z), 0.3)
        f.onChange = ::placeField
        f.requestFocus()
        f.post { f.context.getSystemService(InputMethodManager::class.java).showSoftInput(f, 0) }
        ask()
    }

    private fun placeField() {
        val f = field ?: return
        val c = fieldCard ?: return
        val r = cam.screen(c.box)
        f.sized(cam.z * density)
        f.translationX = (r.x * density).toFloat()
        f.translationY = (r.y * density).toFloat()
        // Longer than what is free above the keyboard, it scrolls.
        val most = (maxOf(120.0, high - keyboard - r.y - 12) * density).toInt()
        if (f.maxHeight != most) f.maxHeight = most
        val w = (r.w * density).toInt()
        if (f.layoutParams.width != w) f.layoutParams = f.layoutParams.apply { width = w }
    }

    val written: Field? get() = this.field

    /** Keeps what was written. */
    fun finish() {
        val text = field?.text?.toString() ?: return
        closeField()
        desk.wrote(text)
        before?.let { fly(it, 0.3) }
        before = null
        ask()
    }

    private fun closeField() {
        val f = field ?: return
        field = null
        fieldCard = null
        context.getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(windowToken, 0)
        // It stays until the wall is drawn with the card.
        leaving?.let(::removeView)
        leaving = f
        f.isEnabled = false
        requestFocus()
    }

    // Dropped from another app

    private fun dropped(e: DragEvent): Boolean {
        if (e.action == DragEvent.ACTION_DRAG_STARTED) return e.localState == null
        if (e.action != DragEvent.ACTION_DROP) return true
        val at = cam.wall(Point(e.x / density, e.y / density))
        val allowed = activity(context)?.requestDragAndDropPermissions(e)
        val clip = e.clipData
        desk.session.launch {
            val pieces = Incoming.of(context, clip)
            allowed?.release()
            desk.put(desk.session.cards(pieces), at)
        }
        return true
    }

    // Read aloud

    private val spoken = Spoken(this)
    override fun getAccessibilityNodeProvider(): AccessibilityNodeProvider = spoken
    override fun dispatchHoverEvent(e: MotionEvent) = spoken.hover(e, e.at()) || super.dispatchHoverEvent(e)

    /** The cards on the screen, in the order a wall is read, and where they are in pixels. */
    fun toSpeak(): List<Pair<Card, Box>> {
        val seen = window_
        return app.opentodo.wall.core.partsOf(cards).flatMap { p -> listOfNotNull(p.zone) + p.blocks.flatten() }.filter { it.box.meets(seen) }
            .map { c -> c to cam.screen(c.box).let { Box(it.x * density, it.y * density, it.w * density, it.h * density) } }
    }
    fun press(c: Card) = if (desk.selected == setOf(c.id)) desk.enter(c) else desk.select(setOf(c.id))
    fun spokenAt(p: Point) = cardAt(cam.wall(p))

    private companion object {
        const val LEAST = 0.03
        const val MOST = 6.0
        val painter = Executors.newSingleThreadExecutor { Thread(it, "board").apply { priority = Thread.NORM_PRIORITY + 1 } }
    }
}
