import { useEffect, useState, type FormEvent } from 'react'
import { api, type App, type Link, type Links } from './api'
import { sayRefusal } from './Gate'
import { t } from './i18n'
import { Tokens } from './Tokens'
import { Button, Field } from './ui/ui'

const NAMES: Record<App, string> = { opentodo: 'OpenTodo', read: 'Read' }

/** The other apps of the family: connected with an address and a token, which the server keeps to itself. */
export function Connect({ links, onLinks }: { links: Links; onLinks: (links: Links) => void }) {
  return (
    <ul className="apps">
      {(['opentodo', 'read'] as const).map((app) => (
        <AppRow
          key={app}
          app={app}
          link={links[app]}
          onLink={(link) => {
            const { [app]: _, ...others } = links
            onLinks(link ? { ...others, [app]: link } : others)
          }}
        />
      ))}
      <Tokens />
    </ul>
  )
}

function AppRow({ app, link, onLink }: { app: App; link?: Link; onLink: (link?: Link) => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  async function run(what: () => Promise<Link | undefined>) {
    setBusy(true)
    setProblem('')
    try {
      onLink(await what())
      setOpen(false)
    } catch (e) {
      setProblem(sayRefusal(e))
    }
    setBusy(false)
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    void run(() => api.link(app, String(data.get('url')), String(data.get('token')), link?.project))
  }
  const wrong = problem || (link?.problem && (t.refusals[link.problem] ?? ''))

  return (
    <li>
      <div>
        <p>
          <b>{NAMES[app]}</b>
          <br />
          <small>{link ? link.account : t.about[app]}</small>
        </p>
        {link && !link.problem ? (
          <Button disabled={busy} onClick={() => run(async () => void (await api.unlink(app)))}>
            {t.disconnect}
          </Button>
        ) : (
          !open && <Button onClick={() => setOpen(true)}>{t.connect}</Button>
        )}
      </div>
      {link && app === 'opentodo' && !link.problem && (
        <Projects link={link} disabled={busy} onChoose={(id) => run(() => api.link(app, link.url, '', id))} />
      )}
      {open && (
        <form onSubmit={submit}>
          <Field label={t.address} name="url" type="url" placeholder="https://" defaultValue={link?.url} required />
          <Field label={t.token} name="token" type="password" autoComplete="off" hint={t.tokenFrom[app]} required />
          <Button type="submit" disabled={busy}>
            {t.connect}
          </Button>
        </form>
      )}
      {wrong && (
        <p className="problem" role="alert">
          {wrong}
        </p>
      )}
    </li>
  )
}

function Projects({ link, disabled, onChoose }: { link: Link; disabled: boolean; onChoose: (id: string) => void }) {
  const [list, setList] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    api.projects().then(
      (r) => setList(r.projects),
      () => {},
    )
  }, [])
  if (!list.length) return null
  return (
    <label>
      {t.newTasks}
      <select value={link.project ?? ''} disabled={disabled} onChange={(e) => onChoose(e.target.value)}>
        <option value="">{t.inbox}</option>
        {list.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  )
}
