import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { About, Welcome } from './About'
import { Account } from './Account'
import { Look } from './Look'
import { AddTo } from './AddTo'
import { api, type Links, type OtherApp } from './api'
import type { Session } from './App'
import { Board } from './board/Board'
import { rectOf } from './board/geometry'
import { tasksIn } from './board/text'
import { coloursOf } from './board/paint'
import type { Card } from './data/model'
import { isBoard, planOf } from './bring/files'
import { INKS } from './board/ink'
import { ALIGNS } from './board/arrange'
import { fromHTML } from './board/inline'
import { Marks } from './ui/Marks'
import { isColumn } from './board/columns'
import { asCsv, naturalWidth, pastedTable } from './board/table'
import { had } from './bring/pictures'
import { countOf, fill, put, type Plan, type PlannedWall } from './bring/plan'
import { about, MOST } from './data/files'
import { asCanvas, asPicture, fileName, save } from './export'
import { colourNamed, DOTS, find, type Found } from './find'
import { t } from './i18n'
import { fetched, takeIncoming, type Incoming } from './incoming'
import { Comments } from './Comments'
import { crowdOf, initials, Presence, type Crowd } from './people'
import { Present } from './Present'
import { openFile, Player } from './Player'
import { Templates } from './Templates'
import { Share } from './Share'
import { Page, partsOf } from './Page'
import { Shelf, SHELF } from './Shelf'
import { Side } from './Side'
import { Time } from './Time'
import { Button, Icon } from './ui/ui'

/** The largest picture the demo takes (internal/server/demo.go). */
const DEMO_PICTURE = 10 << 20
/** The largest picture the server takes. */
const PICTURE = 40 << 20
const PHONE = '(max-width: 760px)'
const usePhone = () =>
  useSyncExternalStore(
    (tell) => {
      const m = matchMedia(PHONE)
      m.addEventListener('change', tell)
      return () => m.removeEventListener('change', tell)
    },
    () => matchMedia(PHONE).matches,
  )

/** /w/<wall>, or /g/<link>/<wall>#<secret> for a guest. */
const wallInAddress = () => /^\/(?:w|g\/[\w-]+)\/([\w-]+)$/.exec(location.pathname)?.[1]

