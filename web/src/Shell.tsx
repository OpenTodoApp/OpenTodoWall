import { flushSync } from 'react-dom'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Look } from './Look'
import { AddTo } from './AddTo'
import { api, type Links, type OtherApp } from './api'
import type { Session } from './App'
import { Board } from './board/Board'
import { rectOf, type Point } from './board/geometry'
import { tasksIn } from './board/text'
import { coloursOf } from './board/paint'
import type { Card } from './data/model'
import { isBoard, planOf } from './bring/files'
import { INKS } from './board/ink'
import { ALIGNS } from './board/arrange'
import { fromHTML } from './board/inline'
import { CLIP, clipIn, wordsOut } from './board/clip'
import { Marks, MOD } from './ui/Marks'
import { isColumn } from './board/columns'
import { asCsv, naturalWidth, pastedTable } from './board/table'
import { had } from './bring/pictures'
import { countOf, fill, put, type Plan, type PlannedWall } from './bring/plan'
import { about, MB } from './data/files'
import { TooHeavy } from './data/pictures'
import { asCanvas, asPages, asPdf, asPicture, fileName, save } from './export'
import type { Store } from './data/store'
import { Find, isOn, type Command } from './Find'
import { Menu, Sheet } from './Menu'
import { Home } from './Home'
import { find, type Found } from './find'
import { t } from './i18n'
import { fetched, takeIncoming, type Incoming } from './incoming'
import { canShow, nameOf, showPages } from './links'
import { Comments } from './Comments'
import { crowdOf, initials, Presence, type Crowd } from './people'
import { Present } from './Present'
import { openFile, Player } from './Player'
import { Templates } from './Templates'
import { Share } from './Share'
import { Page } from './Page'
import { partsOf } from './parts'
import { Shelf, SHELF } from './Shelf'
import { Side } from './Side'
import { selection } from './spoken'
import { inTheme } from './theme'
import { Tray, TRAY } from './Tray'
import { Time } from './Time'
import { ICONS, groups, SETTINGS, Settings, type SectionId } from './settings/Settings'
import { Welcome } from './Welcome'
import { WallMenu } from './WallMenu'
import { badgeOf } from './ui/badge'
import { Badge, Button, Icon } from './ui/ui'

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
const ALL = '/walls'
/** What the address puts over the wall: all the walls, the settings, or one section of them. */
const overInAddress = () => /^\/(?:walls|settings(?:\/\w+)?)$/.exec(location.pathname)?.[0] ?? ''
const wallInAddress = () => /^\/(?:w|g\/[\w-]+)\/([\w-]+)$/.exec(location.pathname)?.[1]

