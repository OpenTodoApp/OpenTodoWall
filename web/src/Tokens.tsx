import { useEffect, useState } from 'react'
import { api, type Token } from './api'
import { sayRefusal } from './Gate'
import { t } from './i18n'
import { Button } from './ui/ui'

const day = (d: Date) => d.toLocaleDateString(t.language, { dateStyle: 'medium' })

/** The tokens of Claude, other agents and the command line. */
export function Tokens() {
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
  useEffect(() => void load().catch(() => {}), [])
  const command = `claude mcp add --transport http wall ${location.origin}/mcp --header "Authorization: Bearer ${made}"`

  return (
    <li>
      <div>
        <p>
          <b>Claude</b>
          <br />
          <small>{t.aboutTokens}</small>
        </p>
        <Button onClick={() => run(async () => setMade((await api.addToken(`Claude, ${day(new Date())}`)).secret))}>
          {t.newToken}
        </Button>
      </div>
      {made && (
        <div className="made">
          <p>{t.tokenOnce}</p>
          <code>{command}</code>
          <Button icon="copy" onClick={() => void navigator.clipboard?.writeText(command)}>
            {t.copy}
          </Button>
        </div>
      )}
      {all.map((token) => (
        <div key={token.id}>
          <p>
            {token.phone ? t.phoneKey(token.name) : token.name}
            <br />
            <small>{token.used ? t.lastUsed(day(new Date(token.used * 1000))) : t.neverUsed}</small>
          </p>
          <Button icon="trash" label={t.delete} onClick={() => run(() => api.endToken(token.id))} />
        </div>
      ))}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </li>
  )
}
