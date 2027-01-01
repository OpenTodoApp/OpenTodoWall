package app.opentodo.wall

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Paint
import android.graphics.drawable.GradientDrawable
import android.text.Editable
import android.text.InputType
import android.text.Spanned
import android.text.TextPaint
import android.text.TextWatcher
import android.text.style.LineHeightSpan
import android.text.style.MetricAffectingSpan
import android.view.Gravity
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import app.opentodo.wall.core.Card
import app.opentodo.wall.core.Look
import app.opentodo.wall.core.Looks
import app.opentodo.wall.core.Metrics
import app.opentodo.wall.core.Selected
import app.opentodo.wall.core.Style
import app.opentodo.wall.core.Type as Kinds
import app.opentodo.wall.core.hasPicture
import app.opentodo.wall.core.nextLine
import app.opentodo.wall.core.styleOf

/** Where the words of a card are written, in its place on the wall, looking as the card does. */
@SuppressLint("ViewConstructor", "AppCompatCustomView")
class Field(context: Context, private val card: Card, words: String, private val colours: Colours, done: () -> Unit) : EditText(context) {
    var onChange: () -> Unit = {}
    private var scale = 0.0
    private val isBig = card.size == "big"
    private val isCaption = card.hasPicture
    private val size = if (isCaption) "caption" else card.size
    private val look = Looks.of(if (card.type == Kinds.link) Style.heading else Style.text, size)

    /** An Enter that is to be looked at, by where it is. */
    private var enter = -1
    private var busy = false

    /** Enter ends it. */
    private val isOne = card.type == Kinds.task || isCaption

    init {
        setText(words)
        setSelection(text.length)
        background = GradientDrawable().apply { setColor(if (isBig) 0 else if (isCaption) colours.surface else colours.papers[card.color] ?: colours.surface) }
        setTextColor(colours.text)
        includeFontPadding = false
        gravity = Gravity.TOP or Gravity.START
        typeface = Type.face(look.size, look.weight)
        contentDescription = context.getString(R.string.words_of_the_card)
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES or InputType.TYPE_TEXT_FLAG_AUTO_CORRECT or
            (if (isOne) 0 else InputType.TYPE_TEXT_FLAG_MULTI_LINE)
        if (isOne) {
            imeOptions = EditorInfo.IME_ACTION_DONE
            setHorizontallyScrolling(false)
            maxLines = 20
            setOnEditorActionListener { _, _, _ -> done(); true }
        } else {
            imeOptions = EditorInfo.IME_FLAG_NO_EXTRACT_UI or EditorInfo.IME_FLAG_NO_FULLSCREEN
        }
        addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence, at: Int, old: Int, new: Int) {}
            override fun onTextChanged(s: CharSequence, at: Int, old: Int, new: Int) {
                if (!busy && card.type == Kinds.note && new == old + 1 && s[at + new - 1] == '\n') enter = at + new - 1
            }
            override fun afterTextChanged(s: Editable) {
                if (busy) return
                busy = true
                if (enter >= 0) {
                    val (next, to) = nextLine(s.toString().removeRange(enter, enter + 1), enter)
                    if (next != s.toString()) {
                        s.replace(0, s.length, next)
                        setSelection(to)
                    }
                    enter = -1
                }
                restyle()
                busy = false
                onChange()
            }
        })
    }

    /** Writes as large as the wall is seen: `scale` pixels for one of its units. */
    fun sized(scale: Double) {
        if (this.scale == scale) return
        this.scale = scale
        val (x, y) = ((if (isCaption) Metrics.CAPTION_X else Metrics.PAD_X) * scale).toInt() to ((if (isCaption) Metrics.CAPTION_Y else Metrics.PAD_Y) * scale).toInt()
        setPadding(x, y, x, y)
        (background as GradientDrawable).cornerRadius = (10 * scale).toFloat()
        setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, (look.size * scale).toFloat())
        restyle()
    }

    /** Headings large, lists with room, as the card shows them, while the person writes. */
    private fun restyle() {
        val all = text
        for (s in all.getSpans(0, all.length, Written::class.java)) all.removeSpan(s)
        var at = 0
        for (line in all.toString().split('\n')) {
            val style = if (card.type == Kinds.note) styleOf(line).first else if (card.type == Kinds.link) Style.heading else Style.text
            val end = minOf(all.length, at + line.length + 1)
            if (end > at) all.setSpan(Written(Looks.of(style, size), scale, if (style == Style.done) colours.muted else colours.text), at, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            at += line.length + 1
        }
    }

    /** Changes the words and what is selected of them. */
    fun change(how: (Selected) -> Selected) {
        val was = text.toString()
        val a = selectionStart.coerceAtLeast(0)
        val b = selectionEnd.coerceAtLeast(0)
        val now = how(Selected(was, minOf(a, b), maxOf(a, b)))
        // Only what differs, so that the keyboard keeps up.
        val start = was.commonPrefixWith(now.text).length
        val end = was.substring(start).commonSuffixWith(now.text.substring(start)).length
        if (now.text != was) text.replace(start, was.length - end, now.text, start, now.text.length - end)
        setSelection(now.from, now.to)
    }

    private class Written(private val look: Look, private val scale: Double, private val color: Int) : MetricAffectingSpan(), LineHeightSpan {
        override fun updateMeasureState(p: TextPaint) {
            p.typeface = Type.face(look.size, look.weight)
            p.textSize = (look.size * scale).toFloat()
            p.letterSpacing = (look.spacing / look.size).toFloat()
        }
        override fun updateDrawState(p: TextPaint) {
            updateMeasureState(p)
            p.color = color
        }
        override fun chooseHeight(t: CharSequence, start: Int, end: Int, spanstartv: Int, lineHeight: Int, m: Paint.FontMetricsInt) {
            val want = (look.height * scale).toInt()
            val more = want - (m.descent - m.ascent)
            m.descent += more / 2
            m.ascent = m.descent - want
            m.top = m.ascent
            m.bottom = m.descent
        }
    }
}
