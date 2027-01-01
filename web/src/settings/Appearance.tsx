import { useState } from 'react'
import { t } from '../i18n'
import { setTheme, theme, type Theme } from '../theme'
import { Icon } from '../ui/ui'
import { Row, Section } from './parts'

const ICONS = { '': 'monitor', light: 'sun', dark: 'moon' } as const

/** Kept on this device: the phone beside the bed may be dark, and the computer light. */
export function Appearance() {
  const [now, setNow] = useState(theme())
  return (
    <Section title={t.colours} line={t.onThisDevice}>
      <Row name={t.mode} stack>
        <div className="choice" role="radiogroup" aria-label={t.mode}>
          {(Object.keys(ICONS) as Theme[]).map((one) => (
            <label key={one}>
              <input type="radio" name="mode" checked={now === one} onChange={() => (setTheme(one), setNow(one))} />
              <Icon name={ICONS[one]} />
              {t.modes[one]}
            </label>
          ))}
        </div>
      </Row>
    </Section>
  )
}
