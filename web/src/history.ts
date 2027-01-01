import { api } from './api'
import type { Source } from './board/paint'
import { timeOf } from './data/clock'
import { State, type Change } from './data/model'
import { byWall, type Store } from './data/store'
import { badgeOf } from './ui/badge'
import type { Words } from './i18n'

/** One thing someone did to a wall. */
export interface Moment {
  at: number
  changes: Change[]
}

export async function historyOf(wall: string): Promise<Moment[]> {
  const all: Change[] = []
  for (let after = 0, more = true; more;) {
    const page = await api.history(wall, after)
    all.push(...page.changes)
    after = page.changes.at(-1)?.seq ?? after
    more = page.more
  }
  return moments(all)
}

/** The changes, a step at a time, in the order they were made: what a device did without a network arrives later. */
export function moments(changes: Change[]): Moment[] {
  const steps = new Map<string, Change[]>()
  for (const c of [...changes].sort((a, b) => (a.at < b.at ? -1 : 1))) {
    const step = steps.get(c.step)
    if (step) step.push(c)
    else steps.set(c.step, [c])
  }
  // A note left empty was made and taken away in one step: nobody saw it.
  return [...steps.values()]
    .filter((list) => !isNothing(list))
    .map((list) => ({ at: timeOf(list[0]!.at), changes: list }))
}

const isNothing = (list: Change[]) => {
  const goneIn = (entity: string, value: boolean) =>
    list.some((c) => c.entity === entity && c.field === 'gone' && c.value === value)
  return list.every((c) => goneIn(c.entity, false) && goneIn(c.entity, true))
}

/** The walls as they were after the moment n. */
export function stateAt(all: Moment[], n: number): State {
  const state = new State()
  for (const m of all.slice(0, n + 1)) for (const c of m.changes) state.apply(c)
  return state
}

export function sourceAt(state: State, store: Store): Source {
  const now = byWall(state)
  return {
    badge: (id) => badgeOf(state.walls.get(id) ?? store.state.walls.get(id)),
    title: (id) => state.walls.get(id)?.title ?? store.state.walls.get(id)?.title ?? '',
    cards: (id) => now.cards.get(id) ?? store.cardsOf(id),
    lines: (id) => now.lines.get(id) ?? [],
  }
}

export function describe({ changes }: Moment, words: Words): string {
  const s = words.steps
  const of = (kind: string, test: (c: Change) => boolean) =>
    new Set(changes.filter((c) => c.kind === kind && test(c)).map((c) => c.entity)).size
  const added = of('card', (c) => c.field === 'gone' && c.value === false)
  if (added) return s.added(added)
  const removed = of('card', (c) => c.field === 'gone' && c.value === true)
  if (removed) return s.removed(removed)
  if (of('line', (c) => c.field === 'gone' && c.value === true)) return s.unlinked
  if (of('line', () => true)) return s.linked
  if (of('card', (c) => c.field === 'done')) return s.ticked
  if (of('card', (c) => c.field === 'text')) return s.written
  const moved = of('card', (c) => c.field === 'x' || c.field === 'y')
  if (moved) return s.moved(moved)
  return of('wall', () => true) ? s.titled : s.changed
}

/** Makes a wall as it was then, as one step that can be undone. */
export function goBack(store: Store, wall: string, then: State) {
  const was = byWall(then)
  const cards = new Map((was.cards.get(wall) ?? []).map((c) => [c.id, c]))
  const lines = new Map((was.lines.get(wall) ?? []).map((l) => [l.id, l]))
  store.edit((d) => {
    for (const { id, text, task, done, due, ...c } of cards.values()) {
      // A task is what OpenTodo says it is now: only its place on the wall goes back.
      d.card(id, c.type === 'task' ? c : { ...c, text, task, done, due })
      if (c.type === 'wall') d.wall(c.to, { gone: false })
    }
    for (const { id, ...l } of lines.values()) d.line(id, l)
    for (const c of store.cardsOf(wall))
      if (!cards.has(c.id)) d.card(c.id, then.cards.get(c.id)?.aside ? { aside: true } : { gone: true })
    for (const l of store.linesOf(wall)) if (!lines.has(l.id)) d.line(l.id, { gone: true })
  })
}
