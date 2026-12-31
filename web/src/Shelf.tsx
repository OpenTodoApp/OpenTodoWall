import { useEffect, useState } from 'react'
import { api, type App, type Article, type Links, type ShelfTask } from './api'
import type { Card } from './data/model'
import { sayRefusal } from './Gate'
import { t } from './i18n'
import { Button } from './ui/ui'

/** What a dragged thing of the shelf is, for the wall it is dropped on. */
export const SHELF = 'application/x-opentodo-wall'

type Row = { key: string; title: string; small: string; card: Partial<Card>; quote?: string }

const taskRow = ({ id, title, due }: ShelfTask): Row => ({
  key: id,
  title,
  small: due && t.day(due),
  card: { type: 'task', task: id, text: title, due, w: 280 },
})
const articleRow = ({ id, title, url, source, quote }: Article): Row => ({
  key: String(id),
  title: title || url,
  small: source,
  card: { type: 'link', url, text: title, w: 300 },
  quote,
})

/** Beside the wall: the open tasks of OpenTodo and what was kept in Read, to drag on it. */
export function Shelf({
  links,
  phone,
  onAdd,
  onClose,
}: {
  links: Links
  phone: boolean
  onAdd: (card: Partial<Card>) => void
  onClose: () => void
}) {
  const tabs = (['opentodo', 'read'] as const).filter((app) => links[app])
  const [chosen, setTab] = useState<App>()
  const tab = chosen && links[chosen] ? chosen : tabs[0]
  const [query, setQuery] = useState('')
  const [got, setGot] = useState<{ tab: App; rows: Row[] } | null>(null)
  const [problem, setProblem] = useState('')

  useEffect(() => {
    if (!tab) return
    const stop = new AbortController()
    const timer = setTimeout(
      async () => {
        try {
          const rows =
            tab === 'opentodo'
              ? (await api.shelfTasks(query, stop.signal)).tasks.map(taskRow)
              : (await api.articles(query, stop.signal)).articles.map(articleRow)
          setGot({ tab, rows })
          setProblem('')
        } catch (e) {
          if (!stop.signal.aborted) setProblem(sayRefusal(e))
        }
      },
      query ? 250 : 0,
    )
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [tab, query])

  const rows = got?.tab === tab ? got?.rows : undefined
  const item = (card: Partial<Card>, children: React.ReactNode, name = '') => (
    <button
      type="button"
      className={name}
      draggable={!phone}
      onDragStart={(e) => {
        e.dataTransfer.setData(SHELF, JSON.stringify(card))
        e.dataTransfer.effectAllowed = 'copy'
      }}
      onClick={() => onAdd(card)}
    >
      {children}
    </button>
  )
  return (
    <>
      {phone && <div className="veil" onClick={onClose} />}
      <aside className="shelf" aria-label={t.shelf}>
        <header>
          <div role="tablist">
            {tabs.map((app) => (
              <button key={app} type="button" role="tab" aria-selected={app === tab} onClick={() => setTab(app)}>
                {app === 'opentodo' ? t.tasks : t.articles}
              </button>
            ))}
          </div>
          <Button icon="close" label={t.close} onClick={onClose} />
        </header>
        <input
          type="search"
          value={query}
          placeholder={t.search}
          aria-label={t.search}
          autoComplete="off"
          maxLength={100}
          onChange={(e) => setQuery(e.target.value)}
        />
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
        <ul>
          {rows?.map((r) => (
            <li key={r.key}>
              {item(
                r.card,
                <>
                  <span dir="auto">{r.title}</span>
                  {r.small && <small>{r.small}</small>}
                </>,
              )}
              {r.quote &&
                item({ type: 'note', text: `“${r.quote}”\n${r.title}`, color: 'yellow', w: 300 }, r.quote, 'quote')}
            </li>
          ))}
        </ul>
        {rows?.length === 0 && !problem && <p className="nothing">{tab === 'opentodo' ? t.noTasks : t.noArticles}</p>}
      </aside>
    </>
  )
}
