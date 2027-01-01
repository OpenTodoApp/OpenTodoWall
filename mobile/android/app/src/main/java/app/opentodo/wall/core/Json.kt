package app.opentodo.wall.core

/**
 * JSON, read and written by hand: what a field holds is a String, a Double, a Boolean, null, a List or a Map, and shapes this app
 * does not know are kept whole. It is all a wall with thousands of cards needs, and the platform's own is a stub in unit tests.
 */
object Json {
    class Malformed : Exception()

    fun read(text: String): Any? {
        val r = Reader(text)
        val v = r.value()
        r.blank()
        if (r.i != text.length) throw Malformed()
        return v
    }

    @Suppress("UNCHECKED_CAST")
    fun map(text: String): Map<String, Any?> = read(text) as? Map<String, Any?> ?: throw Malformed()

    private class Reader(val s: String) {
        var i = 0

        fun blank() {
            while (i < s.length && s[i] in " \t\r\n") i++
        }

        private fun next(): Char = if (i < s.length) s[i++] else throw Malformed()

        private fun word(w: String, v: Any?): Any? {
            if (!s.startsWith(w, i)) throw Malformed()
            i += w.length
            return v
        }

        fun value(): Any? {
            blank()
            if (i >= s.length) throw Malformed()
            return when (s[i]) {
                '"' -> string()
                't' -> word("true", true)
                'f' -> word("false", false)
                'n' -> word("null", null)
                '[' -> {
                    i++
                    val all = ArrayList<Any?>()
                    blank()
                    if (i < s.length && s[i] == ']') { i++; return all }
                    while (true) {
                        all.add(value())
                        blank()
                        when (next()) { ',' -> {} ']' -> return all else -> throw Malformed() }
                    }
                    @Suppress("UNREACHABLE_CODE") all
                }
                '{' -> {
                    i++
                    val all = LinkedHashMap<String, Any?>()
                    blank()
                    if (i < s.length && s[i] == '}') { i++; return all }
                    while (true) {
                        blank()
                        if (i >= s.length || s[i] != '"') throw Malformed()
                        val name = string()
                        blank()
                        if (next() != ':') throw Malformed()
                        all[name] = value()
                        blank()
                        when (next()) { ',' -> {} '}' -> return all else -> throw Malformed() }
                    }
                    @Suppress("UNREACHABLE_CODE") all
                }
                else -> {
                    val from = i
                    while (i < s.length && s[i] in "+-.0123456789eE") i++
                    s.substring(from, i).toDoubleOrNull() ?: throw Malformed()
                }
            }
        }

        private fun string(): String {
            i++
            val from = i
            while (i < s.length && s[i] != '"' && s[i] != '\\') i++
            if (i < s.length && s[i] == '"') return s.substring(from, i++)
            val b = StringBuilder(s.substring(from, i))
            while (true) {
                when (val c = next()) {
                    '"' -> return b.toString()
                    '\\' -> when (val e = next()) {
                        'n' -> b.append('\n')
                        't' -> b.append('\t')
                        'r' -> b.append('\r')
                        'b' -> b.append('\b')
                        'f' -> b.append('\u000c')
                        'u' -> {
                            if (i + 4 > s.length) throw Malformed()
                            b.append((s.substring(i, i + 4).toIntOrNull(16) ?: throw Malformed()).toChar())
                            i += 4
                        }
                        else -> b.append(e)
                    }
                    else -> b.append(c)
                }
            }
        }
    }

    fun write(v: Any?): String = StringBuilder().also { put(it, v) }.toString()

    private fun put(b: StringBuilder, v: Any?) {
        when (v) {
            null -> b.append("null")
            is String -> quote(b, v)
            is Boolean -> b.append(v)
            is Long, is Int -> b.append(v)
            is Number -> {
                val d = v.toDouble()
                if (d == Math.rint(d) && Math.abs(d) < 9e15) b.append(d.toLong()) else b.append(d)
            }
            is List<*> -> v.joinTo(b, ",", "[", "]") { write(it) }
            is Map<*, *> -> {
                b.append('{')
                var first = true
                for ((k, x) in v) {
                    if (!first) b.append(',')
                    first = false
                    quote(b, k as String)
                    b.append(':')
                    put(b, x)
                }
                b.append('}')
            }
            else -> throw Malformed()
        }
    }

    private fun quote(b: StringBuilder, s: String) {
        b.append('"')
        for (c in s) when {
            c == '"' || c == '\\' -> b.append('\\').append(c)
            c == '\n' -> b.append("\\n")
            c < ' ' || c == '\u2028' || c == '\u2029' -> b.append("\\u").append(c.code.toString(16).padStart(4, '0'))
            else -> b.append(c)
        }
        b.append('"')
    }
}
