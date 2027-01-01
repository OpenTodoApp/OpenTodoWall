package app.opentodo.wall.core

// What two people made of the same words at the same time (web/src/data/merge.ts).

/** For each line of `a`, its place in `b` or -1, in the same order. */
private fun matches(a: List<String>, b: List<String>): IntArray {
    val at = IntArray(a.size) { -1 }
    var from = 0
    while (from < a.size && from < b.size && a[from] == b[from]) { at[from] = from; from++ }
    var end = a.size
    var last = b.size
    while (end > from && last > from && a[end - 1] == b[last - 1]) at[--end] = --last
    val n = end - from
    val m = last - from
    if (n.toLong() * m > 4_000_000) return at // nobody waits for that; the middle counts as written anew
    val long = Array(n + 1) { IntArray(m + 1) }
    for (i in n - 1 downTo 0) for (j in m - 1 downTo 0) {
        long[i][j] = if (a[from + i] == b[from + j]) long[i + 1][j + 1] + 1 else maxOf(long[i + 1][j], long[i][j + 1])
    }
    var i = 0
    var j = 0
    while (i < n && j < m) {
        if (a[from + i] == b[from + j]) at[from + i++] = from + j++ else if (long[i + 1][j] >= long[i][j + 1]) i++ else j++
    }
    return at
}

/** The lines each of them changed. Where both changed the same lines, both are there, so that nothing anybody wrote goes away. */
fun merge(before: String, mine: String, theirs: String): String {
    if (mine == before || mine == theirs) return theirs
    if (theirs == before) return mine
    val o = before.split('\n')
    val a = mine.split('\n')
    val b = theirs.split('\n')
    val inA = matches(o, a)
    val inB = matches(o, b)
    val out = ArrayList<String>()
    var i = 0
    var j = 0
    var k = 0
    while (true) {
        // The next line that nobody touched
        var next = i
        while (next < o.size && (inA[next] < 0 || inB[next] < 0)) next++
        val toA = if (next < o.size) inA[next] else a.size
        val toB = if (next < o.size) inB[next] else b.size
        val was = o.subList(i, next)
        val my = a.subList(j, toA)
        val their = b.subList(k, toB)
        if (my == their || their == was) out += my else if (my == was) out += their else { out += their; out += my.filter { it !in their && it !in was } }
        if (next == o.size) return out.joinToString("\n")
        out += o[next]
        i = next + 1
        j = toA + 1
        k = toB + 1
    }
}
