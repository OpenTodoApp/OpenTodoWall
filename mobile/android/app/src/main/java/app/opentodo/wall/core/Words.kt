package app.opentodo.wall.core

// The words of a card, broken into lines here rather than by the system: so a card is as tall on every device, and its height is
// known without drawing it. The rules are those of web/src/board/text.ts, and mobile/contract/wall.json holds both to them.

enum class Style { text, heading, item, todo, done, small }

/**
 * `first` is the first line of what the person wrote as one, where a bullet or a box goes; `source` is that line's number. `y` is
 * from the top of the text to the top of this line. `runs` are the same words, in parts that look the same.
 */
data class TextLine(val text: String, val runs: List<Run>, val style: Style, val first: Boolean, val source: Int, val y: Double, val height: Double)

/** `above` is room above, but not at the top. */
data class Look(
    val size: Double, val weight: Double, val height: Double, val indent: Double = 0.0, val above: Double = 0.0, val spacing: Double = 0.0,
) {
    /** The same look for words in bold. */
    val bold: Look get() = copy(weight = if (weight < 600) 680.0 else minOf(900.0, weight + 170))
}

object Looks {
    val text = Look(15.0, 400.0, 22.0)
    private val caption = Look(13.0, 400.0, 19.0)
    private val bigText = Look(20.0, 400.0, 30.0, above = 4.0)
    private val heading = Look(19.0, 650.0, 25.0, above = 6.0, spacing = -0.3)
    private val bigHeading = Look(72.0, 720.0, 72.0, above = 12.0, spacing = -3.4)
    private val item = Look(15.0, 400.0, 22.0, indent = 18.0)
    private val todo = Look(15.0, 400.0, 24.0, indent = 28.0, above = 2.0)
    private val small = Look(13.0, 400.0, 20.0, indent = 28.0)

    /** `size` is that of a card, or "caption" for the words under a picture. */
    fun of(style: Style, size: String = ""): Look = when (style) {
        Style.text -> if (size == "big") bigText else if (size == "caption") caption else text
        Style.heading -> if (size == "big") bigHeading else heading
        Style.item -> item
        Style.todo, Style.done -> todo
        Style.small -> small
    }
}

/** How wide some words are, without their spacing. The app sets it once, with its typeface. */
object Measure {
    @Volatile var width: (String, Look) -> Double = { s, l -> s.codePointCount(0, s.length) * l.size * 0.5 }
    private val known = HashMap<Look, HashMap<String, Double>>()

    fun of(s: String, look: Look): Double = synchronized(known) {
        val mine = known.getOrPut(look) { HashMap() }
        if (mine.size > 20_000) mine.clear()
        mine.getOrPut(s) { width(s, look) } + look.spacing * s.length
    }
}

/** Before a line the app adds to what was written, such as the day of a task. Nobody types it. */
const val SMALL = "\u001f"

fun isSpace(c: Int): Boolean = when (c) {
    9, 10, 11, 12, 13, 32, 0xa0, 0x1680, in 0x2000..0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff -> true
    else -> false
}

/** The scripts that break between any two characters. */
private fun isAlone(c: Int): Boolean = when (c) { in 0x3040..0x30ff, in 0x3400..0x9fff, in 0xac00..0xd7af, in 0xff00..0xffef -> true else -> false }

/** Where words, spaces, and single characters of the scripts above end. */
private fun pieces(s: String): List<IntRange> {
    val all = ArrayList<IntRange>()
    var i = 0
    while (i < s.length) {
        val start = i
        val c = s.codePointAt(i)
        val blank = isSpace(c)
        val alone = !blank && isAlone(c)
        i += Character.charCount(c)
        if (!alone) {
            while (i < s.length) {
                val n = s.codePointAt(i)
                if (isSpace(n) != blank || (!blank && isAlone(n))) break
                i += Character.charCount(n)
            }
        }
        all.add(start until i)
    }
    return all
}

fun trimEnd(s: String): String = s.dropLastWhile { isSpace(it.code) }
fun trim(s: String): String = trimEnd(s).dropWhile { isSpace(it.code) }
fun wordsOf(s: String): List<String> = s.split(blank).filter { it.isNotEmpty() }
private val blank = Regex("[\\s\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+")
fun squeezed(s: String): String = trim(s).replace(blank, " ")

private val marks = listOf("# ", "- ", "* ", "[ ] ", "[x] ", "[X] ")

/** The mark a line begins with: "# ", "- ", "* ", "[ ] " or "[x] ". */
fun markOf(line: String): String? = marks.firstOrNull { line.startsWith(it) }

fun styleOf(line: String): Pair<Style, String> {
    if (line.startsWith(SMALL)) return Style.small to line.substring(1)
    val mark = markOf(line) ?: return Style.text to line
    val rest = line.substring(mark.length)
    return when (mark) {
        "# " -> Style.heading to rest
        "[ ] " -> Style.todo to rest
        "- ", "* " -> Style.item to rest
        else -> Style.done to rest
    }
}

