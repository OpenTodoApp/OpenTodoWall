import { withTables } from '../board/table'
import { newPlanned, isWeb, type PlannedWall } from './plan'
import { inline, plain } from './words'

const PICTURE = /!\[([^\]]*)\]\(<?([^)>]+?)>?(?:\s+"[^"]*")?\)|!\[\[([^\]|]+)[^\]]*\]\]/g

/** The words of a page without what programs keep at its top. */
export const pageWords = (markdown: string) => markdown.replace(/^\uFEFF?---\r?\n[\s\S]*?\n---\r?\n/, '')

/** A short page is a note. */
export const isShort = (markdown: string) =>
  markdown.length < 2000 &&
  (markdown.match(/^#{1,2}\s/gm) ?? []).length < 2 &&
  !markdown.match(PICTURE) &&
  !/^\s*\|?[\s:|-]*-{2,}[\s:|-]*$/m.test(markdown.replace(/^-+$/gm, ''))

/** A page as a wall: every headline a column, with its words and pictures under it. */
export function pageWall(markdown: string, title: string, pictureAt: (path: string) => string | null): PlannedWall {
  const wall = newPlanned(title)
  const sections: { title: string; body: string }[] = [{ title: '', body: '' }]
  let code = false
  for (const line of pageWords(markdown).replaceAll('\r\n', '\n').split('\n')) {
    if (/^\s*```/.test(line)) code = !code
    const head = !code && /^#{1,2}\s+(.*?)\s*#*$/.exec(line)
    if (head) sections.push({ title: inline(head[1]!), body: '' })
    else sections.at(-1)!.body += `${line}\n`
  }
  // The title of the page is the wall's, not a column with nothing in it.
  const named = sections.findIndex((s) => s.title && !s.body.trim())
  if (named === 1 && !sections[0]!.body.trim() && sections.length > 2) wall.title = sections.splice(1, 1)[0]!.title
  const full = sections.filter((s) => s.title || s.body.trim())
  const across = Math.min(5, Math.max(3, Math.ceil(Math.sqrt(full.length))))
  full.forEach((s, i) => {
    const column = `s${i}`
    // Rows start close to each other: laidOut moves each column under the one above it.
    wall.pieces.push({
      key: column,
      type: 'zone',
      text: s.title,
      x: (i % across) * 384,
      y: Math.floor(i / across) * 30,
      w: 360,
    })
    const note = (page: string) => {
      for (const { words, table } of withTables(page)) {
        const text = table ?? plain(words!)
        const key = `${column}-${wall.pieces.length}`
        if (text) wall.pieces.push({ key, column, type: table ? 'table' : 'note', text: table ? inline(text) : text })
      }
    }
    let from = 0
    for (const m of s.body.matchAll(PICTURE)) {
      const path = decoded(m[2] ?? m[3]!)
      const picture = isWeb(path) ? path : pictureAt(path)
      if (!picture) continue
      note(s.body.slice(from, m.index))
      wall.pieces.push({ key: `${column}-${wall.pieces.length}`, column, type: 'image', picture, text: m[1] ?? '' })
      from = m.index + m[0].length
    }
    note(s.body.slice(from))
  })
  return wall
}

function decoded(path: string) {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}