export function Shell({
  session,
  onOut,
  onSignIn,
}: {
  session: Session
  onOut: () => Promise<void>
  onSignIn: () => void
}) {
  const { store, pictures, sync, db, guest } = session
  const mayEdit = !guest || guest.role === 'edit'
  const mayTalk = !guest || guest.role !== 'view'
  useSyncExternalStore(store.subscribe, store.getVersion)
  const phone = usePhone()
  const stage = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const files = useRef<HTMLInputElement>(null)
  const [board, setBoard] = useState<Board | null>(null)
  const [, setTick] = useState(0)
  const [wall, setWall] = useState('')
  const [page, setPage] = useState(phone)
  const [side, setSide] = useState(!phone && !guest)
  const [open, setOpen] = useState<'find' | 'time' | 'export' | 'account' | 'about' | 'present' | null>(null)
  const [state, setState] = useState(sync.state)
  /** The picture seen large. */
  const [looking, setLooking] = useState<string | null>(null)
  const spaceAt = useRef(0)
  /** The cards whose bar shows how to arrange them. */
  const [arranging, setArranging] = useState('')
  const [welcome, setWelcome] = useState(!guest && !session.demo && !!session.me.welcome)
  const [dropping, setDropping] = useState(false)
  const [incoming, setIncoming] = useState<{ what: Incoming; first: string } | null>(null)
  const [links, setLinks] = useState<Links>({})
  const [others, setOthers] = useState<OtherApp[]>([])
  const [beside, setBeside] = useState<'shelf' | 'comments' | null>(null)
  const [crowd, setCrowd] = useState<Crowd>([])
  const [followed, setFollowed] = useState('')
  const [playing, setPlaying] = useState<Card | null>(null)
  const presence = useRef<Presence>(null)
  const [toast, setToast] = useState<{ text: string; undo?: boolean; stays?: boolean } | null>(null)

  useEffect(() => {
    if (!toast || toast.stays) return
    const timer = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(timer)
  }, [toast])

  // What another app sent here; read before a wall takes over the address
  useEffect(() => {
    if (guest) return
    const address = new URL(location.href)
    void Promise.all([takeIncoming(address), db.about<string>('addTo')]).then(
      ([what, first]) => what && setIncoming({ what, first: first ?? '' }),
      () => setToast({ text: t.notOpened('Milanote') }),
    )
  }, [db, guest])

  const openIt = (c: Card) => (about(c).film ? setPlaying(c) : openFile(c, pictures))
  const opens = useRef(openIt)
  useEffect(() => void (opens.current = openIt))

  // The board, for as long as the shell is there
  useEffect(() => {
    const b = new Board(stage.current!, store, pictures)
    b.readonly = !mayEdit
    b.onChange = () => setTick((n) => n + 1)
    b.onWall = (id) => {
      setWall(id)
      if (wallInAddress() !== id)
        history.pushState(null, '', guest ? `/g/${guest.id}/${id}${location.hash}` : `/w/${id}`)
    }
    b.onOpen = (c) => opens.current(c)
    b.onPicture = (c) => setLooking(c.id)
    setBoard(b)
    // For scripts/e2e, which looks at what is on the wall.
    if ('wallTest' in window) Object.assign(window, { board: b, store })
    return () => b.destroy()
  }, [store, pictures, guest, mayEdit])
  useEffect(() => {
    if (board) board.bar = bar.current
  })

  useEffect(() => board?.sleep(page), [board, page])

  // Who else is here
  useEffect(() => {
    if (!board) return
    const p = new Presence(sync.api, sync.window, board, stage.current!)
    presence.current = p
    sync.onPeople = (people) => {
      p.company = people.length > 0
      setCrowd(crowdOf(people))
      p.tell()
    }
    sync.onLost = (hash) => {
      const c = [...store.state.cards.values()].find((o) => o.file === hash || o.picture === hash)
      if (c) setToast({ text: t.notSent(c.text || t.picture) })
    }
    sync.onHeard = () => p.again()
    return () => p.stop()
  }, [board, sync, store])
  useEffect(() => presence.current?.tell(), [wall])
  useEffect(() => board?.setPeople(crowd.filter((p) => p.wall === wall)), [board, crowd, wall])
  const leader = crowd.find((p) => p.id === followed)
  useEffect(() => {
    if (presence.current) presence.current.following = !!leader
    if (!board || !leader) return
    if (leader.wall !== board.wall && store.isOpen(leader.wall)) board.open(leader.wall)
    if (leader.view && leader.wall === board.wall) {
      const [x, y, w, h] = leader.view
      board.follow({ x, y, w, h })
    }
  }, [board, store, leader])
  // Moving the wall oneself is to stop following.
  useEffect(() => {
    const el = stage.current!
    const stop = () => setFollowed('')
    el.addEventListener('pointerdown', stop)
    el.addEventListener('wheel', stop, { passive: true })
    return () => {
      el.removeEventListener('pointerdown', stop)
      el.removeEventListener('wheel', stop)
    }
  }, [])
  const presenting = open === 'present'
  useEffect(() => {
    if (!presence.current) return
    presence.current.presenting = presenting
    presence.current.tell()
  }, [presenting])

  // What was said
  const said = store.commentsOf(wall)
  useEffect(() => {
    const waiting = new Map<string, number>()
    for (const c of said) if (!c.done) waiting.set(c.card, (waiting.get(c.card) ?? 0) + 1)
    board?.setSaid(waiting)
  }, [board, said])
  const waits = new Set(said.filter((c) => !c.done).map((c) => c.card)).size

  // What the server has
  const [met, setMet] = useState(false)
  useEffect(() => {
    sync.onState = () => setState(sync.state)
    void sync.start().then(() => setMet(true))
    return () => sync.stop()
  }, [sync])
  // A link that ended leaves a guest nothing to sign in to.
  useEffect(() => {
    if (state === 'signed out' && guest) onSignIn()
  }, [state, guest, onSignIn])
  useEffect(() => {
    if (state !== 'saved') return
    const timer = setTimeout(() => {
      const hashes = [...store.state.cards.values()].filter((c) => !c.gone && c.picture).map((c) => c.picture)
      void pictures.copy(hashes).catch(() => {})
    }, 3000)
    return () => clearTimeout(timer)
  }, [state, store, pictures])

  // The apps the server is connected to, as last known when there is no network
  const connected = useCallback(
    (now: Links) => {
      setLinks(now)
      void db.setAbout('links', now)
      void api.apps().then(
        ({ apps }) => {
          setOthers(apps)
          void db.setAbout('apps', apps)
        },
        () => {},
      )
    },
    [db],
  )
  useEffect(() => {
    if (guest) return
    void db.about<OtherApp[]>('apps').then((known) => known && setOthers((now) => (now.length ? now : known)))
    void db.about<Links>('links').then((known) => known && setLinks((now) => (Object.keys(now).length ? now : known)))
    const ask = () => document.visibilityState === 'visible' && void api.links().then(connected, () => {})
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => document.removeEventListener('visibilitychange', ask)
  }, [db, connected, guest])

  // There is always a wall to look at. A new account gets its first one, once the server has said that there is none.
  const tops = store.tops()
  const asked = useRef(wallInAddress())
  const here = wall !== '' && store.isOpen(wall)
  useEffect(() => {
    if (!board || here) return
    const id =
      asked.current && store.isOpen(asked.current)
        ? asked.current
        : guest && store.isOpen(guest.wall)
          ? guest.wall
          : tops[0]?.id
    if (id) return board.open(id)
    if (met && !guest && sync.state === 'saved') store.edit((d) => d.add('wall', { title: t.firstWall }))
  }, [board, here, tops, store, sync, met, guest])
  useEffect(() => {
    const back = () => {
      const id = wallInAddress()
      if (id && store.isOpen(id)) board?.open(id)
    }
    addEventListener('popstate', back)
    return () => removeEventListener('popstate', back)
  }, [board, store])
  const title = store.state.walls.get(wall)?.title || t.untitled
  useEffect(() => {
    document.title = wall ? `${title} · Wall` : 'OpenTodo Wall'
  }, [title, wall])

  // Searching
  const [query, setQuery] = useState('')
  const [color, setColor] = useState<string>()
  const version = store.version
  // The store is one object that changes: its version says when.
  const found = useMemo<Found[]>(
    () => (open === 'find' ? find(store, query, color) : []),
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [open, store, query, color, version],
  )
  const searching = open === 'find' && (query.trim() !== '' || !!color)
  const foundHere = useMemo(
    () => (searching ? new Set(found.filter((f) => f.wall === wall).map((f) => f.card.id)) : null),
    [found, searching, wall],
  )
  const key = foundHere && [...foundHere].join()
  useEffect(() => {
    board?.setFound(foundHere)
    // Only when what is found changes, not with every change of the walls.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [board, key])
  const closeFind = useCallback(() => {
    setOpen(null)
    setQuery('')
    setColor(undefined)
    stage.current?.focus()
  }, [])

  const asBoard = useCallback(() => {
    setPage(false)
    setSide((s) => s && !phone)
  }, [phone])
  const goTo = async (id: string, card?: string) => {
    if (phone) setSide(false)
    if (open) closeFind()
    if (card) asBoard()
    if (page && !card) board?.open(id)
    else await board?.visit(id, card)
    if (card) board?.select([card])
    if (page) document.querySelector('.page')?.scrollTo(0, 0)
  }

  // Adding

  /** Walls from elsewhere, on this wall or, without one, on their own; the board goes to what was added. */
  const bring = useCallback(
    async (plan: Plan, onto: string, at?: { x: number; y: number }) => {
      if (!board) return
      const [only, more] = plan.walls.get(plan.first)!.pieces
      if (onto && only && !more && ['note', 'table'].includes(only.type!)) {
        if (board.wall !== onto) board.open(onto)
        return void board.add([{ ...only, key: undefined } as Partial<Card>], at)
      }
      const most = session.demo ? DEMO_PICTURE : Infinity
      const { found, missing } = await had(plan, pictures, most, (n, of) =>
        setToast({ text: t.bringing(n, of), stays: true }),
      )
      if (onto && board.wall !== onto) board.open(onto)
      const { x, y } = at ? { x: at.x - 190, y: at.y - 135 } : board.freeSpot({ w: 380, h: 270 })
      const top = store.cardsOf(onto).reduce((z, c) => Math.max(z, c.z), 0)
      const spot = { wall: onto, x: Math.round(x), y: Math.round(y), z: top + 1 }
      const { wall: made, door } = put(store, plan, found, onto ? spot : undefined)
      if (door) {
        await board.visit(onto, door)
        board.select([door])
      } else board.open(made)
      const { title } = plan.walls.get(plan.first)!
      setToast({ text: t.brought(title, countOf(plan).cards, missing, plan.left), undo: true })
    },
    [board, store, pictures, session.demo],
  )
  const addFiles = useCallback(
    async (list: File[], at?: { x: number; y: number }, from = '') => {
      if (board && mayEdit && !guest && list.some(isBoard)) {
        try {
          return await bring(await planOf(list), board.wall, at)
        } catch {
          return setToast({ text: t.notOpened(list.find(isBoard)!.name) })
        }
      }
      if (!list.length || !board || !mayEdit) return
      setToast({ text: t.adding(list.length), stays: true })
      const cards: Partial<Card>[] = []
      let failed = ''
      for (const f of list) {
        const most = session.demo ? DEMO_PICTURE : f.type.startsWith('image/') ? PICTURE : MOST
        if (f.size > most) {
          failed = t.tooHeavy(f.name, most >> 20, session.demo)
          continue
        }
        try {
          if (!f.type.startsWith('image/')) {
            cards.push({ ...(await pictures.addFile(f)), url: from })
            continue
          }
          const { picture, w, h, colors } = await pictures.add(f)
          const wide = Math.round(Math.min(320, w))
          cards.push({
            type: 'image',
            picture,
            colors,
            w: wide,
            h: Math.round((h * wide) / w),
            url: from,
            text: f.name.replace(/\.\w+$/, '').replace(/^image$/, ''),
          })
        } catch {
          failed = t.notOpened(f.name)
        }
      }
      setToast(failed ? { text: failed } : null)
      if (cards.length) board.add(cards, at)
    },
    [board, pictures, mayEdit, guest, bring, session.demo],
  )
  const addText = useCallback(
    (text: string, at?: { x: number; y: number }) => {
      text = text
        .replaceAll('\r\n', '\n')
        .replace(/^\s*\n|\s+$/g, '')
        .slice(0, 100_000)
      if (!text || !board || !mayEdit) return
      const rows = pastedTable(text)
      if (rows) return void board.add([{ type: 'table', text: rows, w: naturalWidth(rows) }], at)
      const alone = /^https?:\/\/\S+$/.test(text)
      if (alone) {
        const u = new URL(text)
        const last = decodeURIComponent(u.pathname.split('/').filter(Boolean).at(-1) ?? '')
          .replace(/\.\w{2,4}$/, '')
          .replace(/[-_]+/g, ' ')
        board.add([{ type: 'link', url: text, text: last || u.hostname.replace(/^www\./, ''), w: 300 }], at)
      } else board.add([{ type: 'note', text, w: 280 }], at)
    },
    [board, mayEdit],
  )
  useEffect(() => {
    if (!board) return
    const isField = (e: Event) => (e.target as Element).closest?.('input, textarea, dialog')
    const files = (d: DataTransfer | null) => [...(d?.files ?? [])]
    const over = (e: DragEvent) => {
      e.preventDefault()
      setDropping(true)
    }
    const leave = (e: DragEvent) => !e.relatedTarget && setDropping(false)
    const drop = (e: DragEvent) => {
      e.preventDefault()
      setDropping(false)
      const at = board.spot(e)
      const list = files(e.dataTransfer)
      const fromShelf = e.dataTransfer?.getData(SHELF)
      if (fromShelf) board.add([JSON.parse(fromShelf) as Partial<Card>], at)
      else if (list.length) void addFiles(list, at)
      else addText(e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain') || '', at)
    }
    const paste = (e: ClipboardEvent) => {
      if (isField(e)) return
      const list = files(e.clipboardData)
      if (list.length) void addFiles(list)
      else
        addText(fromHTML(e.clipboardData?.getData('text/html') ?? '') ?? e.clipboardData?.getData('text/plain') ?? '')
    }
    const all = { dragover: over, dragleave: leave, drop, paste } as const
    for (const [name, f] of Object.entries(all)) addEventListener(name, f as EventListener)
    return () => {
      for (const [name, f] of Object.entries(all)) removeEventListener(name, f as EventListener)
    }
  }, [board, addFiles, addText])

  // Doing
  const remove = () => {
    const n = board?.remove()
    if (n) setToast({ text: t.removed(n), undo: true })
  }
  const tidy = (order: 'reading' | 'colour') => {
    board?.tidy(order)
    setToast({ text: t.tidied, undo: true })
  }
  const similar = (c: Card) => {
    setOpen('find')
    setQuery('')
    setColor(c.colors[0])
  }
  const write = (kind: 'note' | 'todo' | 'big' | 'task') => {
    if (page) asBoard()
    board?.write(kind)
  }
  /** On the page, what is added goes to its end. */
  const end = (of = wall) => {
    const rects = store.cardsOf(of).map(rectOf)
    return page && rects.length
      ? { x: rects[0]!.x + 200, y: Math.max(...rects.map((r) => r.y + r.h)) + 260 }
      : undefined
  }
  const takeIn = async ({ cards, picture, page: from, files, plan }: Incoming, to: string) => {
    setIncoming(null)
    if (plan) return bring(plan, to)
    void db.setAbout('addTo', to)
    board?.open(to)
    if (cards.length) board?.add(cards, end(to))
    try {
      if (picture) files = [...files, await fetched(picture)]
    } catch {
      return setToast({ text: t.notFetched })
    }
    await addFiles(files, end(to), from)
  }
  const begin = (w: PlannedWall) => {
    fill(store, wall, w, !guest && [t.newWall, t.untitled].includes(title))
    if (!page) void board?.visit(wall)
  }
  const takeOut = async (what: 'picture' | 'canvas') => {
    setOpen(null)
    if (!board) return
    try {
      const { source } = board
      if (what === 'canvas') save(await asCanvas(wall, source, pictures), `${fileName(title)}.zip`)
      else save(await asPicture(wall, source, pictures, coloursOf(stage.current!)), `${fileName(title)}.png`)
    } catch {
      setToast({ text: t.exportFailed })
    }
  }

  const travel = (on: boolean) => {
    if (searching) closeFind()
    asBoard()
    setOpen(on ? 'time' : null)
  }

  // The bar is as wide as what is in it, and stands over the middle of what is selected.
  useEffect(() => board?.ask(), [board, arranging])

  // Keys
  useEffect(() => {
    if (!board || presenting) return
    const down = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.('input, textarea, dialog')) return
      const k = e.key.toLowerCase()
      const does = (f: () => void) => {
        e.preventDefault()
        f()
      }
      if (e.metaKey || e.ctrlKey) {
        if (k === 'k' || k === 'f') return does(() => setOpen('find'))
        if (open === 'time' || page) return
        if (k === 'a') return does(() => board.selectAll())
        if (!mayEdit) return
        if (k === 'z') return does(() => board.undo(e.shiftKey))
        if (k === 'y') return does(() => board.undo(true))
        if (k === 'd') return does(() => board.duplicate())
        return
      }
      if (e.altKey) return
      if (board.cropping) return k === 'escape' || k === 'enter' ? does(() => board.endCrop(k === 'enter')) : undefined
      if (k === 'escape') {
        if (open) return does(closeFind)
        if (board.pen) return board.setPen(false)
        if (board.selected.size || board.line) return board.select([])
        const up = store.door(wall)?.wall
        if (up) void board.visit(up)
        return
      }
      if (k === '/') return does(() => setOpen('find'))
      if (page || open === 'time') return
      const onButton = (e.target as Element).closest('button, a')
      if (k === ' ' && !onButton) {
        if (!e.repeat) spaceAt.current = Date.now()
        return does(() => board.hold(true))
      }
      if (k === 'tab' && document.activeElement === stage.current && (board.selected.size || !e.shiftKey)) {
        const [last] = board.chosen
        if (last || !board.selected.size) return does(() => board.step(e.shiftKey))
      }
      if (k === 'enter' && !onButton && board.chosen.length === 1) {
        const c = board.chosen[0]!
        return does(() => (c.type === 'wall' ? void board.visit(c.to) : board.edit(c.id)))
      }
      if (k.startsWith('arrow') && board.selected.size && mayEdit) {
        const by = e.shiftKey ? 20 : 2
        return does(() =>
          board.nudge(
            k === 'arrowleft' ? -by : k === 'arrowright' ? by : 0,
            k === 'arrowup' ? -by : k === 'arrowdown' ? by : 0,
          ),
        )
      }
      const looks: Record<string, () => void> = {
        p: () => setOpen('present'),
        ...(mayTalk && { m: () => setBeside('comments') }),
        '0': () => void board.fit(),
        '+': () => board.zoomBy(1.3),
        '=': () => board.zoomBy(1.3),
        '-': () => board.zoomBy(1 / 1.3),
      }
      const writes: Record<string, () => void> = {
        n: () => write('note'),
        l: () => write('todo'),
        ...(links.opentodo && { k: () => write('task') }),
        h: () => write('big'),
        b: () => (page && asBoard(), board.addTable()),
        d: () => board.setPen(!board.pen),
        t: () => tidy('reading'),
        c: () => tidy('colour'),
        ']': () => board.layer(true),
        '[': () => board.layer(false),
        e: () => (board.setPen(true), board.take({ rub: true })),
        backspace: remove,
        delete: remove,
      }
      const f = looks[k] ?? (mayEdit ? writes[k] : undefined)
      if (f) does(f)
    }
    const up = (e: KeyboardEvent) => {
      if (e.key !== ' ') return
      board.hold(false)
      // Held it moves the wall; pressed it shows the picture selected.
      const [c, more] = board.chosen
      const isTap = Date.now() - spaceAt.current < 300
      spaceAt.current = 0
      if (isTap && c?.type === 'image' && !more && !page) setLooking(c.id)
    }
    addEventListener('keydown', down)
    addEventListener('keyup', up)
    return () => {
      removeEventListener('keydown', down)
      removeEventListener('keyup', up)
    }
  })

  const hasLinks = !!(links.opentodo || links.read)
  const chosen = board?.chosen ?? []
  const one = chosen.length === 1 ? chosen[0] : undefined
  const mayChange = mayEdit && !(chosen.length && chosen.every((c) => c.locked))
  const trail = here ? store.trail(wall) : []
  const time = open === 'time'
  const line = board?.lineNow
  const spot = board?.lineSpot

  return (
    <div className={`shell${phone ? ' on-phone' : ''}${page ? ' as-page' : ''}${presenting ? ' presenting' : ''}`}>
      {side && (
        <Side
          store={store}
          wall={wall}
          phone={phone}
          guest={!!guest}
          onWall={(id) => void goTo(id)}
          onFind={() => setOpen('find')}
          others={others}
          onAccount={() => setOpen('account')}
          onAbout={() => setOpen('about')}
          onClose={() => setSide(false)}
        />
      )}
      <main>
        <div
          ref={stage}
          className="stage"
          tabIndex={0}
          role="application"
          aria-label={title}
          inert={page}
          onClick={(e) => {
            const tick = (e.target as Element).closest<HTMLElement>('[data-tick]')
            const card = tick?.closest<HTMLElement>('[data-id]')
            if (tick && card) board?.tick(card.dataset.id!, Number(tick.dataset.tick))
          }}
        />
        {page && here && (
          <Page
            store={store}
            pictures={pictures}
            wall={wall}
            found={foundHere}
            onWall={(id) => void goTo(id)}
            onPicture={setLooking}
            onFile={openIt}
            readonly={!mayEdit}
            invite={mayTalk && !mayEdit}
            onComment={mayTalk ? (id) => (board?.select([id]), setBeside('comments')) : undefined}
          />
        )}

        {here && !dropping && !store.cardsOf(wall).length && !board?.past && mayEdit && (
          <div className="hint">
            <p>{page ? t.emptyPhone : t.empty}</p>
            <Templates onPick={begin} />
          </div>
        )}

        <header className="top">
          <div className="float">
            <Button icon="menu" label={t.menu} aria-expanded={side} onClick={() => setSide(!side)} />
          </div>
          <nav className="float trail" aria-label={t.walls}>
            {trail.slice(0, -1).map((id) => (
              <span key={id}>
                <button type="button" onClick={() => void goTo(id)}>
                  {store.state.walls.get(id)?.title || t.untitled}
                </button>
                /
              </span>
            ))}
            <Title
              key={wall}
              fixed={!mayEdit}
              title={title}
              onName={(name) => store.edit((d) => d.wall(wall, { title: name }))}
            />
          </nav>
          <span className={`sync sync-${state.replace(' ', '-')}`} role="status" title={t.sync[state]}>
            {store.broken ? (
              t.notKept
            ) : state === 'signed out' ? (
              <button type="button" onClick={onSignIn}>
                {t.sync[state]}
              </button>
            ) : state === 'offline' ? (
              t.sync[state]
            ) : (
              <span className="only-read">{t.sync[state]}</span>
            )}
          </span>
          {crowd.length > 0 && (
            <div className="people">
              {crowd.slice(0, phone ? 3 : 6).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  style={{ backgroundColor: p.color }}
                  aria-label={t.follow(p.name)}
                  title={t.follow(p.name)}
                  aria-pressed={p.id === followed}
                  onClick={() => {
                    asBoard()
                    setFollowed(p.id === followed ? '' : p.id)
                  }}
                >
                  {initials(p.name)}
                </button>
              ))}
            </div>
          )}
          <div className="float">
            {phone && <Button icon="search" label={t.search} onClick={() => setOpen('find')} />}
            {phone && (
              <Button
                icon={page ? 'map' : 'page'}
                label={page ? t.asWall : t.asPage}
                onClick={() => (page ? asBoard() : setPage(true))}
              />
            )}
            {hasLinks && !phone && (
              <Button
                icon="shelf"
                label={t.shelf}
                aria-pressed={beside === 'shelf'}
                onClick={() => setBeside(beside === 'shelf' ? null : 'shelf')}
              />
            )}
            {!guest && !phone && (
              <Button icon="clock" label={t.history} aria-pressed={time} onClick={() => travel(!time)} />
            )}
            {mayTalk && (
              <Button
                icon="comment"
                label={t.comments}
                aria-pressed={beside === 'comments'}
                onClick={() => setBeside(beside === 'comments' ? null : 'comments')}
              >
                {waits || null}
              </Button>
            )}
            <Button
              icon="export"
              label={t.share}
              aria-expanded={open === 'export'}
              onClick={() => setOpen(open === 'export' ? null : 'export')}
            />
          </div>
          {open === 'export' && (
            <div className="float menu" onClick={(e) => e.stopPropagation()}>
              {!guest && !session.demo && <Share key={wall} wall={wall} />}
              <Button
                icon="screen"
                onClick={() => {
                  asBoard()
                  setBeside(null)
                  setSide(false)
                  setOpen('present')
                }}
              >
                {t.present}
              </Button>
              {hasLinks && phone && (
                <Button icon="shelf" onClick={() => (setOpen(null), setBeside('shelf'))}>
                  {t.shelf}
                </Button>
              )}
              {!guest && phone && (
                <Button icon="clock" onClick={() => travel(true)}>
                  {t.history}
                </Button>
              )}
              <Button icon="image" onClick={() => void takeOut('picture')}>
                {t.exportPicture}
              </Button>
              <Button icon="page" onClick={() => void takeOut('canvas')}>
                {t.exportCanvas}
              </Button>
            </div>
          )}
        </header>

        {board && !page && !presenting && (mayEdit || mayTalk) && (
          <div ref={bar} className="float bar" role="toolbar" aria-label={t.edit}>
            {board.cropping ? (
              <>
                <Button main onClick={() => board.endCrop(true)}>
                  {t.done}
                </Button>
                <Button onClick={() => board.cropping!.whole()}>{t.wholePicture}</Button>
                <Button onClick={() => board.endCrop(false)}>{t.cancel}</Button>
              </>
            ) : board.isNoted ? (
              <Marks />
            ) : arranging && arranging === chosen.map((c) => c.id).join() ? (
              <>
                <Button icon="back" label={t.before} onClick={() => setArranging('')} />
                <Button icon="front" label={t.layers.front} onClick={() => board.layer(true)} />
                <Button icon="behind" label={t.layers.behind} onClick={() => board.layer(false)} />
                <Button icon="lock" label={t.lock} onClick={() => (setArranging(''), board.lock())} />
                {ALIGNS.slice(0, chosen.length > 2 ? 8 : chosen.length > 1 ? 6 : 0).map((how) => (
                  <Button key={how} icon={how} label={t.aligns[how]} onClick={() => board.align(how)} />
                ))}
              </>
            ) : (
              <>
                {mayTalk && one && (
                  <Button icon="comment" label={mayEdit ? t.comment : undefined} onClick={() => setBeside('comments')}>
                    {mayEdit ? null : t.comment}
                  </Button>
                )}
                {mayChange &&
                  one?.type === 'note' &&
                  Object.entries(t.papers).map(([name, label]) => (
                    <button
                      key={name}
                      type="button"
                      className={`dot paper-${name || 'white'}`}
                      aria-label={label}
                      title={label}
                      aria-pressed={one.color === name}
                      onClick={() => board.paper(name)}
                    />
                  ))}
                {mayChange &&
                  chosen.length > 0 &&
                  chosen.every((c) => c.type === 'ink') &&
                  INKS.map((ink) => (
                    <button
                      key={ink}
                      type="button"
                      className={`dot ink ink-${ink}`}
                      aria-label={t.inks[ink]}
                      title={t.inks[ink]}
                      aria-pressed={chosen.every((c) => c.color === ink)}
                      onClick={() => board.ink(ink)}
                    />
                  ))}
                {mayChange && one?.type === 'note' && links.opentodo && tasksIn(one.text).tasks.length > 0 && (
                  <Button icon="task" onClick={() => board.makeTasks()}>
                    {t.makeTasks}
                  </Button>
                )}
                {one?.type === 'image' && (
                  <>
                    <Button icon="look" label={t.look} onClick={() => setLooking(one.id)} />
                    {mayChange && <Button icon="crop" label={t.crop} onClick={() => board.crop()} />}
                    {mayChange && <Button icon="caption" label={t.caption} onClick={() => board.edit(one.id)} />}
                  </>
                )}
                {one?.type === 'image' && one.colors.length > 0 && (
                  <>
                    {mayChange && (
                      <Button icon="drop" onClick={() => board.palette()}>
                        {t.takeColours}
                      </Button>
                    )}
                    <Button icon="search" onClick={() => similar(one)}>
                      {t.similar}
                    </Button>
                  </>
                )}
                {one?.type === 'image' && /^https?:/.test(one.url) && (
                  <Button
                    icon="open"
                    label={t.openPage}
                    onClick={() => window.open(one.url, '_blank', 'noopener,noreferrer')}
                  />
                )}
                {one?.type === 'file' && (
                  <>
                    <Button icon="open" onClick={() => openIt(one)}>
                      {about(one).film ? t.playFile : t.openFile}
                    </Button>
                    {about(one).plays && (
                      <Button icon="save" label={t.download} onClick={() => openFile(one, pictures, true)} />
                    )}
                  </>
                )}
                {one?.type === 'table' && (
                  <Button
                    icon="save"
                    label={t.download}
                    onClick={() => save(new Blob([asCsv(one.text)], { type: 'text/csv' }), `${fileName(title)}.csv`)}
                  />
                )}
                {one?.type === 'wall' && (
                  <Button icon="open" onClick={() => void board.visit(one.to)}>
                    {t.enter}
                  </Button>
                )}
                {mayChange && (chosen.length > 1 || one?.type === 'zone') && (
                  <>
                    <Button icon="tidy" onClick={() => tidy('reading')}>
                      {t.tidy}
                    </Button>
                    <Button icon="drop" onClick={() => tidy('colour')}>
                      {t.byColour}
                    </Button>
                  </>
                )}
                {mayChange && one?.type === 'zone' && (
                  <Button icon="column" aria-pressed={isColumn(one)} onClick={() => board.turnColumn()}>
                    {t.column}
                  </Button>
                )}
                {mayChange && chosen.length > 1 && (
                  <Button icon="column" onClick={() => board.addColumn(t.column)}>
                    {t.column}
                  </Button>
                )}
                {mayChange && chosen.length > 1 && (
                  <Button icon="zone" onClick={() => board.addZone(t.zoneTitle)}>
                    {t.group}
                  </Button>
                )}
                {mayChange && one && one.type !== 'ink' && one.type !== 'palette' && one.type !== 'image' && (
                  <Button icon="pen" label={t.edit} onClick={() => board.edit(one.id)} />
                )}
                {mayChange && <Button icon="copy" label={t.duplicate} onClick={() => board.duplicate()} />}
                {mayChange && (
                  <Button
                    icon="arrange"
                    label={t.arrange}
                    onClick={() => setArranging(chosen.map((c) => c.id).join())}
                  />
                )}
                {mayEdit && !mayChange && (
                  <Button icon="lock" onClick={() => board.lock()}>
                    {t.unlock}
                  </Button>
                )}
                {mayChange && <Button icon="trash" label={t.delete} onClick={remove} />}
              </>
            )}
          </div>
        )}
        {line && spot && !page && mayEdit && (
          <div className="float line-bar" style={{ left: spot.x, top: spot.y }}>
            <input
              key={line.id}
              defaultValue={line.text}
              placeholder={t.lineName}
              aria-label={t.lineName}
              maxLength={200}
              onBlur={(e) => store.edit((d) => d.line(line.id, { text: e.target.value.trim() }))}
              onKeyDown={(e) =>
                (e.key === 'Enter' || e.key === 'Escape') && (board!.select([]), stage.current?.focus())
              }
            />
            <Button icon="trash" label={t.delete} onClick={remove} />
          </div>
        )}

        {board?.pen && !time && !presenting && mayEdit && (
          <div className="float tools pens" role="toolbar" aria-label={t.draw}>
            {INKS.map((ink) => (
              <button
                key={ink}
                type="button"
                className={`dot ink ink-${ink}`}
                aria-label={t.inks[ink]}
                title={t.inks[ink]}
                aria-pressed={!board.tool.rub && board.tool.color === ink}
                onClick={() => board.take({ color: ink })}
              />
            ))}
            <hr />
            {(['fine', '', 'broad'] as const).map((stroke, i) => (
              <Button
                key={stroke}
                icon="line"
                label={t.strokes[stroke]}
                style={{ '--wide': `${[1.5, 3, 6][i]}px` } as React.CSSProperties}
                aria-pressed={!board.tool.rub && board.tool.stroke === stroke}
                onClick={() => board.take({ stroke })}
              />
            ))}
            <Button
              icon="marker"
              label={t.strokes.marker}
              aria-pressed={!board.tool.rub && board.tool.stroke === 'marker'}
              onClick={() => board.take({ stroke: 'marker' })}
            />
            <Button
              icon="rubber"
              label={t.rubber}
              aria-pressed={board.tool.rub}
              onClick={() => board.take({ rub: true })}
            />
            <hr />
            <Button icon="undo" label={t.undo} disabled={!store.canUndo} onClick={() => board.undo()} />
            <Button main icon="check" onClick={() => board.setPen(false)}>
              {t.done}
            </Button>
          </div>
        )}
        {!board?.pen && !time && !presenting && mayEdit && (
          <div className="float tools" role="toolbar" aria-label={t.add}>
            <Button icon="note" onClick={() => write('note')}>
              {t.note}
            </Button>
            <Button icon="image" onClick={() => files.current?.click()}>
              {t.image}
            </Button>
            <Button icon="list" onClick={() => write('todo')}>
              {t.todo}
            </Button>
            {links.opentodo && !page && (
              <Button icon="task" onClick={() => write('task')}>
                {t.task}
              </Button>
            )}
            {!page && (
              <>
                <Button icon="wall" onClick={() => board?.addWall(t.newWall)}>
                  {t.wall}
                </Button>
                <Button icon="column" onClick={() => board?.addColumn(t.column)}>
                  {t.column}
                </Button>
                <Button icon="zone" label={t.zone} onClick={() => board?.addZone(t.zoneTitle)} />
                {!phone && <Button icon="table" label={t.table} onClick={() => board?.addTable()} />}
                {!phone && <Button icon="heading" label={t.headline} onClick={() => write('big')} />}
                <Button icon="pen" label={t.draw} aria-pressed={board?.pen} onClick={() => board?.setPen(!board.pen)} />
                <hr />
                <Button icon="tidy" label={t.tidy} onClick={() => tidy('reading')} />
              </>
            )}
            <Button icon="undo" label={t.undo} disabled={!store.canUndo} onClick={() => board?.undo()} />
            {!phone && (
              <Button icon="redo" label={t.redo} disabled={!store.canRedo} onClick={() => board?.undo(true)} />
            )}
          </div>
        )}
        {!page && !phone && !time && !presenting && board && <Zoom board={board} />}

        {open === 'find' && (
          <div className="float find" role="dialog" aria-label={t.search}>
            <input
              autoFocus
              type="search"
              value={query}
              placeholder={t.searchHint}
              aria-label={t.searchHint}
              autoComplete="off"
              enterKeyHint="search"
              onChange={(e) => {
                setQuery(e.target.value)
                setColor(undefined)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') closeFind()
                if (e.key === 'Enter' && found[0]) void goTo(found[0].wall, found[0].card.id)
              }}
            />
            <Button icon="close" label={t.close} onClick={closeFind} />
            <div className="dots">
              {DOTS.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-label={t.color(d)}
                  aria-pressed={d === (color ?? colourNamed(query))}
                  style={{ backgroundColor: d }}
                  onClick={() => (setColor(color === d ? undefined : d), setQuery(''))}
                />
              ))}
            </div>
            {searching && (
              <ul>
                {found.slice(0, 40).map(({ card, wall: w, text }) => (
                  <li key={card.id}>
                    <button type="button" onClick={() => void goTo(w, card.id)}>
                      {card.type === 'image' ? (
                        <img src={pictures.url(card.picture, true)} alt="" loading="lazy" />
                      ) : (
                        <Icon
                          name={
                            card.type === 'wall'
                              ? 'wall'
                              : card.type === 'zone'
                                ? 'zone'
                                : card.type === 'palette'
                                  ? 'drop'
                                  : card.type === 'task'
                                    ? 'task'
                                    : 'note'
                          }
                        />
                      )}
                      <span>
                        {text.replace(/(^|\n)(# |- |\[.\] )/g, ' ').trim() ||
                          (card.type === 'palette' ? t.palette : t.picture)}
                      </span>
                      <small>{store.state.walls.get(w)?.title}</small>
                    </button>
                  </li>
                ))}
                {!found.length && <li className="nothing">{t.nothing}</li>}
              </ul>
            )}
          </div>
        )}
        {time && board && (
          <Time
            key={wall}
            board={board}
            store={store}
            wall={wall}
            onClose={() => setOpen(null)}
            onBack={() => setToast({ text: t.wentBack, undo: true })}
          />
        )}
        {looking && here && (
          <Look
            cards={partsOf(board?.source.cards(wall) ?? store.cardsOf(wall))
              .flatMap((p) => p.blocks.flat())
              .filter((c) => c.type === 'image' && c.picture)}
            first={looking}
            pictures={pictures}
            from={(id) => {
              if (!page) return board?.onScreen(id) ?? null
              const r = document.querySelector(`.page [data-picture="${id}"]`)?.getBoundingClientRect()
              return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null
            }}
            onClose={(id) => {
              setLooking(null)
              if (!page && id !== looking) board?.show(id)
              stage.current?.focus()
            }}
          />
        )}
        {playing && <Player card={playing} pictures={pictures} onClose={() => setPlaying(null)} />}
        {incoming && here && (
          <AddTo
            store={store}
            incoming={incoming.what}
            first={incoming.first}
            onAdd={(to) => void takeIn(incoming.what, to)}
            onClose={() => setIncoming(null)}
          />
        )}
        {presenting && board && here && (
          <Present key={wall} board={board} store={store} wall={wall} onClose={() => setOpen(null)} />
        )}
        {!presenting && leader ? (
          <button type="button" className="toast leading" onClick={() => setFollowed('')}>
            {t.following(leader.name)}
            <Icon name="close" />
          </button>
        ) : (
          !presenting &&
          crowd
            .filter((p) => p.presenting)
            .slice(0, 1)
            .map((p) => (
              <button
                key={p.id}
                type="button"
                className="toast leading"
                onClick={() => {
                  asBoard()
                  setFollowed(p.id)
                }}
              >
                {t.presents(p.name)}
                <b>{t.followNow}</b>
              </button>
            ))
        )}
        {welcome && !incoming && (
          <Welcome
            onClose={() => {
              setWelcome(false)
              // Without a network it is shown once more: nothing else depends on it.
              void api.welcomed().catch(() => {})
              void db.setAbout('me', { ...session.me, welcome: false })
            }}
          />
        )}
        {open === 'about' && <About version={session.version} onClose={() => setOpen(null)} />}
        {open === 'account' && (
          <Account
            me={session.me}
            version={session.version}
            demo={session.demo}
            links={links}
            onLinks={connected}
            unsent={async () => (await db.outbox(1)).length > 0 || (await db.pictures()).length > 0}
            onOut={onOut}
            onClose={() => setOpen(null)}
          />
        )}
        {toast && (
          <div className="toast" role="status">
            {toast.text}
            {toast.undo && (
              <button type="button" onClick={() => (board?.undo(), setToast(null))}>
                {t.undo}
              </button>
            )}
          </div>
        )}
        {dropping && <div className="dropping">{t.drop}</div>}
        <input
          ref={files}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const list = [...(e.target.files ?? [])]
            e.target.value = ''
            void addFiles(list, end())
          }}
        />
      </main>
      {beside === 'comments' && mayTalk && !time && !presenting && here && (
        <Comments
          store={store}
          wall={wall}
          card={one}
          me={session.me.name}
          guest={!!guest}
          phone={phone}
          onCard={(id) => {
            if (phone) setBeside(null)
            void goTo(wall, id)
          }}
          onClose={() => setBeside(null)}
        />
      )}
      {beside === 'shelf' && hasLinks && !time && !presenting && (
        <Shelf
          links={links}
          phone={phone}
          onAdd={(card) => {
            board?.add([card], end())
            if (phone) setBeside(null)
          }}
          onClose={() => setBeside(null)}
        />
      )}
    </div>
  )
}

