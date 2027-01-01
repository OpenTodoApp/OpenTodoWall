import { useLayoutEffect, useRef, useSyncExternalStore, type MouseEvent } from 'react'
import type { Links, Person } from '../api'
import { t } from '../i18n'
import type { IconName } from '../ui/icons'
import { Button, Icon } from '../ui/ui'
import { About } from './About'
import { Account } from './Account'
import { Agents } from './Agents'
import { Appearance } from './Appearance'
import { OtherApp } from './Apps'
import { Keyboard } from './Keyboard'
import { Room } from './Room'

/** The address of the settings; a section is one further. */
export const SETTINGS = '/settings'

export const ICONS = {
  account: 'person',
  appearance: 'palette',
  keyboard: 'keyboard',
  room: 'image',
  opentodo: 'task',
  read: 'book',
  agents: 'plug',
  about: 'heart',
} as const satisfies Record<string, IconName>
export type SectionId = keyof typeof ICONS

/** The groups of the list. Nothing can be connected to the demo. About is set apart, at the end. */
export const groups = (demo: boolean): [title: string, sections: SectionId[]][] => [
  [t.you, demo ? ['account', 'appearance', 'keyboard'] : ['account', 'appearance', 'keyboard', 'room']],
  ...(demo ? [] : [[t.connections, ['opentodo', 'read', 'agents']] as [string, SectionId[]]]),
]

const WIDE = '(min-width: 1024px)'
const useWide = () =>
  useSyncExternalStore(
    (tell) => {
      const m = matchMedia(WIDE)
      m.addEventListener('change', tell)
      return () => m.removeEventListener('change', tell)
    },
    () => matchMedia(WIDE).matches,
  )

/**
 * The settings, laid out as OpenTodo's and Read's: a page beside the sidebar, not a dialog. In a wide window the list of
 * sections stands beside the one that is open; in a narrow one it is a page of its own, and each section another.
 */
export function Settings({
  at,
  version,
  onGo,
  onLeave,
  onMenu,
  ...rest
}: {
  /** The address shown. */
  at: string
  me: Person
  onMe: (me: Person) => void
  version: string
  demo: boolean
  links: Links
  onLinks: (links: Links) => void
  onSaid: (text: string) => void
  /** The server may take what it had no room for. */
  onRoomier: () => void
  unsent: () => Promise<boolean>
  onOut: () => Promise<void>
  onGo: (to: string) => void
  /** Back to the wall. */
  onLeave: () => void
  /** Opens the sidebar, when it is closed. */
  onMenu?: () => void
}) {
  const wide = useWide()
  const { demo } = rest
  const all = groups(demo)
  const asked = at.slice(SETTINGS.length + 1) as SectionId
  const id = asked === 'about' || all.some(([, ids]) => ids.includes(asked)) ? asked : undefined
  const column = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => void column.current?.scrollTo?.(0, 0), [id])

  const follow = (to: string) => ({
    href: to,
    onClick: (e: MouseEvent) => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      e.preventDefault()
      onGo(to)
    },
  })
  const link = (one: SectionId, how: 'small' | 'large' | 'wide') => (
    <a
      key={one}
      className={one === 'about' ? 'apart' : undefined}
      aria-current={one === id ? 'page' : undefined}
      {...follow(`${SETTINGS}/${one}`)}
    >
      <Icon name={ICONS[one]} />
      <span>
        {t.sections[one][0]}
        {how === 'wide' && <small>{t.sections[one][1]}</small>}
      </span>
      {how === 'large' && <Icon name="next" />}
    </a>
  )
  const list = (how: 'small' | 'large' | 'wide') => (
    <nav className={`sections ${how}`} aria-label={t.sectionsOf}>
      {all.map(([title, ids]) => (
        <section key={title}>
          <h2>{title}</h2>
          <div>{ids.map((one) => link(one, how))}</div>
        </section>
      ))}
      {how === 'small' && link('about', how)}
      {how === 'wide' && (
        <section>
          <h2>OpenTodo Wall</h2>
          <div>{link('about', how)}</div>
        </section>
      )}
      {how === 'large' && (
        <p>
          {t.licenceLine} <a {...follow(`${SETTINGS}/about`)}>{t.sections.about[0]}</a> · {version}
        </p>
      )}
    </nav>
  )

  return (
    <div className="settings">
      <header>
        {onMenu && <Button icon="menu" label={t.menu} onClick={onMenu} />}
        {wide ? (
          <nav aria-label={t.settings}>
            <a aria-current={id ? undefined : 'page'} {...follow(SETTINGS)}>
              {t.settings}
            </a>
            {id && (
              <>
                <Icon name="next" />
                <span>{t.sections[id][0]}</span>
              </>
            )}
          </nav>
        ) : (
          <Button icon="back" onClick={() => (id ? onGo(SETTINGS) : onLeave())}>
            {id ? t.settings : t.toTheWall}
          </Button>
        )}
      </header>
      <div className="beside">
        {wide && <aside>{list('small')}</aside>}
        <div className="column" ref={column}>
          {id ? (
            <article key={id} className={`of-${id}`}>
              <h1>{t.sections[id][0]}</h1>
              <p className="lead">{t.sections[id][1]}</p>
              {id === 'account' && <Account {...rest} />}
              {id === 'appearance' && <Appearance />}
              {id === 'keyboard' && <Keyboard />}
              {id === 'room' && <Room {...rest} />}
              {(id === 'opentodo' || id === 'read') && <OtherApp app={id} {...rest} />}
              {id === 'agents' && <Agents onSaid={rest.onSaid} />}
              {id === 'about' && <About version={version} />}
            </article>
          ) : (
            <article>
              <h1>{t.settings}</h1>
              {list(wide ? 'wide' : 'large')}
            </article>
          )}
        </div>
      </div>
    </div>
  )
}