fun breakLines(text: String, width: Double, looks: (Style) -> Look): List<TextLine> {
    val lines = ArrayList<TextLine>()
    var y = 0.0
    text.split('\n').forEachIndexed { source, line ->
        val (style, words) = styleOf(line)
        val look = looks(style)
        val room = maxOf(20.0, width - look.indent)
        val runs = if (style == Style.small) listOf(Run(words)) else runsOf(words)
        val all = if (runs.size == 1) runs[0].text else runs.joinToString("") { it.text }
        val isPlain = runs.size == 1 && !runs[0].bold
        /** The runs from one letter to another. */
        fun cut(a: Int, b: Int): List<Run> {
            var at = 0
            return runs.mapNotNull { r ->
                val from = maxOf(0, a - at)
                val to = minOf(r.text.length, b - at)
                at += r.text.length
                if (from < to) r.copy(text = r.text.substring(from, to)) else null
            }
        }
        fun wide(a: Int, b: Int) =
            if (isPlain) Measure.of(all.substring(a, b), look) else cut(a, b).sumOf { Measure.of(it.text, if (it.bold) look.bold else look) }
        var first = true
        // The line so far: its letters, and how wide they are.
        var from = 0
        var to = 0
        var used = 0.0
        if (lines.isNotEmpty()) y += look.above
        fun end() {
            val said = trimEnd(all.substring(from, to))
            lines.add(TextLine(said, cut(from, from + said.length), style, first, source, y, look.height))
            y += look.height
            first = false
            from = to
            used = 0.0
        }
        for (piece in pieces(all)) {
            var at = piece.first
            val till = piece.last + 1
            val blank = isSpace(all.codePointAt(at))
            if (blank && from == to && !first) { // a line does not start with the space it was broken at
                from = till
                to = till
                continue
            }
            var w = wide(at, till)
            if (!blank && used + w > room && to > from) end()
            // A word longer than a line breaks where the line ends.
            while (!blank && w > room) {
                var next = at + Character.charCount(all.codePointAt(at))
                while (next < till) {
                    val more = next + Character.charCount(all.codePointAt(next))
                    if (wide(at, more) > room) break
                    next = more
                }
                if (next >= till) break
                to = next
                end()
                at = to
                w = wide(at, till)
            }
            to = till
            used += w
        }
        if (to > from || first) end()
    }
    return lines
}

/** Answers remembered, for what is asked again each time a wall is drawn. Asked from the screen and from the drawing thread. */
class Memory<K, V>(private val most: Int) {
    private val known = HashMap<K, V>()
    fun of(key: K, make: () -> V): V {
        synchronized(known) { known[key] }?.let { return it }
        val made = make()
        synchronized(known) {
            if (known.size > most) known.clear()
            known[key] = made
        }
        return made
    }
}

private data class Asked(val text: String, val width: Double, val size: String)
private val laid = Memory<Asked, List<TextLine>>(5000)

/** The lines of a text in a width, remembered. */
fun linesOf(text: String, width: Double, size: String = ""): List<TextLine> =
    laid.of(Asked(text, width, size)) { breakLines(text, width) { Looks.of(it, size) } }

fun heightOf(lines: List<TextLine>): Double = lines.lastOrNull()?.let { it.y + it.height } ?: 0.0

/** The text with the box of one of its lines ticked, or cleared. */
fun toggleLine(text: String, source: Int): String = text.split('\n').mapIndexed { i, line ->
    val mark = markOf(line)
    if (i != source || mark == null || !mark.startsWith("[")) line else (if (mark == "[ ] ") "[x] " else "[ ] ") + styleOf(line).second
}.joinToString("\n")

/** The boxes of a note as tasks, and what the note says without them. */
fun tasksIn(text: String): Pair<List<Pair<String, Boolean>>, String> {
    val tasks = ArrayList<Pair<String, Boolean>>()
    val rest = text.split('\n').filter { line ->
        val (style, words) = styleOf(line)
        if (style != Style.todo && style != Style.done) return@filter true
        trim(words).let { if (it.isNotEmpty()) tasks.add(it to (style == Style.done)) }
        false
    }
    return tasks to trim(rest.joinToString("\n"))
}

/** What Enter writes in a list: the next bullet or box, or the end of the list when the line has nothing in it. */
fun nextLine(text: String, at: Int): Pair<String, Int> {
    val from = text.lastIndexOf('\n', at - 1).let { if (at == 0) 0 else it + 1 }
    val line = text.substring(from, at)
    val (before, after) = text.substring(0, at) to text.substring(at)
    val mark = markOf(line)
    if (mark == null || mark == "# ") return "$before\n$after" to at + 1
    if (line == mark) return text.substring(0, from) + after to from
    val next = if (mark.startsWith("[")) "[ ] " else mark
    return "$before\n$next$after" to at + 1 + next.length
}
