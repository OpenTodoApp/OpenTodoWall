import { useEffect, useState } from 'react'
import { api, type Role, type Share as Link } from './api'
import { sayRefusal } from './Gate'
import { t } from './i18n'
import { Button } from './ui/ui'

const ROLES: Role[] = ['view', 'comment', 'edit']

/** The links to a wall, for people without an account. */
export function Share({ wall }: { wall: string }) {
  const [all, setAll] = useState<Link[]>([])
  const [role, setRole] = useState<Role>('comment')
  const [copied, setCopied] = useState('')
  const [problem, setProblem] = useState('')
  useEffect(() => {
    api.shares(wall).then(
      (r) => setAll(r.shares),
      (e) => setProblem(sayRefusal(e)),
    )
  }, [wall])
  const address = (l: Link) => `${location.origin}/g/${l.id}#${l.secret}`
  const copy = async (l: Link) => {
    try {
      await navigator.clipboard.writeText(address(l))
      setCopied(l.id)
    } catch {
      setCopied('') // the address is there to be copied by hand
    }
  }
  const run = async (what: () => Promise<void>) => {
    setProblem('')
    try {
      await what()
    } catch (e) {
      setProblem(sayRefusal(e))
    }
  }
  return (
    <div className="share">
      {all.map((l) => (
        <div key={l.id}>
          <label>
            {t.roles[l.role]}
            <input readOnly value={address(l)} onFocus={(e) => e.target.select()} />
          </label>
          <Button icon={copied === l.id ? 'check' : 'copy'} label={t.copy} onClick={() => void copy(l)} />
          <Button
            icon="trash"
            label={t.endLink}
            onClick={() =>
              run(async () => {
                await api.unshare(l.id)
                setAll((now) => now.filter((o) => o.id !== l.id))
              })
            }
          />
        </div>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            const l = await api.share(wall, role)
            setAll((now) => [...now, l])
            await copy(l)
          })
        }}
      >
        <select value={role} aria-label={t.whoOpens} onChange={(e) => setRole(e.target.value as Role)}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {t.roles[r]}
            </option>
          ))}
        </select>
        <Button type="submit" main>
          {t.makeLink}
        </Button>
      </form>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  )
}
