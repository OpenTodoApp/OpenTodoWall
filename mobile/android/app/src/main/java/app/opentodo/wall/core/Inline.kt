package app.opentodo.wall.core

// The marks in the words of a card: **bold**, *italic*, ~~struck~~ and [a name](its address), and the addresses themselves
// (web/src/board/inline.ts).

/** Words that look the same. */
data class Run(val text: String = "", val bold: Boolean = false, val italic: Boolean = false, val strike: Boolean = false, val url: String? = null) {
    val isPlain get() = !bold && !italic && !strike && (url == null || url == text)
}

object Mark {
    const val BOLD = "**"
    const val ITALIC = "*"
    const val STRIKE = "~~"

    /** Longer lines are shown as they are: looking for marks in them would take too long. */
    const val LONGEST = 5000
}

private const val ESCAPED = "\\*_~[]"
private val any = Regex("[*_~\\[\\\\]|https?:")
private fun space(c: Char) = isSpace(c.code)

/** Where the mark opened at `i` ends, or -1. A mark that stands in a word, or before a space, is a letter. */
private fun end(s: String, mark: String, i: Int): Int {
    val n = mark.length
    val from = i + n
    val tight = mark != Mark.BOLD && mark != Mark.STRIKE
    if (from >= s.length || space(s[from]) || (tight && i > 0 && s[i - 1].isLetterOrDigit())) return -1
    var j = s.indexOf(mark, from + 1)
    while (j > 0) {
        if (n == 1 && s.getOrNull(j + 1) == mark[0]) { // two of them are another mark
            j = s.indexOf(mark, j + 2)
            continue
        }
        if (n == 2 && s.getOrNull(j + 2) == mark[0]) j++ // the last two of three
        if (!space(s[j - 1]) && s[j - 1] != '\\' && !(tight && s.getOrNull(j + n)?.isLetterOrDigit() == true)) return j
        j = s.indexOf(mark, j + 1)
    }
    return -1
}

private class Named(val name: String, val url: String, val next: Int)

/** A name and its address, at `i`. */
private fun named(s: String, i: Int): Named? {
    var j = i + 1
    while (j < s.length && s[j] != ']') j += if (s[j] == '\\') 2 else 1
    if (j == i + 1 || s.getOrNull(j) != ']' || s.getOrNull(j + 1) != '(') return null
    val from = j + 2
    val isWeb = s.startsWith("https://", from) || s.startsWith("http://", from)
    if (!isWeb && !s.startsWith("mailto:", from)) return null
    val least = if (isWeb) s.indexOf("//", from) + 2 else from + 7
    var k = least
    while (k < s.length && !space(s[k]) && s[k] != ')') {
        if (s[k] == '(') {
            var close = k + 1
            while (close < s.length && !space(s[close]) && s[close] != '(' && s[close] != ')') close++
            if (!isWeb || s.getOrNull(close) != ')') return null
            k = close
        }
        k++
    }
    return if (k > least && s.getOrNull(k) == ')') Named(s.substring(i + 1, j), s.substring(from, k), k + 1) else null
}

/** The address written at `i`. */
private fun address(s: String, i: Int): String? {
    if (!s.startsWith("https://", i) && !s.startsWith("http://", i)) return null
    val from = s.indexOf("//", i) + 2
    var j = from
    while (j < s.length && !space(s[j]) && s[j] !in "<>\"") j++
    while (j > from && s[j - 1] in ".,;:!?)]'*_~") j--
    return if (j > from) s.substring(i, j) else null
}

/** The words of a line, in runs that look the same. */
fun runsOf(line: String): List<Run> {
    if (line.isEmpty()) return emptyList()
    if (line.length > Mark.LONGEST || !any.containsMatchIn(line)) return listOf(Run(line))
    val runs = ArrayList<Pair<Run, StringBuilder>>()
    fun add(words: String, look: Run) {
        if (runs.isNotEmpty() && runs.last().first == look) runs.last().second.append(words)
        else if (words.isNotEmpty()) runs += look to StringBuilder(words)
    }
    fun read(s: String, look: Run) {
        var i = 0
        while (i < s.length) {
            val c = s[i]
            if (c == '\\' && i + 1 < s.length && s[i + 1] in ESCAPED) {
                add(s.substring(i + 1, i + 2), look)
                i += 2
                continue
            }
            val link = if (c == '[' && look.url == null) named(s, i) else null
            if (link != null) {
                read(link.name, look.copy(url = link.url))
                i = link.next
                continue
            }
            val url = if (c == 'h' && look.url == null && !(i > 0 && s[i - 1].isLetterOrDigit())) address(s, i) else null
            if (url != null) {
                add(url, look.copy(url = url))
                i += url.length
                continue
            }
            val mark = listOf(Mark.BOLD, "__", Mark.STRIKE, Mark.ITALIC, "_").firstOrNull { s.startsWith(it, i) }
            if (mark == null) {
                add(c.toString(), look)
                i++
                continue
            }
            val to = end(s, mark, i)
            if (to > 0) {
                read(s.substring(i + mark.length, to), if (c == '~') look.copy(strike = true) else if (mark.length == 2) look.copy(bold = true) else look.copy(italic = true))
                i = to + mark.length
            } else {
                add(mark, look)
                i += mark.length
            }
        }
    }
    read(line, Run())
    return runs.map { (look, words) -> look.copy(text = words.toString()) }
}

