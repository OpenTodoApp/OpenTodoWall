import { useEffect, useState } from 'react'
import { api, type Limits, type Person, type UnusedFile } from '../api'
import { MB } from '../data/files'
import { sayRefusal } from '../Gate'
import { t } from '../i18n'
import { Button, Icon } from '../ui/ui'
import { Ask, Problem, Row, Section } from './parts'

const GB = 1024 * MB
const FILES = [10, 25, 50, 100, 200].map((n) => n * MB)
const SPACES = [...[5, 10, 25, 50, 100, 250].map((n) => n * GB), 0]

const said = (bytes: number) => {
  const [n, unit] = bytes < GB ? [bytes && Math.max(0.1, bytes / MB), 'MB'] : [bytes / GB, 'GB']
  return `${n.toLocaleString(t.language, { maximumFractionDigits: n < 10 ? 1 : 0 })} ${unit}`
}

/** How much the server takes, and how much is there. */
export function Room({
  me,
  onMe,
  onSaid,
  onRoomier,
}: {
  me: Person
  onMe: (me: Person) => void
  onSaid: (text: string) => void
  onRoomier: () => void
}) {
  const [now, setNow] = useState<{ used: number; limits: Limits }>()
  const [unused, setUnused] = useState<UnusedFile[]>([])
  const [clearing, setClearing] = useState(false)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    api.room().then(setNow, (e) => setProblem(sayRefusal(e)))
    api.unused().then(
      ({ files }) => setUnused(files),
      (e) => setProblem(sayRefusal(e)),
    )
  }, [])
  if (!now) return <Problem>{problem}</Problem>
  const { used, limits } = now
  const change = async (to: Partial<Limits>) => {
    setProblem('')
    setNow({ used, limits: { ...limits, ...to } })
    try {
      const { limits: kept } = await api.setRoom({ ...limits, ...to })
      onMe({ ...me, limits: kept })
      onRoomier()
    } catch (e) {
      setNow(now)
      setProblem(sayRefusal(e))
    }
  }
  const choose = (id: string, all: number[], value: number, onChoose: (n: number) => void) => (
    <select id={id} value={value} onChange={(e) => onChoose(Number(e.target.value))}>
      {(all.includes(value) ? all : [value, ...all]).map((n) => (
        <option key={n} value={n}>
          {n ? said(n) : t.noLimit}
        </option>
      ))}
    </select>
  )
  const toFree = said(unused.reduce((sum, f) => sum + f.size, 0))
  const full = limits.space > 0 && used >= limits.space * 0.9
  return (
    <>
      <Section title={t.space}>
        <div className="setting used">
          <div>
            <b>{limits.space ? t.usedOf(said(used), said(limits.space)) : t.used(said(used))}</b>
            {limits.space > 0 && (
              <meter
                className={full ? 'full' : undefined}
                aria-label={t.space}
                max={limits.space}
                value={Math.min(used, limits.space)}
              />
            )}
            {full && <p className="problem">{t.almostFull}</p>}
          </div>
        </div>
        <Row name={t.mostSpace} line={t.mostSpaceLine} htmlFor="space" stack>
          {choose('space', SPACES, limits.space, (space) => void change({ space }))}
        </Row>
        {unused.length > 0 && (
          <Row name={t.unused(toFree)} line={t.unusedLine}>
            <Button onClick={() => setClearing(true)}>{t.freeUp}</Button>
          </Row>
        )}
      </Section>
      <Section title={t.whatYouAdd}>
        <Row name={t.heavyPhotos} line={t.heavyPhotosLine} stack>
          <div className="choice" role="radiogroup" aria-label={t.heavyPhotos}>
            {[false, true].map((originals) => (
              <label key={String(originals)}>
                <input
                  type="radio"
                  name="originals"
                  checked={limits.originals === originals}
                  onChange={() => void change({ originals })}
                />
                {originals ? t.withOriginal : t.onlyLight}
              </label>
            ))}
          </div>
        </Row>
        <Row name={t.largestFile} line={t.largestFileLine} htmlFor="largest" stack>
          {choose('largest', FILES, limits.file, (file) => void change({ file }))}
        </Row>
      </Section>
      <Problem>{problem}</Problem>
      {clearing && (
        <Ask
          title={t.freeUpTitle(toFree)}
          does={t.deleteForGood}
          danger
          onClose={() => setClearing(false)}
          onSave={async () => {
            const { freed } = await api.clearUnused(unused.map((f) => f.hash))
            setNow(await api.room())
            setUnused((await api.unused()).files)
            onSaid(t.freed(said(freed)))
            onRoomier()
          }}
        >
          <p>{t.freeUpLine}</p>
          <ul className="unused" tabIndex={0} aria-label={t.filesIn(unused.length)}>
            {unused.map((f) => (
              <li key={f.hash}>
                {f.picture ? (
                  <img src={`/api/v1/pictures/${f.hash}?small`} alt="" loading="lazy" />
                ) : (
                  <Icon name="file" />
                )}
                <span dir="auto">{f.name || (f.picture ? t.picture : t.aFile)}</span>
                <small>{said(f.size)}</small>
              </li>
            ))}
          </ul>
        </Ask>
      )}
    </>
  )
}
