/** The words of a card, broken into lines here rather than by the browser: so a card is as tall on every device, its height
 * is known without drawing it, and the page, the canvas and an exported picture show the same lines. */
import { bare, runsOf, type Run } from './inline'

export type Style = 'text' | 'heading' | 'item' | 'todo' | 'done' | 'small'

export interface TextLine {
  text: string
  /** The same words, in parts that look the same. */
  runs: Run[]
  style: Style
  /** The first line of what the person wrote as one, where a bullet or a box goes; `source` is that line's number. */
  first: boolean
  source: number
  /** From the top of the text to the top of this line. */
  y: number
  height: number
}

export interface Look {
  font: string
  size: number
  weight: number
  height: number
  indent: number
  /** Room above, but not at the top. */
  above: number
  spacing: number
}

const FAMILY = "'OpenTodo Inter', ui-sans-serif, system-ui, sans-serif"
const look = (size: number, weight: number, height: number, indent = 0, above = 0, spacing = 0): Look => ({
  font: `${weight} ${size}px ${FAMILY}`,
  size,
  weight,
  height,
  indent,
  above,
  spacing,
})

export const LOOKS: Record<Style, Look> = {
  text: look(15, 400, 22),
  heading: look(19, 650, 25, 0, 6, -0.3),
  item: look(15, 400, 22, 18),
  todo: look(15, 400, 24, 28, 2),
  done: look(15, 400, 24, 28, 2),
  small: look(13, 400, 20, 28),
}
export const BIG: Record<Style, Look> = {
  ...LOOKS,
  text: look(20, 400, 30, 0, 4),
  heading: look(72, 720, 72, 0, 12, -3.4),
}
/** The same look for words in bold. */
const bolds = new Map<Look, Look>()
export function boldOf(l: Look): Look {
  let b = bolds.get(l)
  if (!b) {
    const weight = l.weight < 600 ? 680 : Math.min(900, l.weight + 170)
    bolds.set(l, (b = { ...l, weight, font: l.font.replace(/^\d+/, String(weight)) }))
  }
  return b
}
/** The words under a picture. */
const CAPTION: Record<Style, Look> = { ...LOOKS, text: look(13, 400, 19) }
export const looksOf = (size: string) => (size === 'big' ? BIG : size === 'caption' ? CAPTION : LOOKS)

/** Before a line the app adds to what was written, such as the day of a task. Nobody types it. */
export const SMALL = '\u001f'

