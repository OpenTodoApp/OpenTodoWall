import { t } from '../i18n'
import { MOD as WITH } from '../ui/Marks'
import { Row, Section } from './parts'

const MOD = WITH.replace('+', '')

/** What each key does: one combination is an array, another way to do the same a further one. */
const KEYS: [title: string, rows: [name: string, ...keys: string[][]][]][] = [
  [
    t.add,
    [
      [t.note, ['N']],
      [t.todo, ['L']],
      [t.headline, ['H']],
      [t.table, ['B']],
      [t.draw, ['D']],
      [t.rubber, ['E']],
      [t.keys.task, ['K']],
    ],
  ],
  [
    t.keys.around,
    [
      [t.keys.find, ['/'], [MOD, 'K']],
      [t.allWalls, ['W']],
      [t.wholeWall, ['0']],
      [t.zoomIn, ['+']],
      [t.zoomOut, ['-']],
      [t.keys.move, ['Space']],
      [t.comments, ['M']],
      [t.tray, ['U']],
      [t.present, ['P']],
      [t.keys.out, ['Esc']],
      [t.keyboard, ['?']],
    ],
  ],
  [
    t.keys.cards,
    [
      [t.keys.open, ['Enter']],
      [t.keys.next, ['Tab']],
      [t.keys.nudge, ['↑'], ['↓'], ['←'], ['→']],
      [t.keys.further, ['Shift', '↑']],
      [t.look, ['Space']],
      [t.layers.front, [']']],
      [t.layers.behind, ['[']],
      [t.tidy, ['T']],
      [t.byColour, ['C']],
      [t.keys.menu, ['Shift', 'F10']],
      [t.copy, [MOD, 'C']],
      [t.cut, [MOD, 'X']],
      [t.paste, [MOD, 'V']],
      [t.duplicate, [MOD, 'D']],
      [t.selectAll, [MOD, 'A']],
      [t.delete, ['Delete']],
      [t.undo, [MOD, 'Z']],
      [t.redo, [MOD, 'Shift', 'Z']],
    ],
  ],
  [
    t.keys.words,
    [
      [t.marks.bold, [MOD, 'B']],
      [t.marks.italic, [MOD, 'I']],
      [t.marks.strike, [MOD, 'Shift', 'X']],
      [t.marks.link, [MOD, 'K']],
    ],
  ],
]

export const Keyboard = () =>
  KEYS.map(([title, rows]) => (
    <Section key={title} title={title}>
      {rows.map(([name, ...ways]) => (
        <Row key={name} name={name}>
          <span className="keys">
            {ways.map((way) => (
              <span key={way.join()}>
                {way.map((k) => (
                  <kbd key={k}>{k}</kbd>
                ))}
              </span>
            ))}
          </span>
        </Row>
      ))}
    </Section>
  ))
