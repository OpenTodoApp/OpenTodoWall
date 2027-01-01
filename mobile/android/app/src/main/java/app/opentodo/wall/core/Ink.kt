package app.opentodo.wall.core

import kotlin.math.hypot

// What one draws with (web/src/board/ink.ts).

object Ink {
    /** The colours of a pen, "" for that of the words. */
    val colours = listOf("", "red", "orange", "green", "blue", "purple")
    val strokes = listOf("fine", "", "broad", "marker")

    /** What is under a marker can still be read. */
    const val MARKER = 0.4

    fun width(stroke: String) = when (stroke) { "fine" -> 2.0 "broad" -> 9.0 "marker" -> 22.0 else -> 4.0 }
}

/** Leaves out the points that say nothing: a hand gives hundreds, a line needs few. */
fun thinned(points: List<Point>, apart: Double): List<Point> {
    val out = ArrayList(points.take(1))
    for (p in points) if (p.distance(out.last()) >= apart) out += p
    if (points.isNotEmpty() && out.last() != points.last()) out += points.last()
    return out
}

private val drawn = Memory<String, List<Point>>(2000)
private val number = Regex("-?[\\d.]+")

/** Whether a drawing passes near a point of the wall. */
fun Card.passes(p: Point, reach: Double): Boolean {
    val all = drawn.of(path) { number.findAll(path).mapNotNull { it.value.toDoubleOrNull() }.chunked(2).filter { it.size == 2 }.map { Point(it[0], it[1]) }.toList() }
    val sides = size.split(' ').mapNotNull { it.toDoubleOrNull() }.takeIf { it.size == 2 && it[0] > 0 && it[1] > 0 }
    val kx = sides?.let { w / it[0] } ?: 1.0
    val ky = sides?.let { height / it[1] } ?: 1.0
    fun at(i: Int) = all[minOf(i, all.size - 1)].let { Point(x + it.x * kx, y + it.y * ky) }
    val most = reach + Ink.width(stroke) / 2
    return all.indices.any { i ->
        val a = at(i)
        val b = at(i + 1)
        val dx = b.x - a.x
        val dy = b.y - a.y
        val long = dx * dx + dy * dy
        val k = (((p.x - a.x) * dx + (p.y - a.y) * dy) / if (long == 0.0) 1.0 else long).coerceIn(0.0, 1.0)
        hypot(a.x + k * dx - p.x, a.y + k * dy - p.y) <= most
    }
}
