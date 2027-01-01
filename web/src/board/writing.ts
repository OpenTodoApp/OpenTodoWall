import { BOLD, fromHTML, ITALIC, link, mark, STRIKE, type Selected } from './inline'
import { nextLine } from './text'

/** Changes what a field says, as the person had typed it: the browser's own undo takes it back. */
export function change(field: HTMLTextAreaElement, how: (now: Selected) => Selected) {
  const old = field.value
  const next = how({ text: old, from: field.selectionStart, to: field.selectionEnd })
  if (next.text !== old) {
    let a = 0
    while (a < old.length && old[a] === next.text[a]) a++
    let b = 0
    while (b < Math.min(old.length, next.text.length) - a && old.at(-1 - b) === next.text.at(-1 - b)) b++
    field.setSelectionRange(a, old.length - b)
    const words = next.text.slice(a, next.text.length - b)
    // oxlint-disable-next-line no-deprecated -- nothing else writes in a field so that undo knows
    const done = words ? document.execCommand('insertText', false, words) : document.execCommand('delete')
    if (!done || field.value !== next.text) {
      field.value = next.text
      field.dispatchEvent(new Event('input', { bubbles: true }))
    }
  }
  field.setSelectionRange(next.from, next.to)
}

/** The keys of a note that is written: marks, and lists that go on by themselves. Says whether it was one. */
export function pressed(e: KeyboardEvent, field: HTMLTextAreaElement): boolean {
  const key = e.key.toLowerCase()
  if ((e.metaKey || e.ctrlKey) && !e.altKey) {
    const how =
      key === 'k'
        ? (s: Selected) => link(s)
        : key === 'b' || key === 'i' || (key === 'x' && e.shiftKey)
          ? (s: Selected) => mark(s, key === 'b' ? BOLD : key === 'i' ? ITALIC : STRIKE)
          : null
    if (!how) return false
    e.preventDefault()
    change(field, how)
    return true
  }
  if (key !== 'enter' || e.shiftKey || field.selectionStart !== field.selectionEnd) return false
  const next = nextLine(field.value, field.selectionStart)
  if (next.at === field.selectionStart + 1) return false
  e.preventDefault()
  change(field, () => ({ text: next.text, from: next.at, to: next.at }))
  return true
}

/** An address pasted over some words is their link, and words from a page keep how they look. */
export function pasted(e: ClipboardEvent, field: HTMLTextAreaElement) {
  const plain = e.clipboardData?.getData('text/plain').trim() ?? ''
  const { selectionStart: from, selectionEnd: to, value } = field
  const over = value.slice(from, to)
  if (from < to && !/\n|^https?:/.test(over) && /^https?:\/\/\S+$/.test(plain)) {
    e.preventDefault()
    return change(field, (s) => link(s, plain))
  }
  const words = fromHTML(e.clipboardData?.getData('text/html') ?? '')
  if (!words) return
  e.preventDefault()
  change(field, (s) => ({
    text: s.text.slice(0, s.from) + words + s.text.slice(s.to),
    from: s.from + words.length,
    to: s.from + words.length,
  }))
}
