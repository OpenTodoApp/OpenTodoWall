import { begin, BOLD, ITALIC, link, mark, STRIKE, type Selected } from '../board/inline'
import { change } from '../board/writing'
import { t } from '../i18n'
import { Button } from './ui'

const MARKS = [
  ['bold', 'B', (s: Selected) => mark(s, BOLD)],
  ['italic', 'I', (s: Selected) => mark(s, ITALIC)],
  ['strike', '⇧X', (s: Selected) => mark(s, STRIKE)],
  ['link', 'K', (s: Selected) => link(s)],
  ['heading', '', (s: Selected) => begin(s, '# ')],
  ['bullets', '', (s: Selected) => begin(s, '- ')],
  ['list', '', (s: Selected) => begin(s, '[ ] ')],
] as const
/** The key that goes with others, as this computer calls it. */
export const MOD = /Mac|iP/.test(navigator.platform) ? '⌘' : 'Ctrl+'

/** The marks for the note that is being written, wherever that is. */
export const Marks = () =>
  MARKS.map(([name, key, as]) => (
    <Button
      key={name}
      icon={name}
      label={t.marks[name]}
      shortcut={key ? MOD + key : undefined}
      // The field keeps the keyboard.
      onPointerDown={(e) => e.preventDefault()}
      onClick={() => {
        const field = document.activeElement
        if (field instanceof HTMLTextAreaElement) change(field, as)
      }}
    />
  ))
