import { breakLines, LOOKS, SMALL, widthOf, type Look } from './text'

/** A table is text: a row on each line, its cells set apart by tabs, the first row their names. */
export type Rows = string[][]

export const ROWS = 200
export const COLUMNS = 30
export const CELL = { x: 12, y: 8 }
export const CELL_LOOKS: [names: Look, rest: Look] = [
  { ...LOOKS.text, font: LOOKS.text.font.replace('400', '650'), weight: 650 },
  LOOKS.text,
]

const clean = (cell: string) => cell.replace(/\s+/g, ' ').trim()

/** The cells of a card, every row as long as the longest. */
export function rowsOf(text: string): Rows {
  return even(text.split('\n').map((r) => r.split('\t')))
}

/** Rows as a card keeps them, without the rows and columns nobody wrote in. */
export function textOf(rows: Rows): string {
  const full = rows.map((r) => r.map(clean)).filter((r) => r.some(Boolean))
  const used = (full[0] ?? []).map((_, i) => full.some((r) => r[i]))
  return full
    .slice(0, ROWS)
    .map((r) =>
      r
        .filter((_, i) => used[i])
        .slice(0, COLUMNS)
        .join('\t'),
    )
    .join('\n')
}

export interface Laid {
  /** From the left edge of the card. */
  columns: { x: number; w: number; number: boolean }[]
  rows: { y: number; h: number; cells: string[][] }[]
  height: number
}

const isNumber = (cell: string) => /^[-+(]?\s?[€$£¥]?\s?\d[\d.,'\s]*\s?([€$£¥%]|[A-Z]{3})?\)?$/.test(cell)

const known = new Map<string, Laid>()
export function forgetTables() {
  known.clear()
}

/** Where every cell and line of a table is, in a width. */
export function layOut(text: string, width: number): Laid {
  const key = `${width}|${text}`
  const before = known.get(key)
  if (before) return before
  const rows = rowsOf(text)
  // A column takes the room its words want, and all of them share what there is.
  const wants = rows[0]!.map(
    (_, i) => 2 * CELL.x + Math.max(36, ...rows.map((r, n) => Math.min(280, widthOf(r[i]!, CELL_LOOKS[n ? 1 : 0])))),
  )
  const all = wants.reduce((a, b) => a + b, 0)
  let x = 0
  const columns = wants.map((want, i) => {
    const w = (want * width) / all
    const body = rows.slice(1).flatMap((r) => (r[i] ? [r[i]] : []))
    const column = { x, w, number: body.length > 0 && body.every(isNumber) }
    x += w
    return column
  })
  let y = 0
  const laid = rows.map((r, n) => {
    const look = CELL_LOOKS[n ? 1 : 0]
    const cells = r.map((cell, i) =>
      breakLines(SMALL + cell, columns[i]!.w - 2 * CELL.x, { ...LOOKS, small: { ...look, indent: 0 } }).map(
        (l) => l.text,
      ),
    )
    const h = Math.max(...cells.map((c) => c.length)) * look.height + 2 * CELL.y
    const row = { y, h, cells }
    y += h
    return row
  })
  const made = { columns, rows: laid, height: y }
  if (known.size > 500) known.clear()
  known.set(key, made)
  return made
}

/** The width a table looks best in. */
export function naturalWidth(text: string): number {
  const rows = rowsOf(text)
  const wants = rows[0]!.map((_, i) =>
    Math.max(60, ...rows.map((r, n) => Math.min(280, widthOf(r[i]!, CELL_LOOKS[n ? 1 : 0])) + 2 * CELL.x + 8)),
  )
  return Math.round(
    Math.max(
      200,
      Math.min(
        900,
        wants.reduce((a, b) => a + b, 0),
      ),
    ),
  )
}

/** Cells as programs write them, with quotes around the ones that hold the sign between two. */
export const parsed = (text: string, sign: string): Rows => even(cellsOf(text, sign))

const even = (rows: Rows): Rows => {
  const wide = Math.max(...rows.map((r) => r.length))
  return rows.map((r) => [...r, ...Array<string>(wide - r.length).fill('')])
}

function cellsOf(text: string, sign: string): Rows {
  const rows: Rows = [[]]
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') cell += text[++i]!
      else quoted = false
    } else if (c === '"' && !cell) quoted = true
    else if (c === sign || c === '\n') {
      rows.at(-1)!.push(cell.replace(/\r$/, ''))
      cell = ''
      if (c === '\n') rows.push([])
    } else cell += c
  }
  rows.at(-1)!.push(cell)
  return rows
}

