import { useEffect, useState } from 'react'
import { api, type Token } from '../api'
import { sayRefusal } from '../Gate'
import { t } from '../i18n'
import { Button } from '../ui/ui'
import { Problem, Row, Section } from './parts'

const day = (d: Date) => d.toLocaleDateString(t.language, { dateStyle: 'medium' })

/** The tokens of Claude, other agents, the command line and the phones. */
export function Agents({ onSaid }: { onSaid: (text: string) => void }) {
  const [all, setAll] = useState<Token[]>([])
  const [made, setMade] = useState('')
  const [problem, setProblem] = useState('')
  const load = () => api.tokens().then((r) => setAll(r.tokens))
  const run = async (what: () => Promise<unknown>) => {
    setProblem('')
    try {
      await what()
      await load()
    } catch (e) {
      setProblem(sayRefusal(e))
    }
  }
  useEffect(() => void load().catch((e) => setProblem(sayRefusal(e))), [])
  const command = `claude mcp add --transport http wall ${location.origin}/mcp --header "Authorization: Bearer ${made}"`
  const copy = (text: string) =>
    void navigator.clipboard?.writeText(text).then(
      () => onSaid(t.copied),
      () => {},
    )

  return (
    <>
      <Problem>{problem}</Problem>
      <Section title={t.tokens}>
        <Row name={t.newToken} line={t.newTokenLine}>
          <Button onClick={() => run(async () => setMade((await api.addToken(`Claude, ${day(new Date())}`)).secret))}>
            {t.make}
          </Button>
        </Row>
        {made && (
          <div className="made">
            <b>{t.tokenOnce}</b>
            <Once name="Claude Code" text={command} onCopy={copy} />
            <Once name={t.token} text={made} onCopy={copy} />
          </div>
        )}
        {all.map((token) => (
          <Row
            key={token.id}
            name={token.phone ? t.phoneKey(token.name) : token.name}
            line={token.used ? t.lastUsed(day(new Date(token.used * 1000))) : t.neverUsed}
          >
            <Button
              icon="trash"
              label={t.delete}
              onClick={() => run(async () => (await api.endToken(token.id), setMade('')))}
            />
          </Row>
        ))}
      </Section>
    </>
  )
}

const Once = ({ name, text, onCopy }: { name: string; text: string; onCopy: (text: string) => void }) => (
  <div>
    <small>{name}</small>
    <code>{text}</code>
    <Button icon="copy" label={`${t.copy}: ${name}`} onClick={() => onCopy(text)} />
  </div>
)