/** The name of the wall, which a click changes. */
function Title({ title, fixed, onName }: { title: string; fixed: boolean; onName: (name: string) => void }) {
  const [editing, setEditing] = useState(false)
  if (!editing)
    return (
      <button type="button" className="name" aria-current="page" onClick={() => !fixed && setEditing(true)}>
        {title}
      </button>
    )
  return (
    <input
      autoFocus
      className="name"
      defaultValue={title}
      aria-label={t.lineName}
      maxLength={200}
      onFocus={(e) => e.target.select()}
      onBlur={(e) => {
        if (e.target.value.trim()) onName(e.target.value.trim())
        setEditing(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') setEditing(false)
      }}
    />
  )
}

/** Its number changes with every frame of a zoom, so it is drawn apart. */
function Zoom({ board }: { board: Board }) {
  const [zoom, setZoom] = useState(board.cam.z)
  useEffect(() => {
    board.onZoom = setZoom
    return () => {
      board.onZoom = () => {}
    }
  }, [board])
  return (
    <div className="float zoom">
      <Button icon="minus" label={t.zoomOut} onClick={() => board.zoomBy(1 / 1.3)} />
      <button
        type="button"
        className="button"
        aria-label={t.wholeWall}
        title={t.wholeWall}
        onClick={() => void board.fit()}
      >
        {Math.round(zoom * 100)}%
      </button>
      <Button icon="plus" label={t.zoomIn} onClick={() => board.zoomBy(1.3)} />
    </div>
  )
}
