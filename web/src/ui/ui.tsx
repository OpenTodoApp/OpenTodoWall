import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'
import { useId } from 'react'
import { BADGES, type Badge as Of } from './badge'
import { ICONS, type IconName } from './icons'

export const Icon = ({ name }: { name: IconName }) => (
  <svg viewBox="0 0 24 24" className="icon" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
)

/** The sign of a wall on its colour; plain, only the sign. */
export const Badge = ({ of: { sign, colour }, plain }: { of: Of; plain?: boolean }) => (
  <span
    className="badge"
    aria-hidden="true"
    style={plain ? undefined : { background: `linear-gradient(${BADGES[colour].join()})`, color: '#fff' }}
  >
    <Icon name={sign} />
  </span>
)

export function Button({
  icon,
  label,
  children,
  main,
  shortcut,
  ...rest
}: {
  icon?: IconName
  label?: string
  main?: boolean
  /** The key that does the same, for who rests on it. */
  shortcut?: string
  children?: ReactNode
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  // On a narrow window the words beside an icon are hidden, and are still its name.
  const name = label ?? (icon && typeof children === 'string' ? children : undefined)
  return (
    <button
      type="button"
      className={`button${main ? ' main' : ''}`}
      aria-label={name}
      aria-keyshortcuts={shortcut}
      data-tip={label}
      {...rest}
    >
      {icon && <Icon name={icon} />}
      {children && <span className="label">{children}</span>}
    </button>
  )
}

export function Field({
  label,
  hint,
  ...rest
}: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  return (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...rest} />
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  )
}

const frame = (
  <>
    <path d="M645 362h763a162 162 0 0 1 162 162v762" className="mark-deep" />
    <path d="M362 645v763a162 162 0 0 0 162 162h762" className="mark-ink" />
  </>
)
/** The marks of the family's apps, as OpenTodo draws them. */
const MARKS = {
  opentodo: (
    <>
      <path d="M6 11.5 4.5 13v4.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V13L18 11.5" className="mark-ink" />
      <path d="m8 8 4 4 7.5-7.5" className="mark-green" />
    </>
  ),
  family: (
    <>
      {frame}
      <path d="m641 948 194 194 415-415" className="mark-green" />
    </>
  ),
  read: (
    <>
      {frame}
      <path d="M680 760h570M680 966h570M680 1172h360" className="mark-green" />
    </>
  ),
  wall: (
    <>
      {frame}
      <g className="mark-tiles">
        <rect x="650" y="690" width="280" height="560" rx="60" />
        <rect x="1010" y="690" width="280" height="220" rx="60" />
        <rect x="1010" y="990" width="280" height="260" rx="60" />
      </g>
    </>
  ),
}
export type MarkedApp = keyof typeof MARKS
/** Whether this version can draw an app. */
export const hasMark = (app: string): app is MarkedApp => Object.hasOwn(MARKS, app)

export const Mark = ({ app = 'wall' }: { app?: MarkedApp }) => (
  <svg
    className={`mark mark-${app}`}
    viewBox={app === 'opentodo' ? '2 2 20 20' : '230 230 1472 1472'}
    aria-hidden="true"
  >
    {MARKS[app]}
  </svg>
)
