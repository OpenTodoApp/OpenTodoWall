import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { sayRefusal } from '../Gate'
import { t } from '../i18n'
import { Button } from '../ui/ui'

/** Some settings that belong together, as OpenTodo and Read show them: a heading, a line, and rows between hairlines. */
export function Section({ title, line, children }: { title: string; line?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {line && <p className="said">{line}</p>}
      <div className="rows">{children}</div>
    </section>
  )
}

/** One setting: what it is and how it stands, and what changes it. `stack` puts a wide control under it on a phone. */
export const Row = ({
  name,
  line,
  htmlFor,
  stack,
  children,
}: {
  name: ReactNode
  line?: ReactNode
  /** The control it names. */
  htmlFor?: string
  stack?: boolean
  children?: ReactNode
}) => (
  <div className={`setting${stack ? ' stack' : ''}`}>
    <div>
      {htmlFor ? <label htmlFor={htmlFor}>{name}</label> : <b>{name}</b>}
      {line && <p>{line}</p>}
    </div>
    {children}
  </div>
)

export const Problem = ({ children }: { children?: string }) =>
  children ? (
    <p className="problem" role="alert">
      {children}
    </p>
  ) : null

/** A small form over the page, to change one thing. It closes once the server took it. */
export function Ask({
  title,
  does = t.save,
  danger,
  onSave,
  onClose,
  children,
}: {
  title: string
  /** What its button says. */
  does?: string
  danger?: boolean
  onSave: (values: Record<string, string>) => Promise<void>
  onClose: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    dialog.current?.showModal()
    dialog.current?.querySelector<HTMLElement>('input:not([type=hidden])')?.focus()
  }, [])
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setProblem('')
    try {
      await onSave(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>)
      dialog.current?.close()
    } catch (err) {
      setProblem(sayRefusal(err))
    }
    setBusy(false)
  }
  return (
    <dialog
      ref={dialog}
      className="panel"
      aria-labelledby={id}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current.close()}
    >
      <form onSubmit={save}>
        <h1 id={id}>{title}</h1>
        {children}
        <Problem>{problem}</Problem>
        <footer>
          <Button onClick={() => dialog.current?.close()}>{t.cancel}</Button>
          <Button main type="submit" className={`button main${danger ? ' danger' : ''}`} disabled={busy}>
            {does}
          </Button>
        </footer>
      </form>
    </dialog>
  )
}
