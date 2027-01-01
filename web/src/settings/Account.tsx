import { useState } from 'react'
import { api, type Person } from '../api'
import { sayRefusal } from '../Gate'
import { chooseLanguage, chosenLanguage, languages, t } from '../i18n'
import { initials } from '../people'
import { Button, Field } from '../ui/ui'
import { Ask, Problem, Row, Section } from './parts'

export function Account({
  me,
  demo,
  onMe,
  onSaid,
  unsent,
  onOut,
}: {
  me: Person
  demo: boolean
  onMe: (me: Person) => void
  onSaid: (text: string) => void
  unsent: () => Promise<boolean>
  onOut: () => Promise<void>
}) {
  const [changing, setChanging] = useState<'name' | 'email' | 'password'>()
  const [warned, setWarned] = useState(false)
  const [problem, setProblem] = useState('')
  const close = () => setChanging(undefined)
  const change = (what: NonNullable<typeof changing>, label: string) =>
    !demo && (
      <Button aria-label={label} onClick={() => setChanging(what)}>
        {t.change}
      </Button>
    )
  async function out() {
    if (!warned && (await unsent())) return setWarned(true)
    try {
      await onOut()
    } catch (e) {
      setProblem(sayRefusal(e))
    }
  }

  return (
    <>
      <Section title={t.profile}>
        <div className="setting">
          <span className="face large" aria-hidden="true">
            {initials(me.name)}
          </span>
          <div>
            <b>{t.name}</b>
            <p>{me.name}</p>
          </div>
          {change('name', t.changeName)}
        </div>
        {!demo && (
          <>
            <Row name={t.email} line={me.email}>
              {change('email', t.changeEmail)}
            </Row>
            <Row name={t.password} line={t.passwordLine}>
              {change('password', t.changePassword)}
            </Row>
          </>
        )}
        <Row name={t.languageOf} htmlFor="language" stack>
          <select id="language" value={chosenLanguage()} onChange={(e) => chooseLanguage(e.target.value)}>
            <option value="">{t.ofDevice}</option>
            {Object.entries(languages).map(([id, words]) => (
              <option key={id} value={id} lang={id}>
                {words.itself}
              </option>
            ))}
          </select>
        </Row>
      </Section>
      <Section title={t.session}>
        <Row
          name={t.signOut}
          line={warned ? <span className="problem">{t.unsent}</span> : t.signOutLine}
          stack={warned}
        >
          <Button onClick={out}>{warned ? t.signOutAnyway : t.signOut}</Button>
        </Row>
      </Section>
      <Problem>{problem}</Problem>

      {changing === 'name' && (
        <Ask
          title={t.changeName}
          onClose={close}
          onSave={async ({ name }) => {
            onMe((await api.me({ name: name! })).me)
            onSaid(t.nameChanged)
          }}
        >
          <Field label={t.name} name="name" defaultValue={me.name} autoComplete="name" maxLength={60} required />
        </Ask>
      )}
      {changing === 'email' && (
        <Ask
          title={t.changeEmail}
          onClose={close}
          onSave={async ({ email, password }) => {
            onMe((await api.me({ email: email!, password: password! })).me)
            onSaid(t.emailChanged)
          }}
        >
          <Field label={t.newEmail} name="email" type="email" autoComplete="email" required />
          <Field label={t.oldPassword} name="password" type="password" autoComplete="current-password" required />
        </Ask>
      )}
      {changing === 'password' && (
        <Ask
          title={t.changePassword}
          onClose={close}
          onSave={async (v) => {
            await api.password(v.old!, v.new!)
            onSaid(t.passwordChanged)
          }}
        >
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
        </Ask>
      )}
    </>
  )
}
