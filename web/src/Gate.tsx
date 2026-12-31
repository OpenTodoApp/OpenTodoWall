import { useState, type FormEvent } from 'react'
import { api, Refusal, type Person } from './api'
import { t } from './i18n'
import { Button, Field, Mark } from './ui/ui'

export const sayRefusal = (e: unknown) =>
  e instanceof Refusal ? (t.refusals[e.code] ?? (e.code === 'offline' ? t.offline : e.message)) : t.offline

/** Who is not signed in sees this: the first account, or signing in. */
export function Gate({ setup, onIn }: { setup: boolean; onIn: (me: Person) => void }) {
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const get = (name: string) => String(form.get(name) ?? '')
    setBusy(true)
    setProblem('')
    try {
      const { me } = await (setup
        ? api.setup(get('code'), get('name'), get('email'), get('password'))
        : api.signIn(get('email'), get('password')))
      onIn(me)
    } catch (err) {
      setProblem(sayRefusal(err))
      setBusy(false)
    }
  }

  return (
    <main className="gate">
      <div className="logo">
        <Mark />
        OpenTodo Wall
      </div>
      <p className="lead">{t.lead}</p>
      <form className="panel" onSubmit={submit}>
        <h1>{setup ? t.setupTitle : t.signIn}</h1>
        {setup && (
          <>
            <p>{t.setupBody}</p>
            <Field label={t.code} name="code" autoComplete="off" required />
            <Field label={t.yourName} name="name" autoComplete="name" required maxLength={60} />
          </>
        )}
        <Field label={t.email} name="email" type="email" autoComplete={setup ? 'email' : 'username'} required />
        <Field
          label={t.password}
          name="password"
          type="password"
          autoComplete={setup ? 'new-password' : 'current-password'}
          minLength={setup ? 10 : undefined}
          hint={setup ? t.passwordHint : undefined}
          required
        />
        <p className="problem" role="alert">
          {problem}
        </p>
        <Button type="submit" main disabled={busy}>
          {setup ? t.create : t.signIn}
        </Button>
      </form>
    </main>
  )
}
