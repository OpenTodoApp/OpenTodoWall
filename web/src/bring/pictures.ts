import type { Added, Pictures } from '../data/pictures'
import { fetched } from '../incoming'
import { isWeb, picturesIn, type Plan } from './plan'

/** Takes the pictures of a plan in, a few at a time: the files it has, and the ones at an address through the server.
 * What cannot be had is not in the answer. */
export async function had(plan: Plan, pictures: Pictures, most: number, onOne: (n: number, of: number) => void) {
  const all = picturesIn(plan)
  const waiting = [...all]
  const found = new Map<string, Added>()
  let n = 0
  const work = async () => {
    for (let name = waiting.shift(); name; name = waiting.shift()) {
      onOne(++n, all.length)
      try {
        const file = plan.files.get(name) ?? (isWeb(name) ? await fetched(name) : null)
        if (file && file.size <= most) found.set(name, await pictures.add(file))
      } catch {
        // Its card says where it is (plan.ts)
      }
    }
  }
  await Promise.all([work(), work(), work(), work()])
  return { found, missing: all.length - found.size }
}
