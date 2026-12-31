/** The words of a card, broken into lines here rather than by the browser: so a card is as tall on every device, its height
 * is known without drawing it, and the page, the canvas and an exported picture show the same lines. */
export type Style = 'text' | 'heading' | 'item' | 'todo' | 'done' | 'small'

export interface TextLine {
  text: string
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
export const looksOf = (size: string) => (size === 'big' ? BIG : LOOKS)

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
    let first = true
    let line = ''
    let used = 0
    if (lines.length) y += look.above
    const end = () => {
      lines.push({ text: line.trimEnd(), style, first, source, y, height: look.height })
      y += look.height
      first = false
      line = ''
      used = 0
    }
    for (let piece of words.match(PIECES) ?? []) {
      const blank = piece.trim() === ''
      if (blank && !line && !first) continue // a line does not start with the space it was broken at
      let w = by(piece, look)
      if (!blank && used + w > room && line) end()
      // A word longer than a line breaks where the line ends.
      while (!blank && w > room) {
        const letters = Array.from(piece)
        let n = 1
        while (n < letters.length && by(letters.slice(0, n + 1).join(''), look) <= room) n++
        if (n >= letters.length) break
        line = letters.slice(0, n).join('')
        end()
        piece = letters.slice(n).join('')
        w = by(piece, look)
      }
      line += piece
      used += w
    }
    if (line || first) end()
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
    if (words.trim()) tasks.push({ text: words.trim(), done: style === 'done' })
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
