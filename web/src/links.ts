import { api } from './api'
import { roomFor } from './board/room'
import type { Card } from './data/model'
import type { Pictures } from './data/pictures'
import type { Store } from './data/store'
import { fetched } from './incoming'

const hostOf = (u: URL) => u.hostname.replace(/^www\./, '')

/** What a link is called by its address alone. */
export function nameOf(url: string): string {
  const u = new URL(url)
  let last = u.pathname.split('/').filter(Boolean).at(-1) ?? ''
  try {
    last = decodeURIComponent(last)
  } catch {
    // Then as it is written
  }
  return last.replace(/\.\w{2,4}$/, '').replace(/[-_]+/g, ' ') || hostOf(u)
}

/** Whether nobody gave a link its name. */
export const isUnnamed = ({ text, url }: Card) =>
  !text || text === url || [nameOf(url), hostOf(new URL(url))].includes(text)

export const canShow = (c: Card) => c.type === 'link' && /^https?:\/\//.test(c.url) && URL.canParse(c.url)

/** Gives links the names and the pictures of their pages, in one step, and says how many pages had nothing to give. */
export async function showPages(store: Store, pictures: Pictures, cards: Card[]): Promise<number> {
  const got = await Promise.all(
    cards.map(async (c): Promise<Partial<Card> | null> => {
      try {
        const page = await api.fetchPage(c.url)
        const name = page.title && isUnnamed(c) ? { text: page.title } : {}
        try {
          if (!page.picture) return name
          const { picture, colors } = await pictures.add(await fetched(page.picture))
          return { ...name, picture, colors }
        } catch {
          return name
        }
      } catch {
        return null
      }
    }),
  )
  store.edit((d) => {
    const grown = got.flatMap((fields, i) => {
      // It may have been deleted while its page was asked.
      const c = store.state.cards.get(cards[i]!.id)
      if (!fields || !c || c.gone) return []
      d.card(c.id, fields)
      return { ...c, ...fields }
    })
    for (const wall of new Set(grown.map((c) => c.wall)))
      for (const [id, place] of roomFor(
        store.cardsOf(wall),
        grown.filter((c) => c.wall === wall && !c.aside),
      ))
        d.card(id, place)
  })
  return got.filter((g) => !g || !Object.keys(g).length).length
}
