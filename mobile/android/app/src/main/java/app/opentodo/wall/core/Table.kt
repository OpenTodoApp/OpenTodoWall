package app.opentodo.wall.core

/** A table is text: a row on each line, its cells set apart by tabs, the first row their names (web/src/board/table.ts). */
object TableText {
    const val ROWS = 200
    const val COLUMNS = 30
    const val CELL_X = 12.0
    const val CELL_Y = 8.0
    private val first = Looks.text.copy(weight = 650.0)
    fun look(row: Int): Look = if (row == 0) first else Looks.text

    /** The cells of a card, every row as long as the longest. */
    fun rowsOf(text: String): List<List<String>> = even(text.split('\n').map { it.split('\t') })

    private fun even(rows: List<List<String>>): List<List<String>> {
        val wide = rows.maxOfOrNull { it.size } ?: 0
        return rows.map { it + List(wide - it.size) { "" } }
    }

    /** Rows as a card keeps them, without the rows and columns nobody wrote in. */
    fun textOf(all: List<List<String>>): String {
        val full = all.map { it.map(::squeezed) }.filter { r -> r.any { it.isNotEmpty() } }
        val used = (full.firstOrNull() ?: emptyList()).indices.filter { i -> full.any { it[i].isNotEmpty() } }.take(COLUMNS)
        return full.take(ROWS).joinToString("\n") { r -> used.joinToString("\t") { r[it] } }
    }

    /** `x` is from the left edge of the card. */
    data class Column(val x: Double, val w: Double, val number: Boolean)
    data class Row(val y: Double, val h: Double, val cells: List<List<String>>)
    class Laid(val columns: List<Column>, val rows: List<Row>, val height: Double)

    private val number = Regex("^[-+(]?\\s?[€$£¥]?\\s?[0-9][0-9.,'\\s]*\\s?([€$£¥%]|[A-Z]{3})?\\)?$")
    private val known = Memory<Pair<String, Double>, Laid>(500)

    /** Where every cell and line of a table is, in a width. */
    fun layOut(text: String, width: Double): Laid = known.of(text to width) { made(text, width) }

    private fun made(text: String, width: Double): Laid {
        val rows = rowsOf(text)
        // A column takes the room its words want, and all of them share what there is.
        val wants = rows[0].indices.map { i ->
            2 * CELL_X + rows.withIndex().fold(36.0) { most, (n, r) -> maxOf(most, minOf(280.0, Measure.of(r[i], look(n)))) }
        }
        val all = wants.sum()
        var x = 0.0
        val columns = wants.mapIndexed { i, want ->
            val body = rows.drop(1).map { it[i] }.filter { it.isNotEmpty() }
            Column(x, want * width / all, body.isNotEmpty() && body.all(number::matches)).also { x += it.w }
        }
        var y = 0.0
        val laid = rows.mapIndexed { n, r ->
            val look = look(n)
            val cells = r.mapIndexed { i, s -> breakLines(SMALL + s, columns[i].w - 2 * CELL_X) { look }.map { it.text } }
            Row(y, cells.maxOf { it.size } * look.height + 2 * CELL_Y, cells).also { y += it.h }
        }
        return Laid(columns, laid, y)
    }

    /** The width a table looks best in. */
    fun naturalWidth(text: String): Double {
        val rows = rowsOf(text)
        val wants = rows[0].indices.map { i ->
            rows.withIndex().fold(60.0) { most, (n, r) -> maxOf(most, minOf(280.0, Measure.of(r[i], look(n))) + 2 * CELL_X + 8) }
        }
        return rounded(wants.sum().coerceIn(200.0, 900.0))
    }

    private fun cells(text: String, sign: Char): List<List<String>> {
        val rows = arrayListOf(ArrayList<String>())
        val cell = StringBuilder()
        var quoted = false
        var i = 0
        fun end() {
            rows.last().add(cell.toString().removeSuffix("\r"))
            cell.clear()
        }
        while (i < text.length) {
            val c = text[i]
            if (quoted) {
                if (c != '"') cell.append(c) else if (text.getOrNull(i + 1) == '"') { cell.append(c); i++ } else quoted = false
            } else if (c == '"' && cell.isEmpty()) {
                quoted = true
            } else if (c == sign || c == '\n') {
                end()
                if (c == '\n') rows.add(ArrayList())
            } else {
                cell.append(c)
            }
            i++
        }
        end()
        return rows
    }

    private fun fits(rows: List<List<String>>) = rows.size <= ROWS + 1 && (rows.firstOrNull()?.size ?: 0) <= COLUMNS
    private val rule = Regex("^\\s*\\|?\\s*:?-{2,}:?\\s*(\\|\\s*:?-{2,}:?\\s*)*\\|?\\s*$")
    private val lineBreak = Regex("<br\\s*/?>")

    /** What was pasted as a table: from a spreadsheet, or written in Markdown. */
    fun pasted(text: String): String? {
        val lines = trim(text.replace("\r\n", "\n")).split('\n')
        if (lines.size > 1 && lines.all { '|' in it } && rule.matches(lines[1])) {
            val rows = (listOf(lines[0]) + lines.drop(2)).map { line ->
                trim(line).replace("\\|", "\u0000").removePrefix("|").removeSuffix("|").split('|')
                    .map { it.replace('\u0000', '|').replace(lineBreak, " ") }
            }
            return if (fits(rows)) textOf(even(rows)) else null
        }
        if ('\t' !in text) return null
        val rows = cells(text.trim('\r', '\n'), '\t')
        // Rows of a spreadsheet are all as long. Code and words with a tab here and there are not, or have one thing in a row.
        if (!fits(rows) || rows.any { it.size != rows[0].size } || rows.none { r -> r.count { trim(it).isNotEmpty() } > 1 }) return null
        return textOf(rows)
    }

    fun markdown(text: String): String {
        val all = rowsOf(text)
        fun row(r: List<String>) = r.joinToString(" | ", "| ", " |") { it.replace("|", "\\|") }
        return (listOf(row(all[0]), row(all[0].map { "---" })) + all.drop(1).map(::row)).joinToString("\n")
    }
}

/** As JavaScript rounds: a half goes up, below zero too. */
fun rounded(v: Double): Double = Math.floor(v + 0.5)
