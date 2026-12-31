/** Markdown as the notes of a wall are written: headlines, lists and boxes, nothing else (board/text.ts). */
export function plain(markdown: string): string {
  return markdown
    .replaceAll('\r\n', '\n')
    .split('\n')
    .map((line) => {
      const [, mark = '', rest = line] =
        /^\s*(#{1,6}\s+|[-*+]\s+\[[ xX]\]\s+|\[[ xX]\]\s+|[-*+]\s+|>\s?)(.*)$/.exec(line) ?? []
      const box = /\[([ xX])\]/.exec(mark)?.[1]
      const as = mark.startsWith('#') ? '# ' : box ? `[${box.toLowerCase()}] ` : /^[-*+]/.test(mark) ? '- ' : ''
      return as + inline(rest)
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Words without the marks around them; the address of a link stays, after its name. */
export const inline = (text: string) =>
  text
    .replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, page: string, name?: string) => name ?? page)
    .replace(/!?\[([^\]]*)\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g, (_, name: string, to: string) => named(name, to))
    .replace(/(\*\*|__|~~|==)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/(?<![\w*])\*(?=\S)([^*]+?)(?<=\S)\*(?![\w*])/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\\([\\`*_{}[\]()#+\-.!~|>])/g, '$1')
    .trimEnd()

export const named = (name: string, to: string) =>
  !name || name === to || !/^https?:/.test(to) ? name || to : `${name} (${to})`
