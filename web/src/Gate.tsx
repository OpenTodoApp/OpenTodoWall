import { useEffect, useState, type FormEvent } from 'react'
import { api, Refusal, type Person } from './api'
import { t } from './i18n'
import { GateArt } from './GateArt'
import { Button, Field, Mark } from './ui/ui'

export const sayRefusal = (e: unknown) =>
  e instanceof Refusal ? (t.refusals[e.code] ?? (e.code === 'offline' ? t.offline : e.message)) : t.offline

/** The code in a link from the installer or the log, /#code=…: after the #, so that no server or proxy sees it. */
const codeInAddress = () => new URLSearchParams(location.hash.slice(1)).get('code') ?? ''

/** Who is not signed in sees this: the first account, or signing in. */
export function Gate({ setup, demo, onIn }: { setup: boolean; demo: boolean; onIn: (me: Person) => void }) {
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [code] = useState(codeInAddress)
  // Not in the browser's history either.
  useEffect(() => {
    if (code) history.replaceState(history.state, '', location.pathname + location.search)
  }, [code])

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const get = (name: string) => String(form.get(name) ?? '')
    return enter(() =>
      setup
        ? api.setup(get('code'), get('name'), get('email'), get('password'))
        : api.signIn(get('email'), get('password')),
    )
  }

  async function enter(how: () => Promise<{ me: Person }>) {
    setBusy(true)
    setProblem('')
    try {
      onIn((await how()).me)
    } catch (err) {
      setProblem(sayRefusal(err))
      setBusy(false)
    }
  }

  if (demo)
    return (
      <main className="gate">
        <GateArt />
        <div className="door-way">
          <div className="logo">
            <Mark />
            OpenTodo Wall
          </div>
          <p className="lead">{t.lead}</p>
          <div className="panel">
            <p>{t.demoBody}</p>
            <p className="problem" role="alert">
              {problem}
            </p>
            <Button main disabled={busy} onClick={() => enter(api.demo)}>
              {t.tryDemo}
            </Button>
          </div>
        </div>
      </main>
    )
  return (
    <main className="gate">
      <GateArt />
      <div className="door-way">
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
              <Field label={t.code} name="code" defaultValue={code} autoComplete="off" required />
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
      </div>
    </main>
  )
}
