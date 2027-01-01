import { useEffect, useState, type FormEvent } from 'react'
import { api, type App, type Link, type Links } from '../api'
import { sayRefusal } from '../Gate'
import { t } from '../i18n'
import { Button, Field } from '../ui/ui'
import { Problem, Row, Section } from './parts'

/** Another app of the family: connected with an address and a token, which the server keeps to itself. */
export function OtherApp({
  app,
  links,
  onLinks,
  onSaid,
}: {
  app: App
  links: Links
  onLinks: (links: Links) => void
  onSaid: (text: string) => void
}) {
  const link = links[app]
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const well = link && !link.problem

  async function run(what: () => Promise<Link | undefined>, said: string) {
    setBusy(true)
    setProblem('')
    try {
      const now = await what()
      const { [app]: _, ...others } = links
      onLinks(now ? { ...others, [app]: now } : others)
      onSaid(said)
    } catch (e) {
      setProblem(sayRefusal(e))
    }
    setBusy(false)
  }
  function connect(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    void run(() => api.link(app, String(data.get('url')), String(data.get('token')), link?.project), t.connected)
  }

  return (
    <>
      <Problem>{problem || (link?.problem && (t.refusals[link.problem] ?? ''))}</Problem>
      <Section title={t.connection}>
        {well ? (
          <>
            <Row name={link.account} line={link.url}>
              <Button disabled={busy} onClick={() => run(async () => void (await api.unlink(app)), t.disconnected)}>
                {t.disconnect}
              </Button>
            </Row>
            {app === 'opentodo' && (
              <Projects
                link={link}
                disabled={busy}
                onChoose={(id) => run(() => api.link(app, link.url, '', id), t.saved)}
              />
            )}
          </>
        ) : (
          <form onSubmit={connect}>
            <Field label={t.address} name="url" type="url" placeholder="https://" defaultValue={link?.url} required />
            <Field label={t.token} name="token" type="password" autoComplete="off" hint={t.tokenFrom[app]} required />
            <Button main type="submit" disabled={busy}>
              {t.connect}
            </Button>
          </form>
        )}
      </Section>
    </>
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
    <Row name={t.newTasks} htmlFor="project" stack>
      <select id="project" value={link.project ?? ''} disabled={disabled} onChange={(e) => onChoose(e.target.value)}>
        <option value="">{t.inbox}</option>
        {list.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </Row>
  )
}