/** The words without their marks. */
fun bare(text: String): String = text.split('\n').joinToString("\n") { l -> runsOf(l).joinToString("") { it.text } }

/** Words of elsewhere, written so that nothing in them is taken for a mark. */
fun literal(text: String): String = text.split('\n').joinToString("\n") { l ->
    val isMarked = runsOf(l).any { !it.isPlain } || l.indices.any { l[it] == '\\' && it + 1 < l.length && l[it + 1] in ESCAPED }
    if (isMarked) l.map { if (it in ESCAPED) "\\$it" else "$it" }.joinToString("") else l
}

// Writing them

private fun isWord(c: Char) = !space(c) && c !in "*_~"

/** Whether a text starts with a mark: one star is not the half of two. */
private fun starts(s: String, m: String): Boolean {
    val stars = s.takeWhile { it == '*' }.length
    return if (m[0] == '*') stars == m.length || stars == 3 else s.startsWith(m)
}
private fun ends(s: String, m: String) = starts(s.takeLast(4).reversed(), m)

/** What a field says, and what of it is selected. */
data class Selected(val text: String, val from: Int, val to: Int) {
    private fun put(a: Int, b: Int, words: String, at: Int, length: Int) = Selected(text.substring(0, a) + words + text.substring(b), at, at + length)

    /** Puts a mark around what is selected, or around the word one is in, or takes it away. */
    fun marked(m: String): Selected {
        val n = m.length
        var from = from
        var to = to
        if (from == to) {
            // At the end of marked words, it ends them.
            if (starts(text.substring(to), m) && from > 0 && isWord(text[from - 1])) return Selected(text, from + n, to + n)
            while (from > 0 && isWord(text[from - 1])) from--
            while (to < text.length && isWord(text[to])) to++
        }
        while (from < to && space(text[from])) from++
        while (to > from && space(text[to - 1])) to--
        val chosen = text.substring(from, to)
        if ('\n' in chosen) {
            val lines = chosen.split('\n').map { l -> (markOf(l) ?: "").let { it to trim(l.substring(it.length)) } }
            val all = lines.all { (_, l) -> l.isEmpty() || (l.startsWith(m) && l.endsWith(m) && l.length > 2 * n) }
            val words = lines.joinToString("\n") { (start, l) -> start + if (l.isEmpty()) "" else if (all) l.substring(n, l.length - n) else m + l + m }
            return put(from, to, words, from, words.length)
        }
        if (ends(text.substring(0, from), m) && starts(text.substring(to), m)) return put(from - n, to + n, chosen, from - n, chosen.length)
        if (chosen.length > 2 * n && starts(chosen, m) && ends(chosen, m)) {
            return put(from, to, chosen.substring(n, chosen.length - n), from, chosen.length - 2 * n)
        }
        val skip = if (from == 0 || text[from - 1] == '\n') markOf(chosen)?.length ?: 0 else 0
        return put(from + skip, to, m + chosen.substring(skip) + m, from + skip + n, chosen.length - skip)
    }

    /** Makes what is selected a link: to an address, or to one that is written next. */
    fun linked(url: String = ""): Selected {
        val chosen = text.substring(from, to)
        val isAddress = url.isEmpty() && isAddress.matches(chosen)
        val words = if (isAddress) "[]($chosen)" else "[$chosen]($url)"
        return put(from, to, words, from + if (isAddress || chosen.isEmpty()) 1 else if (url.isEmpty()) words.length - 1 else words.length, 0)
    }

    /** Gives the lines selected a mark at their start, or takes it away: a headline, a bullet, a box. */
    fun begun(mark: String): Selected {
        val a = text.substring(0, from).lastIndexOf('\n') + 1
        val b = text.indexOf('\n', to).let { if (it < 0) text.length else it }
        val lines = text.substring(a, b).split('\n')
        fun has(l: String) = if (mark == "[ ] ") markOf(l)?.startsWith("[") == true else l.startsWith(mark)
        val off = lines.all(::has)
        val words = lines.joinToString("\n") { l ->
            val was = markOf(l) ?: ""
            (if (off) "" else if (has(l)) was else mark) + l.substring(was.length)
        }
        val more = words.length - (b - a)
        val isOne = lines.size == 1
        val at = maxOf(a, from + if (isOne) more else 0)
        return Selected(text.substring(0, a) + words + text.substring(b), if (isOne) at else a, maxOf(at, to + more))
    }

    private companion object { val isAddress = Regex("https?://\\S+") }
}
