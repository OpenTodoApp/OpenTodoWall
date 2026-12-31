import type { Pictures } from '../data/pictures'
import { fetched, fetchedFile } from '../incoming'
import { filesIn, isWeb, picturesIn, type Had, type Plan } from './plan'

/** Takes the pictures and files of a plan in, a few at a time: those it has, and those at an address through the server.
 * What cannot be had is not in the answer. */
export async function had(plan: Plan, pictures: Pictures, most: number, onOne: (n: number, of: number) => void) {
  const found: Had = { pictures: new Map(), files: new Map() }
  const waiting = [
    ...picturesIn(plan).map((name) => async () => {
      const file = plan.files.get(name) ?? (isWeb(name) ? await fetched(name) : null)
      if (file && file.size <= most) found.pictures.set(name, await pictures.add(file))
    }),
    ...[...filesIn(plan)].map(([name, called]) => async () => {
      const file = plan.files.get(name) ?? (isWeb(name) ? await fetchedFile(name) : null)
      const own = isWeb(name) ? decodeURIComponent(new URL(name).pathname) : name
      const title = /\.\w{1,8}$/.test(called) ? called : own.split('/').at(-1)!
      if (file && file.size <= most) found.files.set(name, await pictures.addFile(new File([file], title)))
    }),
  ]
  const all = waiting.length
  let n = 0
  const work = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      onOne(++n, all)
      await next().catch(() => {}) // its card says where it is (plan.ts)
    }
  }
  await Promise.all([work(), work(), work(), work()])
  return { found, missing: all - found.pictures.size - found.files.size }
}
