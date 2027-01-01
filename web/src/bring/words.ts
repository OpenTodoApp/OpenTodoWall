import { runsOf } from '../board/inline'

/** Markdown as the notes of a wall are written: headlines, lists and boxes (board/text.ts), and the marks of board/inline.ts. */
export function plain(markdown: string): string {
  return markdown
    .replaceAll('\r\n', '\n')
    .split('\n')
    .map((line) => {
      const [, mark = '', rest = line] =
        /^\s*(#{1,6}\s+|[-*+]\s+\[[ xX]\]\s+|\[[ xX]\]\s+|[-*+]\s+|>\s?)(.*)$/.exec(line) ?? []
      const box = /\[([ xX])\]/.exec(mark)?.[1]
      const as = mark.startsWith('#') ? '# ' : box ? `[${box.toLowerCase()}] ` : /^[-*+]/.test(mark) ? '- ' : ''
      return as + marks(rest)
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The marks Wall knows, as they are; the others go. */
const marks = (text: string) =>
  text
    .replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, page: string, name?: string) => name ?? page)
    .replace(/!?\[([^\]]*)\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g, (_, name: string, to: string) =>
      !/^(https?|mailto):/.test(to) ? name || to : !name || name === to ? to : `[${name}](${to})`,
    )
    .replace(/==(?=\S)(.+?)(?<=\S)==/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\\([`{}()#+\-.!|>])/g, '$1')
    .trimEnd()

/** Words with no marks, for a title. */
export const inline = (text: string) =>
  runsOf(marks(text))
    .map((r) => r.text)
    .join('')
