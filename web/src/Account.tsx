import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, type Links, type Person } from './api'
import { Connect } from './Connect'
import { sayRefusal } from './Gate'
import { t } from './i18n'
import { Button, Field } from './ui/ui'

export function Account({
  me,
  version,
  demo,
  links,
  onLinks,
  unsent,
  onOut,
  onClose,
}: {
  me: Person
  version: string
  demo: boolean
  links: Links
  onLinks: (links: Links) => void
  unsent: () => Promise<boolean>
  onOut: () => Promise<void>
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [said, setSaid] = useState('')
  const [warned, setWarned] = useState(false)
  useEffect(() => dialog.current?.showModal(), [])

  async function change(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = new FormData(form)
    try {
      await api.password(String(data.get('old')), String(data.get('new')))
      form.reset()
      setSaid(t.passwordChanged)
    } catch (err) {
      setSaid(sayRefusal(err))
    }
  }
  async function out() {
    if (!warned && (await unsent())) return setWarned(true)
    try {
      await onOut()
    } catch (err) {
      setSaid(sayRefusal(err))
    }
  }

  return (
    <dialog
      ref={dialog}
      className="panel"
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current.close()}
    >
      <header>
        <h1>{t.account}</h1>
        <Button icon="close" label={t.close} onClick={() => dialog.current?.close()} />
      </header>
      <p>
        <b>{me.name}</b>
        <br />
        {demo ? t.demoBody : me.email}
      </p>
      {!demo && <Connect links={links} onLinks={onLinks} />}
      {!demo && (
        <form onSubmit={change}>
          <input type="hidden" autoComplete="username" value={me.email} readOnly />
          <Field label={t.oldPassword} name="old" type="password" autoComplete="current-password" required />
          <Field
            label={t.newPassword}
            name="new"
            type="password"
            autoComplete="new-password"
            minLength={10}
            hint={t.passwordHint}
            required
          />
          <Button type="submit">{t.changePassword}</Button>
        </form>
      )}
      <p role="status">{said}</p>
      {warned && <p className="problem">{t.unsent}</p>}
      <footer>
        <Button onClick={out}>{warned ? t.signOutAnyway : t.signOut}</Button>
        <small>OpenTodo Wall {version}</small>
      </footer>
    </dialog>
  )
}