export const MARK = /^(# |- |\* |\[ \] |\[x\] )/i

export function styleOf(source: string): [Style, string] {
  if (source.startsWith(SMALL)) return ['small', source.slice(1)]
  const mark = MARK.exec(source)?.[0]
  if (!mark) return ['text', source]
  const rest = source.slice(mark.length)
  if (mark === '# ') return ['heading', rest]
  if (mark === '[ ] ') return ['todo', rest]
  return [mark.startsWith('[') ? 'done' : 'item', rest]
}

export type Measure = (text: string, look: Look) => number

let context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null
const widths = new Map<string, Map<string, number>>()
const measure: Measure = (text, { font, spacing }) => {
  let known = widths.get(font)
  if (!known) widths.set(font, (known = new Map()))
  let w = known.get(text)
  if (w === undefined) {
    context ??= document.createElement('canvas').getContext('2d')!
    context.font = font
    w = context.measureText(text).width
    if (known.size > 20_000) known.clear()
    known.set(text, w)
  }
  return w + spacing * text.length
}

/** Forgets the widths, when the typeface has arrived. */
export function remeasure() {
  widths.clear()
  laid.clear()
}

// Words, spaces, and the scripts that break between any two characters.
const PIECES =
  /\s+|[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]|[^\s\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]+/gu

export function breakLines(text: string, width: number, looks: Record<Style, Look>, by: Measure = measure): TextLine[] {
  const lines: TextLine[] = []
  let y = 0
  text.split('\n').forEach((written, source) => {
    const [style, words] = styleOf(written)
    const look = looks[style]
    const room = Math.max(20, width - look.indent)
    const runs = style === 'small' ? [{ text: words }] : runsOf(words)
    const all = runs.map((r) => r.text).join('')
    /** The runs from one letter to another. */
    const cut = (a: number, b: number) => {
      let at = 0
      return runs.flatMap((r): Run[] => {
        const text = r.text.slice(Math.max(0, a - at), Math.max(0, b - at))
        at += r.text.length
        return text ? [{ ...r, text }] : []
      })
    }
    const wide = (a: number, b: number) =>
      runs.length === 1 && !runs[0]!.bold
        ? by(all.slice(a, b), look)
        : cut(a, b).reduce((sum, r) => sum + by(r.text, r.bold ? boldOf(look) : look), 0)
    let first = true
    // The line so far: its letters, and how wide they are.
    let [from, to, used] = [0, 0, 0]
    if (lines.length) y += look.above
    const end = () => {
      const text = all.slice(from, to).trimEnd()
      lines.push({ text, runs: cut(from, from + text.length), style, first, source, y, height: look.height })
      y += look.height
      first = false
      from = to
      used = 0
    }
    for (const { 0: piece, index } of all.matchAll(PIECES)) {
      let at = index
      const till = at + piece.length
      const blank = piece.trim() === ''
      if (blank && from === to && !first) {
        from = to = till // a line does not start with the space it was broken at
        continue
      }
      let w = wide(at, till)
      if (!blank && used + w > room && to > from) end()
      // A word longer than a line breaks where the line ends.
      while (!blank && w > room) {
        const letters = Array.from(all.slice(at, till))
        let n = 1
        let size = letters[0]!.length
        while (n < letters.length && wide(at, at + size + letters[n]!.length) <= room) size += letters[n++]!.length
        if (n >= letters.length) break
        to = at + size
        end()
        at = to
        w = wide(at, till)
      }
      to = till
      used += w
    }
    if (to > from || first) end()
  })
  return lines
}

const laid = new Map<string, TextLine[]>()
/** The lines of a text in a width, remembered. */
export function linesOf(text: string, width: number, size = ''): TextLine[] {
  const key = `${width}|${size}|${text}`
  let lines = laid.get(key)
  if (!lines) {
    lines = breakLines(text, width, looksOf(size))
    if (laid.size > 5000) laid.clear()
    laid.set(key, lines)
  }
  return lines
}

/** How wide some words are on one line. */
export const widthOf = (text: string, look: Look) => measure(text, look)

export const heightOf = (lines: TextLine[]) => {
  const last = lines.at(-1)
  return last ? last.y + last.height : 0
}

/** The text with the box of one of its lines ticked, or cleared. */
export function toggleLine(text: string, source: number): string {
  return text
    .split('\n')
    .map((l, i) =>
      i !== source ? l : l.startsWith('[ ] ') ? '[x] ' + l.slice(4) : /^\[x\] /i.test(l) ? '[ ] ' + l.slice(4) : l,
    )
    .join('\n')
}

/** The boxes of a note as tasks, and what the note says without them. */
export function tasksIn(text: string): { tasks: { text: string; done: boolean }[]; rest: string } {
  const tasks: { text: string; done: boolean }[] = []
  const rest = text.split('\n').filter((line) => {
    const [style, words] = styleOf(line)
    if (style !== 'todo' && style !== 'done') return true
    if (words.trim()) tasks.push({ text: bare(words.trim()), done: style === 'done' })
    return false
  })
  return { tasks, rest: rest.join('\n').trim() }
}

/** What Enter writes in a list: the next bullet or box, or the end of the list when the line has nothing in it. */
export function nextLine(text: string, at: number): { text: string; at: number } {
  const start = text.lastIndexOf('\n', at - 1) + 1
  const line = text.slice(start, at)
  const mark = MARK.exec(line)?.[0]
  if (!mark || mark === '# ') return { text: text.slice(0, at) + '\n' + text.slice(at), at: at + 1 }
  if (line === mark) return { text: text.slice(0, start) + text.slice(at), at: start }
  const next = mark.startsWith('[') ? '[ ] ' : mark
  return { text: text.slice(0, at) + '\n' + next + text.slice(at), at: at + 1 + next.length }
}