const inWords = (store: Store, ids: string[]) =>
  wordsOut(
    ids.flatMap((id) => store.state.cards.get(id) ?? []),
    (id) => store.state.walls.get(id)?.title ?? '',
  )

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
  const [chooser, setChooser] = useState<HTMLInputElement | null>(null)
  const [board, setBoard] = useState<Board | null>(null)
  const [, setTick] = useState(0)
  const [wall, setWall] = useState('')
  const [page, setPage] = useState(phone)
  /** The address of what is shown over the wall that is open. */
  const [over, setOver] = useState(guest ? '' : overInAddress())
  const overNow = useRef(over)
  useEffect(() => void (overNow.current = over), [over])
  const home = over === ALL
  const settings = over.startsWith(SETTINGS)
  const [me, setMe] = useState(session.me)
  const [side, setSide] = useState(!phone && !guest)
  const [open, setOpen] = useState<'find' | 'time' | 'export' | 'present' | 'send' | 'wall' | 'more' | null>(null)
  const [state, setState] = useState(sync.state)
  /** The picture seen large. */
  const [looking, setLooking] = useState<string | null>(null)
  const spaceAt = useRef(0)
  /** Which way the Tab key goes, while it does, and whether it goes past the wall: after Escape. */
  const tabbed = useRef<'on' | 'back' | null>(null)
  const passing = useRef(false)
  /** The cards whose bar shows how to arrange them. */
  const [arranging, setArranging] = useState('')
  const [welcome, setWelcome] = useState(!guest && !session.demo && !!session.me.welcome)
  const [dropping, setDropping] = useState(false)
  const [incoming, setIncoming] = useState<{ what: Incoming; first: string } | null>(null)
  const [links, setLinks] = useState<Links>({})
  const [others, setOthers] = useState<OtherApp[]>([])
  const [beside, setBeside] = useState<'shelf' | 'comments' | 'tray' | null>(null)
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
    b.guest = !!guest
    b.onMenu = (at, free) => setPointed({ at, free })
    b.onSent = (n, to) => setToast({ text: t.sentTo(n, store.state.walls.get(to)?.title || t.untitled), undo: true })
    b.onChange = () => setTick((n) => n + 1)
    b.onWall = (id) => {
      setWall(id)
      if (!guest) void db.setAbout('wall', id)
      if (!overNow.current && wallInAddress() !== id)
        history.pushState(null, '', guest ? `/g/${guest.id}/${id}${location.hash}` : `/w/${id}`)
    }
    b.isBeside = (e) => !!document.elementFromPoint(e.clientX, e.clientY)?.closest('.tray')
    b.onOpen = (c) => opens.current(c)
    b.onPicture = (c) => setLooking(c.id)
    setBoard(b)
    // For scripts/e2e, which looks at what is on the wall.
    if ('wallTest' in window) Object.assign(window, { board: b, store })
    return () => b.destroy()
  }, [store, pictures, db, guest, mayEdit])
  useEffect(() => {
    if (board) board.bar = bar.current
  })

  useEffect(() => board?.sleep(page || !!over), [board, page, over])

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
      const c = [...store.state.cards.values()].find((o) => [o.file, o.picture, o.original].includes(hash))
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
  // Opened without an address, the app goes on where it was left.
  const [known, setKnown] = useState(!!guest || !!wallInAddress())
  useEffect(() => {
    if (known) return
    const go = (id?: string) => ((asked.current ??= id), setKnown(true))
    db.about<string>('wall').then(go, () => go())
  }, [db, known])
  const here = wall !== '' && store.isOpen(wall)
  useEffect(() => {
    if (!board || here || !known) return
    const id =
      asked.current && store.isOpen(asked.current)
        ? asked.current
        : guest && store.isOpen(guest.wall)
          ? guest.wall
          : tops[0]?.id
    if (id) return board.open(id)
    if (met && !guest && sync.state === 'saved') store.edit((d) => d.add('wall', { title: t.firstWall }))
  }, [board, here, known, tops, store, sync, met, guest])
  useEffect(() => {
    const back = () => {
      const id = wallInAddress()
      overNow.current = guest ? '' : overInAddress()
      setOver(overNow.current)
      if (id && store.isOpen(id)) board?.open(id)
    }
    addEventListener('popstate', back)
    return () => removeEventListener('popstate', back)
  }, [board, store, guest])
  const title = store.state.walls.get(wall)?.title || t.untitled
  useEffect(() => {
    document.title = over ? `${home ? t.walls : t.settings} · Wall` : wall ? `${title} · Wall` : 'OpenTodo Wall'
  }, [title, wall, home, over])

  // Finding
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

  /** The wall itself, there at once: what is written on it next takes the keyboard, which nothing behind a page can. */
  const asBoard = useCallback(
    () =>
      flushSync(() => {
        setPage(false)
        setSide((s) => s && !phone)
      }),
    [phone],
  )

  /** Puts a page over the wall, or takes it away. */
  const lay = (to: string, id = wall) => {
    overNow.current = to
    setOver(to)
    if (to) {
      if (phone) setSide(false)
      setBeside(null)
      setLooking(null)
      setOpen(null)
      if (location.pathname !== to) history.pushState(null, '', to)
    } else if (wallInAddress() !== id) history.pushState(null, '', `/w/${id}`)
  }
  /** Shows all the walls, or one of them, which grows out of its small picture. */
  const showHome = (on: boolean, id = wall, tile?: HTMLElement | null) => {
    if (on ? home : !over) return
    const change = () => lay(on ? ALL : '', id)
    if (settings || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches)
      return change()
    const small = () => document.querySelector<HTMLElement>('.home [aria-current] canvas')
    if (tile) tile.style.viewTransitionName = 'wall'
    const moved = document.startViewTransition(() => {
      flushSync(change)
      if (on) {
        const el = small()
        el?.scrollIntoView({ block: 'nearest' })
        if (el) el.style.viewTransitionName = 'wall'
      } else if (id !== wall) flushSync(() => board?.open(id))
      else void board?.fit(false)
    })
    void moved.finished.finally(() => {
      const el = small()
      if (el) el.style.viewTransitionName = ''
    })
  }
  const goTo = async (id: string, card?: string) => {
    if (phone) setSide(false)
    if (open) closeFind()
    if (over) showHome(false, id)
    if (card && store.state.cards.get(card)?.aside) {
      // It waits beside the wall.
      setBeside('tray')
      card = undefined
    }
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
      const { found, missing } = await had(plan, pictures, (n, of) =>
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
    [board, store, pictures],
  )
  const addFiles = useCallback(
    async (list: File[], at?: { x: number; y: number }, from = '', aside = false) => {
      if (board && !aside && mayEdit && !guest && list.some(isBoard)) {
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
        const isPicture = f.type.startsWith('image/')
        const heavy = (most: number) => t.tooHeavy(f.name, most / MB, session.demo)
        if (!isPicture && f.size > pictures.limits.file) {
          failed = heavy(pictures.limits.file)
          continue
        }
        try {
          if (!isPicture) {
            cards.push({ ...(await pictures.addFile(f)), url: from })
            continue
          }
          const { w, h, ...file } = await pictures.add(f, true)
          const wide = Math.round(Math.min(320, w))
          cards.push({
            type: 'image',
            ...file,
            w: wide,
            h: Math.round((h * wide) / w),
            url: from,
            text: f.name.replace(/\.\w+$/, '').replace(/^image$/, ''),
          })
        } catch (e) {
          failed = e instanceof TooHeavy ? heavy(pictures.limits.picture) : t.notOpened(f.name)
        }
      }
      setToast(failed ? { text: failed } : null)
      if (!cards.length) return
      if (aside) board.addAside(cards)
      else board.add(cards, at)
    },
    [board, pictures, mayEdit, guest, bring, session.demo],
  )
  const addText = useCallback(
    (text: string, at?: { x: number; y: number }, aside = false) => {
      text = text
        .replaceAll('\r\n', '\n')
        .replace(/^\s*\n|\s+$/g, '')
        .slice(0, 100_000)
      if (!text || !board || !mayEdit) return
      const rows = pastedTable(text)
      const alone = /^https?:\/\/\S+$/.test(text) && URL.canParse(text)
      const card: Partial<Card> = rows
        ? { type: 'table', text: rows, w: naturalWidth(rows) }
        : alone
          ? { type: 'link', url: text, text: nameOf(text), w: 300 }
          : { type: 'note', text, w: 280 }
      if (aside) board.addAside([card])
      else board.add([card], at)
    },
    [board, mayEdit],
  )
  useEffect(() => {
    if (!board) return
    const isField = (e: Event) =>
      (e.target as Element).closest?.('input, textarea, dialog') || overNow.current.startsWith(SETTINGS)
    const files = (d: DataTransfer | null) => [...(d?.files ?? [])]
    const over = (e: DragEvent) => {
      e.preventDefault()
      const isOver = !!(e.target as Element).closest?.('.tray')
      setDropping(!isOver && !e.dataTransfer?.types.includes(TRAY))
    }
    const leave = (e: DragEvent) => !e.relatedTarget && setDropping(false)
    const drop = (e: DragEvent) => {
      e.preventDefault()
      setDropping(false)
      if (isField(e)) return
      const at = board.spot(e)
      const list = files(e.dataTransfer)
      const aside = !!(e.target as Element).closest?.('.tray')
      const waiting = e.dataTransfer?.getData(TRAY)
      if (waiting) return aside ? undefined : board.putDown(waiting, at)
      const fromShelf = e.dataTransfer?.getData(SHELF)
      if (fromShelf) board.add([JSON.parse(fromShelf) as Partial<Card>], at)
      else if (list.length) void addFiles(list, at, '', aside)
      else addText(e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain') || '', at, aside)
    }
    const copiedAs = (words = '') => {
      const clip = board.clipped
      return words && clip && words.replaceAll('\r\n', '\n') === inWords(store, clip.ids) ? clip : undefined
    }
    const copies = (e: ClipboardEvent) => {
      // Words that are selected on the page of a wall are copied as anywhere.
      if (isField(e) || !e.clipboardData || board.cropping || getSelection()?.toString()) return
      const clip = board.clip(e.type === 'cut')
      if (!clip) return
      e.preventDefault()
      e.clipboardData.setData(CLIP, JSON.stringify(clip))
      e.clipboardData.setData('text/plain', inWords(store, clip.ids))
    }
    const paste = (e: ClipboardEvent) => {
      if (isField(e)) return
      // A browser may keep only the words of what was copied: here they are still known.
      const clip = clipIn(e.clipboardData?.getData(CLIP) ?? '') ?? copiedAs(e.clipboardData?.getData('text/plain'))
      if (clip && board.hasAll(clip)) return board.paste(clip)
      const list = files(e.clipboardData)
      if (list.length) void addFiles(list)
      else
        addText(fromHTML(e.clipboardData?.getData('text/html') ?? '') ?? e.clipboardData?.getData('text/plain') ?? '')
    }
    // Safari asks first whether there is something to copy when no words are selected.
    const may = (e: Event) => {
      if (!isField(e) && board.selected.size) e.preventDefault()
    }
    // And whether something can be pasted where there is no field.
    const takes = (e: Event) => {
      if (!isField(e)) e.preventDefault()
    }
    const all = {
      dragover: over,
      dragleave: leave,
      drop,
      paste,
      copy: copies,
      cut: copies,
      beforecopy: may,
      beforecut: may,
      beforepaste: takes,
    }
    for (const [name, f] of Object.entries(all)) addEventListener(name, f as EventListener)
    return () => {
      for (const [name, f] of Object.entries(all)) removeEventListener(name, f as EventListener)
    }
  }, [board, store, addFiles, addText])

  /** From the menu: what was copied here is known, the rest is asked of the system. */
  const pasteHere = async () => {
    if (!board) return
    const at = board.aim
    const clip = board.clipped
    const words = await navigator.clipboard?.readText().catch(() => undefined)
    const isOurs = clip && board.hasAll(clip) && (words === undefined || words === inWords(store, clip.ids))
    if (isOurs) board.paste(clip, at)
    else if (words) addText(words, at)
  }

  // Doing
  const remove = () => {
    const n = board?.remove()
    stage.current?.focus()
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
  /** The links selected show their pages' pictures, or only their names again. */
  const showLinks = async () => {
    const links = board!.chosen.filter((c) => !c.locked && canShow(c))
    if (links.every((c) => c.picture))
      return store.edit((d) => links.forEach((c) => d.card(c.id, { picture: '', colors: [] })))
    setToast({ text: t.asksPage, stays: true })
    const none = await showPages(
      store,
      pictures,
      links.filter((c) => !c.picture),
    )
    setToast(none ? { text: t.noPage(none) } : null)
  }
  const addWall = () => {
    let id = ''
    store.edit((d) => (id = d.add('wall', { title: t.newWall })))
    void goTo(id)
  }
  /** A wall like another; from a template, it has its name. */
  const copyWall = (from: string) => {
    const it = store.state.walls.get(from)
    let id = ''
    store.edit((d) => (id = store.copyWall(d, from, it?.template ? it.title : t.copyOf(it?.title || t.untitled))))
    void goTo(id)
  }
  const saveTemplate = (from: string) => {
    store.edit((d) => d.wall(store.copyWall(d, from), { template: true }))
    setToast({ text: t.savedTemplate, undo: true })
  }
  const removeWall = (id: string) => {
    store.edit((d) => d.wall(id, { gone: true }))
    setToast({ text: t.removed(1), undo: true })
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
  const beginFrom = (from: string) => {
    const { title: name, icon, color } = store.state.walls.get(from)!
    store.edit((d) => {
      if (!guest && [t.newWall, t.untitled].includes(title))
        d.wall(wall, { title: name, ...(icon && { icon }), ...(color && { color }) })
      store.copyOnto(d, from, wall)
    })
    if (!page) void board?.visit(wall)
  }
  const takeOut = async (what: 'picture' | 'pdf' | 'pages' | 'canvas') => {
    setOpen(null)
    if (!board) return
    try {
      const { source } = board
      if (what === 'canvas') save(await asCanvas(wall, source, pictures), `${fileName(title)}.zip`)
      else if (what === 'pages') {
        const { blob, kind } = await asPages(wall, source, pictures)
        save(blob, `${fileName(title)}.${kind}`)
      } else if (what === 'pdf') {
        const colours = inTheme('light', () => coloursOf(stage.current!))
        save(await asPdf(wall, source, pictures, colours), `${fileName(title)}.pdf`)
      } else save(await asPicture(wall, source, pictures, coloursOf(stage.current!)), `${fileName(title)}.png`)
    } catch {
      setToast({ text: t.exportFailed })
    }
  }

  const travel = (on: boolean) => {
    if (searching) closeFind()
    asBoard()
    setOpen(on ? 'time' : null)
  }

  const hasLinks = !!(links.opentodo || links.read)
  const present = () => {
    asBoard()
    setBeside(null)
    setSide(false)
    setOpen('present')
  }

  /** Where the menu was asked for. */
  const [pointed, setPointed] = useState<{ at: Point; free?: Point } | null>(null)
  // The bar is as wide as what is in it, and stands over the middle of what is selected.
  useEffect(() => board?.ask(), [board, arranging, pointed])

  const onWall = !over && here && open !== 'time'
  const writes = onWall && mayEdit
  /** A wall of its own, and not inside another one. */
  const isTop = !guest && !!here && !store.door(wall)
  const closeMenu = () => {
    setPointed(null)
    stage.current?.focus()
  }
  /** What is done to cards selected is done on the board, not on the page. */
  const some = writes && !page && !!board?.selected.size
  const picked = some ? board!.chosen : []
  const loose = picked.some((c) => !c.locked)
  // Only the owner's server asks a page, and not in the demo.
  const showable = guest || session.demo ? [] : picked.filter((c) => !c.locked && canShow(c))
  const isShown = showable.every((c) => c.picture)
  // A key right after a press comes before this is drawn again: it asks the board.
  const free = () => !!writes && !page && !!board?.chosen.some((c) => !c.locked)
  const choose = () => chooser?.click()
  /** What the app does, and when it can: with a key, or from the menu that finds everything. */
  const commands: Command[] = [
    [writes, t.note, 'note', () => write('note'), 'n'],
    [writes, t.todo, 'list', () => write('todo'), 'l'],
    [writes && links.opentodo, t.task, 'task', () => write('task'), 'k'],
    [writes, t.headline, 'heading', () => write('big'), 'h'],
    [writes, t.image, 'image', choose],
    [writes, t.table, 'table', () => (asBoard(), board?.addTable()), 'b'],
    [writes, t.column, 'column', () => (asBoard(), board?.addColumn(t.column))],
    [writes, t.zone, 'zone', () => (asBoard(), board?.addZone(t.zoneTitle))],
    [writes, t.wall, 'wall', () => (asBoard(), board?.addWall(t.newWall))],
    [writes, t.draw, 'pen', () => (asBoard(), board?.setPen(!board.pen)), 'd'],
    [writes, t.rubber, 'rubber', () => (asBoard(), board?.setPen(true), board?.take({ rub: true })), 'e'],
    [writes && !page, t.tidy, 'tidy', () => tidy('reading'), 't'],
    [writes && !page, t.byColour, 'drop', () => tidy('colour'), 'c'],
    [!!board?.selected.size && onWall && !page, t.copy, 'copy', () => document.execCommand('copy'), MOD + 'c'],
    [loose, t.cut, 'cut', () => document.execCommand('cut'), MOD + 'x'],
    [writes, t.paste, 'paste', () => void pasteHere(), MOD + 'v'],
    [loose, t.sendTo, 'into', () => setOpen('send')],
    [loose && !guest, t.aside, 'tray', () => (board!.aside(), setBeside('tray'))],
    [loose, t.duplicate, 'double', () => board!.duplicate(), MOD + 'd'],
    [free, t.layers.front, 'front', () => board!.layer(true), ']'],
    [free, t.layers.behind, 'behind', () => board!.layer(false), '['],
    [showable.length > 0, isShown ? t.hidePage : t.showPage, 'image', () => void showLinks()],
    [some, loose ? t.lock : t.unlock, 'lock', () => board!.lock()],
    ...ALIGNS.slice(0, picked.length > 2 ? 8 : picked.length > 1 ? 6 : 0).map((how): Command => [
      loose,
      t.aligns[how],
      how,
      () => board!.align(how),
    ]),
    [() => free() || (writes && !page && !!board?.line), t.delete, 'trash', remove, 'delete'],
    [writes && !page, t.selectAll, 'zone', () => board?.selectAll(), MOD + 'a'],
    [writes && store.canUndo, t.undo, 'undo', () => (setToast(null), board?.undo()), MOD + 'z'],
    [writes && store.canRedo, t.redo, 'redo', () => board?.undo(true)],
    [onWall && !page, t.wholeWall, 'map', () => void board?.fit(), '0'],
    [onWall && !page, t.zoomIn, 'plus', () => board?.zoomBy(1.3), '+'],
    [onWall && !page, t.zoomOut, 'minus', () => board?.zoomBy(1 / 1.3), '-'],
    [onWall, page ? t.asWall : t.asPage, page ? 'map' : 'page', () => (page ? asBoard() : setPage(true))],
    [onWall, t.present, 'screen', present, 'p'],
    [onWall && mayTalk, t.comments, 'comment', () => setBeside('comments'), 'm'],
    [writes && !guest, t.tray, 'tray', () => setBeside(beside === 'tray' ? null : 'tray'), 'u'],
    [onWall && hasLinks, t.shelf, 'shelf', () => setBeside('shelf')],
    [onWall && !guest, t.history, 'clock', () => travel(true)],
    [onWall, t.share, 'export', () => setOpen('export')],
    [onWall, t.exportPicture, 'image', () => void takeOut('picture')],
    [onWall, t.exportPdf, 'file', () => void takeOut('pdf')],
    [onWall, t.exportPages, 'page', () => void takeOut('pages')],
    [onWall, t.exportCanvas, 'save', () => void takeOut('canvas')],
    [!guest && !home && open !== 'time', t.allWalls, 'walls', () => showHome(true), 'w'],
    [!guest, t.newWall, 'plus', addWall],
    [onWall && isTop, t.copyWall, 'copy', () => copyWall(wall)],
    [onWall && isTop && store.tops().length > 1, t.deleteWall, 'trash', () => removeWall(wall)],
    [!guest, t.settings, 'settings', () => lay(SETTINGS)],
    ...[...groups(session.demo).flatMap(([, ids]) => ids), 'about' as SectionId].map((id): Command => [
      !guest,
      `${t.settings}: ${t.sections[id][0]}`,
      ICONS[id],
      () => lay(`${SETTINGS}/${id}`),
      id === 'keyboard' ? '?' : undefined,
    ]),
  ]

  const named = (...names: string[]) => commands.filter((c) => names.includes(c[1]))
  /** Does a thing where the menu was asked for. A file that is chosen comes later, and goes there too. */
  const there = (run: () => void) => {
    closeMenu()
    board!.aim = pointed?.free
    run()
    if (run !== choose) board!.aim = undefined
  }
  /** What is asked for most of a card, or of the wall, where the pointer is. */
  const menu = (): Command[][] => {
    const [one, more] = board!.chosen
    const talk: Command = [mayTalk && !!one && !more, t.comment, 'comment', () => setBeside('comments')]
    const enter: Command = [one?.type === 'wall' && !more, t.enter, 'open', () => void board!.visit(one!.to)]
    const visit: Command = [
      !!one && !more && /^https?:/.test(one.url),
      t.openPage,
      'open',
      () => window.open(one!.url, '_blank', 'noopener,noreferrer'),
    ]
    if (one)
      return [
        [enter, visit],
        named(t.cut, t.copy, t.paste, t.duplicate),
        [talk, ...named(t.showPage, t.hidePage, t.sendTo, t.aside, t.layers.front, t.layers.behind, t.lock, t.unlock)],
        named(t.delete),
      ]
    if (board!.line) return [named(t.delete)]
    return [
      named(t.paste),
      named(t.note, t.todo, t.headline, t.image, t.table, t.column, t.wall),
      named(t.tidy, t.selectAll, t.wholeWall, t.undo),
    ]
  }

  /** What a phone has no place for among its tools. */
  const rest = () => named(t.tray, t.headline, t.table, t.wall, t.column, t.zone, t.tidy)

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
        if (open === 'time' || page || over) return
        if (k === 'a') return does(() => board.selectAll())
        if (!mayEdit) return
        if (k === 'z') return does(() => board.undo(e.shiftKey))
        if (k === 'y') return does(() => board.undo(true))
        if (k === 'd') return does(() => board.duplicate())
        return
      }
      if (e.altKey) return
      const tools = (e.target as Element).closest('[role=toolbar]')
      if (tools && (e.target as Element).matches(':focus-visible')) {
        // Left and right go along the tools; Escape goes back to the card.
        const all = [...tools.querySelectorAll('button')]
        const by = k === 'arrowleft' ? -1 : k === 'arrowright' ? 1 : 0
        const i = all.indexOf(e.target as HTMLButtonElement) + by
        if (by) return does(() => all.at(i % all.length)?.focus())
        if (k === 'escape' && tools === bar.current && !arranging) return does(() => stage.current?.focus())
      }
      if (k === 'contextmenu' || (k === 'f10' && e.shiftKey)) {
        // Just after a card is selected its tools are there, but hidden until the wall puts them beside it.
        return bar.current
          ? does(() => requestAnimationFrame(() => bar.current?.querySelector('button')?.focus()))
          : undefined
      }
      if (board.cropping) return k === 'escape' || k === 'enter' ? does(() => board.endCrop(k === 'enter')) : undefined
      if (k === 'escape') {
        if (open) return does(closeFind)
        if (over) return showHome(false)
        if (board.pen) return board.setPen(false)
        if (board.selected.size || board.line) {
          passing.current = true
          return board.select([])
        }
        const up = store.door(wall)?.wall
        if (up) void board.visit(up)
        else passing.current = true
        return
      }
      if (k === '/') return does(() => setOpen('find'))
      if (!over && k === '?' && !guest) return does(() => lay(`${SETTINGS}/keyboard`))
      if (over || open === 'time') return
      const onButton = (e.target as Element).closest('button, a')
      if (k === ' ' && !onButton && !page) {
        if (!e.repeat) spaceAt.current = Date.now()
        return does(() => board.hold(true))
      }
      if (k === 'tab') {
        // Into the wall comes its first card, or the last when one comes from behind.
        tabbed.current = e.shiftKey ? 'back' : 'on'
        setTimeout(() => (tabbed.current = null))
        const isHere = !page && document.activeElement === stage.current && !passing.current
        if (isHere && (board.selected.size || !e.shiftKey) && board.step(e.shiftKey)) e.preventDefault()
        return
      }
      if (k === 'enter' && !page && !onButton && board.chosen.length === 1) {
        const c = board.chosen[0]!
        return does(() => (c.type === 'wall' ? void board.visit(c.to) : board.edit(c.id)))
      }
      if (k.startsWith('arrow') && !page && board.selected.size && mayEdit) {
        const by = e.shiftKey ? 20 : 2
        return does(() =>
          board.nudge(
            k === 'arrowleft' ? -by : k === 'arrowright' ? by : 0,
            k === 'arrowup' ? -by : k === 'arrowdown' ? by : 0,
          ),
        )
      }
      const same: Record<string, string> = { '=': '+', backspace: 'delete' }
      const command = commands.find((c) => c[4] === (same[k] ?? k) && isOn(c))
      if (command) does(command[3])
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

  const chosen = board?.chosen ?? []
  const one = chosen.length === 1 ? chosen[0] : undefined
  const heard =
    board && here && !page && !over && !board.writing
      ? selection(chosen, board.inOrder, store.linesOf(wall), (id) => store.state.walls.get(id)?.title || t.untitled)
      : ''
  const mayChange = mayEdit && !(chosen.length && chosen.every((c) => c.locked))
  const itself = store.state.walls.get(wall)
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
          home={home}
          onHome={() => (phone && setSide(false), showHome(true))}
          onNew={addWall}
          others={others}
          me={me}
          settings={settings}
          onSettings={lay}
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
          aria-describedby="wall-keys"
          inert={page || !!over}
          onFocus={(e) => {
            passing.current = false
            if (e.target === stage.current && tabbed.current && !board?.selected.size)
              board?.step(tabbed.current === 'back')
          }}
          onClick={(e) => {
            const tick = (e.target as Element).closest<HTMLElement>('[data-tick]')
            const card = tick?.closest<HTMLElement>('[data-id]')
            if (tick && card) board?.tick(card.dataset.id!, Number(tick.dataset.tick))
          }}
        />
        <p id="wall-keys" hidden>
          {t.spoken.keys}
        </p>
        <div className="only-read" role="status">
          {heard}
        </div>
        {home && board && (
          <Home
            store={store}
            source={board.source}
            pictures={pictures}
            from={wall}
            onWall={(id, tile) => showHome(false, id, tile)}
            onNew={addWall}
            onCopy={copyWall}
            onTemplate={saveTemplate}
            onDelete={removeWall}
            onMenu={() => setSide(!side)}
            onFind={() => setOpen('find')}
          />
        )}
        {page && here && !over && (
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

        {here && !over && !dropping && !store.cardsOf(wall).length && !board?.past && mayEdit && (
          <div className="hint">
            <p>{page ? t.emptyPhone : t.empty}</p>
            {board && (
              <Templates store={store} source={board.source} pictures={pictures} onOwn={beginFrom} onPick={begin} />
            )}
          </div>
        )}

        {!over && (
          <header className="top">
            <div className="float">
              <Button icon="menu" label={t.menu} aria-expanded={side} onClick={() => setSide(!side)} />
            </div>
            <div className="here">
              <nav className="float trail" aria-label={t.walls}>
                {trail.slice(0, -1).map((id) => (
                  <span key={id}>
                    <button type="button" onClick={() => void goTo(id)}>
                      {store.state.walls.get(id)?.title || t.untitled}
                    </button>
                    /
                  </span>
                ))}
                {mayEdit ? (
                  <button
                    type="button"
                    className="sign"
                    aria-label={t.ofWall}
                    aria-expanded={open === 'wall'}
                    data-tip={t.ofWall}
                    onClick={() => setOpen(open === 'wall' ? null : 'wall')}
                  >
                    <Badge of={badgeOf(itself)} />
                  </button>
                ) : (
                  <Badge of={badgeOf(itself)} />
                )}
                <Title
                  key={wall}
                  fixed={!mayEdit}
                  title={title}
                  onName={(name) => store.edit((d) => d.wall(wall, { title: name }))}
                />
              </nav>
              {open === 'wall' && itself && mayEdit && (
                <WallMenu store={store} wall={itself} guest={!!guest} onClose={closeFind}>
                  {isTop && (
                    <Button icon="copy" onClick={() => (closeFind(), copyWall(wall))}>
                      {itself.template ? t.newFrom : t.duplicate}
                    </Button>
                  )}
                  {isTop && !itself.template && (
                    <Button icon="template" onClick={() => (closeFind(), saveTemplate(wall))}>
                      {t.saveTemplate}
                    </Button>
                  )}
                  {isTop && (itself.template || store.tops().length > 1) && (
                    <Button icon="trash" onClick={() => (closeFind(), removeWall(wall))}>
                      {t.delete}
                    </Button>
                  )}
                </WallMenu>
              )}
            </div>
            <span className={`sync sync-${state.replace(' ', '-')}`} role="status" data-tip={t.sync[state]}>
              {store.broken ? (
                t.notKept
              ) : state === 'signed out' ? (
                <button type="button" onClick={onSignIn}>
                  {t.sync[state]}
                </button>
              ) : state === 'offline' || state === 'full' || state === 'no room' ? (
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
                    data-tip={t.follow(p.name)}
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
              {(phone || page) && (
                <Button
                  icon={page ? 'map' : 'page'}
                  label={page ? t.asWall : t.asPage}
                  onClick={() => (page ? asBoard() : setPage(true))}
                />
              )}
              {!guest && !phone && (
                <Button
                  icon="tray"
                  shortcut="U"
                  label={t.tray}
                  aria-pressed={beside === 'tray'}
                  onClick={() => setBeside(beside === 'tray' ? null : 'tray')}
                >
                  {store.asideOf(wall).length || null}
                </Button>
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
                  shortcut="M"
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
                <Button icon="screen" onClick={present}>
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
                <Button icon="file" onClick={() => void takeOut('pdf')}>
                  {t.exportPdf}
                </Button>
                <Button icon="page" onClick={() => void takeOut('pages')}>
                  {t.exportPages}
                </Button>
                <Button icon="save" onClick={() => void takeOut('canvas')}>
                  {t.exportCanvas}
                </Button>
              </div>
            )}
          </header>
        )}

        {board && !page && !over && !presenting && !pointed && (mayEdit || mayTalk) && (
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
                      data-tip={label}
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
                      data-tip={t.inks[ink]}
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
                {showable.length > 0 && showable.length === chosen.length && (
                  <Button
                    icon="image"
                    label={isShown ? t.hidePage : undefined}
                    aria-pressed={isShown}
                    onClick={() => void showLinks()}
                  >
                    {isShown ? null : t.showPage}
                  </Button>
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
        {line && spot && !page && !over && mayEdit && (
          <div className="float line-bar" style={{ '--x': `${spot.x}px`, top: spot.y } as React.CSSProperties}>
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
            <div role="group">
              {INKS.map((ink) => (
                <button
                  key={ink}
                  type="button"
                  className={`dot ink ink-${ink}`}
                  aria-label={t.inks[ink]}
                  data-tip={t.inks[ink]}
                  aria-pressed={line.color === ink}
                  onClick={() => board!.drawLine({ color: ink })}
                />
              ))}
              <Button
                icon="dashed"
                label={t.dashed}
                aria-pressed={line.style === 'dashed'}
                onClick={() => board!.drawLine({ style: line.style ? '' : 'dashed' })}
              />
              <Button
                icon={line.ends === 'both' ? 'both' : line.ends === 'none' ? 'none' : 'send'}
                label={t.ends[line.ends] ?? t.ends['']}
                onClick={() =>
                  board!.drawLine({ ends: line.ends === 'both' ? 'none' : line.ends === 'none' ? '' : 'both' })
                }
              />
              <Button icon="turn" label={t.turnLine} onClick={() => board!.turnLine()} />
            </div>
          </div>
        )}

        {board?.pen && !over && !time && !presenting && mayEdit && (
          <div className="float tools pens" role="toolbar" aria-label={t.draw}>
            {INKS.map((ink) => (
              <button
                key={ink}
                type="button"
                className={`dot ink ink-${ink}`}
                aria-label={t.inks[ink]}
                data-tip={t.inks[ink]}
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
            {phone && <Button icon="undo" label={t.undo} disabled={!store.canUndo} onClick={() => board.undo()} />}
            <Button main icon="check" onClick={() => board.setPen(false)}>
              {t.done}
            </Button>
          </div>
        )}
        {!board?.pen && !over && !time && !presenting && mayEdit && (
          <div className="float tools" role="toolbar" aria-label={t.add}>
            <Button icon="note" shortcut="N" onClick={() => write('note')}>
              {t.note}
            </Button>
            <Button icon="list" shortcut="L" onClick={() => write('todo')}>
              {t.todo}
            </Button>
            {links.opentodo && !page && (
              <Button icon="task" shortcut="K" onClick={() => write('task')}>
                {t.task}
              </Button>
            )}
            {!phone && !page && (
              <Button icon="heading" shortcut="H" onClick={() => write('big')}>
                {t.headline}
              </Button>
            )}
            {!phone && <hr />}
            <Button icon="image" onClick={choose}>
              {t.image}
            </Button>
            {!phone && !page && (
              <Button icon="table" shortcut="B" onClick={() => board?.addTable()}>
                {t.table}
              </Button>
            )}
            {(phone || !page) && (
              <Button icon="pen" shortcut="D" onClick={() => (asBoard(), board?.setPen(true))}>
                {t.draw}
              </Button>
            )}
            {!phone && !page && (
              <>
                <hr />
                <Button icon="wall" onClick={() => board?.addWall(t.newWall)}>
                  {t.wall}
                </Button>
                <Button icon="column" onClick={() => board?.addColumn(t.column)}>
                  {t.column}
                </Button>
                <Button icon="zone" onClick={() => board?.addZone(t.zoneTitle)}>
                  {t.zone}
                </Button>
                <hr />
                <Button icon="tidy" shortcut="T" onClick={() => tidy('reading')}>
                  {t.tidy}
                </Button>
              </>
            )}
            {phone && (
              <Button
                icon="plus"
                aria-expanded={open === 'more'}
                onClick={() => setOpen(open === 'more' ? null : 'more')}
              >
                {t.more}
              </Button>
            )}
            {(phone || page) && (
              <Button icon="undo" disabled={!store.canUndo} onClick={() => board?.undo()}>
                {t.undo}
              </Button>
            )}
          </div>
        )}
        {open === 'more' && phone && writes && (
          <>
            <div className="veil clear" onClick={closeFind} />
            <Sheet items={rest} onRun={(run) => (closeFind(), run())} />
          </>
        )}
        {!page && !over && !phone && !time && !presenting && board && (
          <Zoom board={board}>
            {mayEdit && (
              <>
                <Button icon="undo" label={t.undo} disabled={!store.canUndo} onClick={() => board.undo()} />
                <Button icon="redo" label={t.redo} disabled={!store.canRedo} onClick={() => board.undo(true)} />
                <hr />
              </>
            )}
          </Zoom>
        )}

        {open === 'find' && (
          <Find
            store={store}
            pictures={pictures}
            commands={commands}
            found={found}
            query={query}
            color={color}
            wall={home ? '' : wall}
            onQuery={(q) => (setQuery(q), setColor(undefined))}
            onColor={(c) => (setColor(c), setQuery(''))}
            onGo={(w, card) => void goTo(w, card)}
            onClose={closeFind}
          />
        )}
        {pointed && board && onWall && !page && (
          <Menu
            at={pointed.at}
            groups={menu}
            onRun={there}
            papers={loose && picked.every((c) => c.type === 'note')}
            paper={picked[0]?.color}
            onPaper={(name) => board.paper(name)}
            onClose={closeMenu}
          />
        )}
        {open === 'send' && board && (
          <Find
            store={store}
            pictures={pictures}
            commands={[]}
            found={[]}
            query={query}
            wall={wall}
            only={t.sendTo}
            onQuery={setQuery}
            onGo={(to) => {
              closeFind()
              const n = board.send(to)
              if (n) board.onSent(n, to)
            }}
            onClose={closeFind}
          />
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
              // Without a network the server is told the next time (App.tsx).
              void api.welcomed().catch(() => {})
              void db.setAbout('me', { ...me, welcome: false })
            }}
          />
        )}
        {settings && (
          <Settings
            at={over}
            me={me}
            onMe={(now) => {
              setMe(now)
              if (now.limits) pictures.limits = now.limits
              void db.setAbout('me', now)
            }}
            onRoomier={() => sync.roomier()}
            version={session.version}
            demo={session.demo}
            links={links}
            onLinks={connected}
            onSaid={(text) => setToast({ text })}
            unsent={async () => (await db.outbox(1)).length > 0 || (await db.pictures()).length > 0}
            onOut={onOut}
            onGo={lay}
            onLeave={() => showHome(false)}
            onMenu={side || phone ? undefined : () => setSide(true)}
          />
        )}
        <div role="status">
          {toast && (
            <div className="toast">
              {toast.text}
              {toast.undo && (
                <button type="button" onClick={() => (board?.undo(), setToast(null))}>
                  {t.undo}
                </button>
              )}
            </div>
          )}
        </div>
        {dropping && <div className="dropping">{t.drop}</div>}
        <input
          ref={setChooser}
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
      {beside === 'comments' && mayTalk && !over && !time && !presenting && here && (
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
      {beside === 'tray' && board && writes && !guest && !time && !presenting && (
        <Tray
          store={store}
          pictures={pictures}
          wall={wall}
          phone={phone}
          takes={board.beside}
          onText={(text) => addText(text, undefined, true)}
          onFiles={(files) => void addFiles(files, undefined, '', true)}
          onPlace={(id) => {
            board.putDown(id, end())
            if (phone) setBeside(null)
          }}
          onClose={() => setBeside(null)}
        />
      )}
      {beside === 'shelf' && hasLinks && !over && !time && !presenting && (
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
      <h1>
        <button type="button" className="name" aria-current="page" onClick={() => !fixed && setEditing(true)}>
          {title}
        </button>
      </h1>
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
function Zoom({ board, children }: { board: Board; children?: ReactNode }) {
  const [zoom, setZoom] = useState(board.cam.z)
  useEffect(() => {
    board.onZoom = setZoom
    return () => {
      board.onZoom = () => {}
    }
  }, [board])
  return (
    <div className="float zoom">
      {children}
      <Button icon="minus" label={t.zoomOut} onClick={() => board.zoomBy(1 / 1.3)} />
      <button
        type="button"
        className="button much"
        aria-label={`${Math.round(zoom * 100)}% ${t.wholeWall}`}
        data-tip={t.wholeWall}
        onClick={() => void board.fit()}
      >
        {Math.round(zoom * 100)}%
      </button>
      <Button icon="plus" label={t.zoomIn} onClick={() => board.zoomBy(1.3)} />
    </div>
  )
}
