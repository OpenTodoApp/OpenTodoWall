import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'
import { useId } from 'react'
import { ICONS, type IconName } from './icons'

export const Icon = ({ name }: { name: IconName }) => (
  <svg viewBox="0 0 24 24" className="icon" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
)

export function Button({
  icon,
  label,
  children,
  main,
  ...rest
}: {
  icon?: IconName
  label?: string
  main?: boolean
  children?: ReactNode
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={`button${main ? ' main' : ''}`} aria-label={label} title={label} {...rest}>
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

/** The mark of the family: OpenTodo's frame, with a wall in it. */
export const Mark = () => (
  <svg className="mark" viewBox="230 230 1472 1472" aria-hidden="true">
    <path d="M645 362h763a162 162 0 0 1 162 162v762" className="mark-deep" />
    <path d="M362 645v763a162 162 0 0 0 162 162h762" className="mark-ink" />
    <g className="mark-green">
      <rect x="650" y="690" width="280" height="560" rx="60" />
      <rect x="1010" y="690" width="280" height="220" rx="60" />
      <rect x="1010" y="990" width="280" height="260" rx="60" />
    </g>
  </svg>
)