const fits = (rows: Rows) => rows.length <= ROWS + 1 && rows[0]!.length <= COLUMNS

/** A file of values as a table, unless it has more than a wall can show. */
export function tableIn(csv: string): string | null {
  csv = csv.replace(/^\uFEFF/, '').trim()
  const [first = ''] = csv.split('\n')
  const count = (sign: string) => first.split(sign).length
  const sign = ['\t', ';', ','].reduce((a, b) => (count(b) > count(a) ? b : a))
  const rows = parsed(csv, sign)
  return csv && fits(rows) ? textOf(rows) : null
}

const RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/
const across = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.replaceAll('\\|', '|').replace(/<br\s*\/?>/g, ' '))

/** What was pasted as a table: from a spreadsheet, or written in Markdown. */
export function pastedTable(text: string): string | null {
  const lines = text.replaceAll('\r\n', '\n').trim().split('\n')
  if (lines.length > 1 && lines[0]!.includes('|') && RULE.test(lines[1]!) && lines.every((l) => l.includes('|'))) {
    const rows = [lines[0]!, ...lines.slice(2)].map(across)
    return fits(rows) ? textOf(rowsOf(rows.map((r) => r.join('\t')).join('\n'))) : null
  }
  if (!text.includes('\t')) return null
  const rows = cellsOf(text.replace(/^[\r\n]+|[\r\n]+$/g, ''), '\t')
  // Rows of a spreadsheet are all as long. Code and words with a tab here and there are not, or have one thing in a row.
  const table =
    fits(rows) &&
    rows.every((r) => r.length === rows[0]!.length) &&
    rows.some((r) => r.filter((c) => c.trim()).length > 1)
  return table ? textOf(rows) : null
}

/** A page of Markdown in pieces: its tables, and the words between them. */
export function withTables(markdown: string): { words?: string; table?: string }[] {
  const pieces: { words?: string; table?: string }[] = []
  const lines = markdown.split('\n')
  let words: string[] = []
  for (let i = 0; i < lines.length; i++) {
    if (!(lines[i]!.includes('|') && RULE.test(lines[i + 1] ?? '') && lines[i + 1]!.includes('-'))) {
      words.push(lines[i]!)
      continue
    }
    let end = i + 2
    while (lines[end]?.includes('|')) end++
    const table = pastedTable(lines.slice(i, end).join('\n'))
    if (!table) {
      words.push(lines[i]!)
      continue
    }
    pieces.push({ words: words.join('\n') }, { table })
    words = []
    i = end - 1
  }
  return [...pieces, { words: words.join('\n') }].filter((p) => p.table || p.words?.trim())
}

export function asMarkdown(text: string): string {
  const [names, ...rest] = rowsOf(text)
  const row = (r: string[]) => `| ${r.map((c) => c.replaceAll('|', '\\|')).join(' | ')} |`
  return [row(names!), row(names!.map(() => '---')), ...rest.map(row)].join('\n')
}

/** As spreadsheets open it. A cell that would run as a formula there is kept as words. */
export const asCsv = (text: string): string =>
  `\uFEFF${rowsOf(text)
    .map((r) =>
      r
        .map((c) => (/^[=@]|^[+-](?![\d\s.,€$£¥]*$)/.test(c) ? `'${c}` : c))
        .map((c) => (/[",;\n]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c))
        .join(','),
    )
    .join('\r\n')}\r\n`
