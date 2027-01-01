/** The marks in the words of a card: **bold**, *italic*, ~~struck~~ and [a name](its address). They are written as
 * they are kept, so an app that knows none shows the words all the same. */
export interface Run {
  text: string
  bold?: boolean
  italic?: boolean
  strike?: boolean
  url?: string
}
type Style = Omit<Run, 'text'>

export const BOLD = '**'
export const ITALIC = '*'
export const STRIKE = '~~'
const MARKS: [string, Style][] = [
  [BOLD, { bold: true }],
  ['__', { bold: true }],
  [STRIKE, { strike: true }],
  [ITALIC, { italic: true }],
  ['_', { italic: true }],
]
const LINK = /\[((?:\\.|[^\]\\])+)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+|mailto:[^\s()]+)\)/y
const ADDRESS = /https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]'*_~]/y
const LETTER = /[\p{L}\p{N}]/u
const ANY = /[*_~[\\]|https?:/
/** Longer lines are shown as they are: looking for marks in them would take too long. */
const LONGEST = 5000

/** Where the mark opened at `i` ends, or -1. A mark that stands in a word, or before a space, is a letter. */
function end(s: string, mark: string, i: number): number {
  const from = i + mark.length
  const tight = mark !== BOLD && mark !== STRIKE
  if (from >= s.length || /\s/.test(s[from]!) || (tight && i > 0 && LETTER.test(s[i - 1]!))) return -1
  for (let j = s.indexOf(mark, from + 1); j > 0; j = s.indexOf(mark, j + 1)) {
    if (mark.length === 1 && s[j + 1] === mark) {
      j++ // two of them are another mark
      continue
    }
    if (mark.length === 2 && s[j + 2] === mark[0]) j++ // the last two of three
    if (/[\s\\]/.test(s[j - 1]!) || (tight && LETTER.test(s[j + mark.length] ?? ''))) continue
    return j
  }
  return -1
}

/** The words of a line, in runs that look the same. */
export function runsOf(line: string): Run[] {
  if (line.length > LONGEST || !ANY.test(line)) return line ? [{ text: line }] : []
  const runs: Run[] = []
  const add = (text: string, style: Style) => {
    const last = runs.at(-1)
    const like = last && (['bold', 'italic', 'strike', 'url'] as const).every((k) => last[k] === style[k])
    if (like) last.text += text
    else if (text) runs.push({ ...style, text })
  }
  const read = (s: string, style: Style) => {
    for (let i = 0; i < s.length;) {
      const match = (what: RegExp) => ((what.lastIndex = i), what.exec(s))
      if (s[i] === '\\' && /[\\*_~[\]]/.test(s[i + 1] ?? '')) {
        add(s[i + 1]!, style)
        i += 2
        continue
      }
      const named = s[i] === '[' && !style.url && match(LINK)
      if (named) {
        read(named[1]!, { ...style, url: named[2]! })
        i += named[0].length
        continue
      }
      const address = s[i] === 'h' && !style.url && !LETTER.test(s[i - 1] ?? '') && match(ADDRESS)
      if (address) {
        add(address[0], { ...style, url: address[0] })
        i += address[0].length
        continue
      }
      const mark = MARKS.find(([m]) => s.startsWith(m, i))
      if (!mark) {
        add(s[i++]!, style)
        continue
      }
      const [m, looks] = mark
      const to = end(s, m, i)
      if (to > 0) read(s.slice(i + m.length, to), { ...style, ...looks })
      else add(m, style)
      i = to > 0 ? to + m.length : i + m.length
    }
  }
  read(line, {})
  return runs
}

/** The words without their marks. */
export const bare = (text: string) =>
  text
    .split('\n')
    .map((l) =>
      runsOf(l)
        .map((r) => r.text)
        .join(''),
    )
    .join('\n')

/** Words of elsewhere, written so that nothing in them is taken for a mark. */
export const literal = (text: string) =>
  text
    .split('\n')
    .map((l) =>
      runsOf(l).some((r) => r.bold || r.italic || r.strike || (r.url && r.url !== r.text)) || /\\[\\*_~[\]]/.test(l)
        ? l.replace(/[\\*_~[\]]/g, '\\$&')
        : l,
    )
    .join('\n')

/** Words of elsewhere with how they looked there, line by line, the spaces at their ends outside the marks. */
export function marked(text: string, { bold, italic, strike, url }: Style): string {
  return text
    .split('\n')
    .map((line) => {
      const [, before = '', words = '', after = ''] = /^(\s*)(.*?)(\s*)$/.exec(line) ?? []
      if (!words) return line
      const link = url && /^(https?:|mailto:)/.test(url) && url !== words
      let said = url === words ? words : literal(words)
      if (link)
        said = `[${said.replace(/(?<!\\)[[\]]/g, '\\$&')}](${url.replace(/[()\s]/g, (c) => (c === '(' ? '%28' : c === ')' ? '%29' : '%20'))})`
      if (strike) said = STRIKE + said + STRIKE
      if (italic) said = ITALIC + said + ITALIC
      if (bold) said = BOLD + said + BOLD
      return before + said + after
    })
    .join('\n')
}

export interface Selected {
  text: string
  from: number
  to: number
}

const LIST = /^(# |- |\* |\[ \] |\[x\] )/i

/** Whether a text starts with a mark: one star is not the half of two. */
const starts = (s: string, m: string) => {
  const stars = /^\*+/.exec(s)?.[0].length ?? 0
  return m[0] === '*' ? stars === m.length || stars === 3 : s.startsWith(m)
}
const ends = (s: string, m: string) => starts([...s.slice(-3)].reverse().join(''), m)

/** Puts a mark around what is selected, or around the word one is in, or takes it away. */
export function mark({ text, from, to }: Selected, m: string): Selected {
  if (from === to) {
    // At the end of marked words, it ends them.
    if (starts(text.slice(to), m) && /[^\s*_~]/.test(text[from - 1] ?? ''))
      return { text, from: from + m.length, to: from + m.length }
    while (from > 0 && /[^\s*_~]/.test(text[from - 1]!)) from--
    while (to < text.length && /[^\s*_~]/.test(text[to]!)) to++
  }
  while (from < to && /\s/.test(text[from]!)) from++
  while (to > from && /\s/.test(text[to - 1]!)) to--
  const n = m.length
  const put = (a: number, b: number, words: string, at: number, length: number): Selected => ({
    text: text.slice(0, a) + words + text.slice(b),
    from: at,
    to: at + length,
  })
  const chosen = text.slice(from, to)
  if (chosen.includes('\n')) {
    const lines = chosen.split('\n').map((l) => {
      const start = LIST.exec(l)?.[0] ?? ''
      return [start, l.slice(start.length).trim()] as const
    })
    const all = lines.every(([, l]) => !l || (l.startsWith(m) && l.endsWith(m) && l.length > 2 * n))
    const words = lines.map(([s, l]) => s + (!l ? '' : all ? l.slice(n, -n) : m + l + m)).join('\n')
    return put(from, to, words, from, words.length)
  }
  if (ends(text.slice(0, from), m) && starts(text.slice(to), m))
    return put(from - n, to + n, chosen, from - n, chosen.length)
  if (chosen.length > 2 * n && starts(chosen, m) && ends(chosen, m))
    return put(from, to, chosen.slice(n, -n), from, chosen.length - 2 * n)
  const skip = !from || text[from - 1] === '\n' ? (LIST.exec(chosen)?.[0].length ?? 0) : 0
  return put(from + skip, to, m + chosen.slice(skip) + m, from + skip + n, chosen.length - skip)
}

/** Makes what is selected a link: to an address, or to one that is written next. */
export function link({ text, from, to }: Selected, url = ''): Selected {
  const chosen = text.slice(from, to)
  const isAddress = /^https?:\/\/\S+$/.test(chosen)
  const said = isAddress && !url ? `[](${chosen})` : `[${chosen}](${url})`
  const at = from + (isAddress && !url ? 1 : chosen && !url ? said.length - 1 : chosen ? said.length : 1)
  return { text: text.slice(0, from) + said + text.slice(to), from: at, to: at }
}

/** Gives the lines selected a mark at their start, or takes it away: a headline, a bullet, a box. */
export function begin({ text, from, to }: Selected, as: string): Selected {
  const a = text.lastIndexOf('\n', from - 1) + 1
  const z = text.indexOf('\n', to)
  const b = z < 0 ? text.length : z
  const lines = text.slice(a, b).split('\n')
  const has = (l: string) => (as === '[ ] ' ? /^\[[ x]\] /i.test(l) : l.startsWith(as))
  const off = lines.every(has)
  const words = lines.map((l) => (off ? '' : has(l) ? l.slice(0, as.length) : as) + l.replace(LIST, '')).join('\n')
  const more = words.length - (b - a)
  const one = lines.length === 1
  const at = Math.max(a, from + (one ? more : 0))
  return { text: text.slice(0, a) + words + text.slice(b), from: one ? at : a, to: Math.max(at, to + more) }
}

const HEADS = /^H[1-6]$/
const BLOCKS = /^(P|DIV|LI|UL|OL|BLOCKQUOTE|SECTION|ARTICLE|PRE|TR|H[1-6])$/

/** What was copied from a page, as the words of a note; nothing when it says no more than its text. */
export function fromHTML(html: string): string | null {
  if (!html || html.length > 500_000) return null
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  if (body.querySelector('table')) return null
  let said = ''
  const line = (start = '') => {
    if (said && !said.endsWith('\n')) said += '\n'
    said += start
  }
  const walk = (node: Node, style: Style) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const words = (node.textContent ?? '').replace(/\s+/g, ' ')
      if (words.trim()) said += marked(/(^|\s)$/.test(said) ? words.trimStart() : words, style)
      else if (said && !/\s$/.test(said)) said += ' '
      return
    }
    if (!(node instanceof HTMLElement) || /^(STYLE|SCRIPT|HEAD|BUTTON|SVG)$/i.test(node.tagName)) return
    const { tagName, style: own } = node
    if (tagName === 'BR') return void (said += '\n')
    const next = { ...style }
    const head = HEADS.test(tagName)
    if (/^(B|STRONG)$/.test(tagName)) next.bold = true
    if (/^(I|EM)$/.test(tagName)) next.italic = true
    if (/^(S|DEL|STRIKE)$/.test(tagName)) next.strike = true
    if (own.fontWeight) next.bold = own.fontWeight === 'bold' || Number(own.fontWeight) >= 600
    if (own.fontStyle) next.italic = own.fontStyle === 'italic'
    if (own.textDecoration.includes('line-through')) next.strike = true
    if (node instanceof HTMLAnchorElement && /^(https?|mailto):/.test(node.href)) next.url = node.href
    if (head) next.bold = false
    const block = BLOCKS.test(tagName)
    if (block && !(tagName !== 'LI' && /(^|\n)(- |# )$/.test(said))) {
      if (/^(P|H[1-6])$/.test(tagName) && said && !node.closest('li')) said = said.trimEnd() + '\n\n'
      line(head ? '# ' : tagName === 'LI' ? '- ' : '')
    }
    for (const child of node.childNodes) walk(child, next)
    if (block && !/(^|\n)(- |# )$/.test(said)) line()
  }
  walk(body, {})
  const words = said
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const isMore = words
    .split('\n')
    .some((l) => LIST.test(l) || runsOf(l).some((r) => r.bold || r.italic || r.strike || (r.url && r.url !== r.text)))
  return isMore ? words : null
}
