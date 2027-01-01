/** Which lines of `a` are also in `b`, in the same order: for each line of `a`, its place in `b` or -1. */
function matches(a: string[], b: string[]): number[] {
  const at = Array<number>(a.length).fill(-1)
  let from = 0
  while (from < a.length && from < b.length && a[from] === b[from]) at[from] = from++
  let [end, last] = [a.length, b.length]
  while (end > from && last > from && a[end - 1] === b[last - 1]) at[--end] = --last
  const [n, m] = [end - from, last - from]
  if (n * m > 4_000_000) return at // nobody waits for that; the middle counts as written anew
  const long = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      long[i]![j] =
        a[from + i] === b[from + j] ? long[i + 1]![j + 1]! + 1 : Math.max(long[i + 1]![j]!, long[i]![j + 1]!)
  for (let i = 0, j = 0; i < n && j < m;)
    if (a[from + i] === b[from + j]) at[from + i++] = from + j++
    else if (long[i + 1]![j]! >= long[i]![j + 1]!) i++
    else j++
  return at
}

/** What two people made of the same words at the same time: the lines each of them changed. Where both changed the same
 * lines, both are there, so that nothing anybody wrote goes away. */
export function merge(before: string, mine: string, theirs: string): string {
  if (mine === before || mine === theirs) return theirs
  if (theirs === before) return mine
  const [o, a, b] = [before.split('\n'), mine.split('\n'), theirs.split('\n')]
  const [inA, inB] = [matches(o, a), matches(o, b)]
  const out: string[] = []
  let [i, j, k] = [0, 0, 0]
  for (;;) {
    // The next line that nobody touched
    let next = i
    while (next < o.length && (inA[next]! < 0 || inB[next]! < 0)) next++
    const [toA, toB] = next < o.length ? [inA[next]!, inB[next]!] : [a.length, b.length]
    const [was, my, their] = [o.slice(i, next), a.slice(j, toA), b.slice(k, toB)].map((l) => l.join('\n'))
    const [myLines, theirLines] = [a.slice(j, toA), b.slice(k, toB)]
    if (my === their || their === was) out.push(...myLines)
    else if (my === was) out.push(...theirLines)
    else out.push(...theirLines, ...myLines.filter((l) => !theirLines.includes(l) && !o.slice(i, next).includes(l)))
    if (next === o.length) return out.join('\n')
    out.push(o[next]!)
    ;[i, j, k] = [next + 1, toA + 1, toB + 1]
  }
}
