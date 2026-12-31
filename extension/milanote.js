/** Takes the board one is looking at on Milanote to their Wall. Milanote has no way out that keeps where things are, so
 * this asks for what its own page asks for, in that page, as the person who is signed in there, and only when they press
 * the button. Nothing is changed on Milanote. */
export const boardAt = (address) => {
  const url = URL.canParse(address ?? '') ? new URL(address) : null
  const id = url?.hostname === 'app.milanote.com' && url.protocol === 'https:' && url.pathname.split('/')[1]
  return id && /^[\w-]{8,}$/.test(id) ? { id, link: url.searchParams.get('p') ?? '' } : null
}

/** Runs in Milanote's page, so it can use nothing from outside itself. */
export async function read({ id, link }) {
  const MOST = 300
  const ask = async (path) => {
    const r = await fetch(path, { headers: { Accept: 'application/json' } })
    if (!r.ok) throw new Error(`Milanote ${r.status}`)
    return r.json()
  }
  // Someone who came with a link to the board shows it.
  const token = link && (await ask(`/api/permissions/token/${encodeURIComponent(link)}?elementId=${id}`).catch(() => ({}))).token
  const elements = {}
  const comments = {}
  const asked = new Set([id])
  let waiting = [id]
  while (waiting.length) {
    const now = waiting.splice(0, 10)
    const q = new URLSearchParams({ ids: now.join(','), excludeSelf: 'false', loadAncestors: 'false', canvasOrder: 'true' })
    if (token) q.set('tokens', token)
    const said = await ask(`/api/boards?${q}`)
    Object.assign(comments, said.comments)
    for (const [key, e] of Object.entries(said.elements ?? {})) {
      const { regular, large, huge, original, thumb, width, height } = e.content?.image ?? {}
      const image = e.content?.image && { width, height, original: original ?? huge ?? large ?? regular ?? thumb }
      elements[key] = {
        elementType: e.elementType,
        location: { parentId: e.location?.parentId, section: e.location?.section, position: e.location?.position },
        content: { ...e.content, ...(image && { image }) },
      }
      if (e.elementType === 'BOARD' && e.location?.section !== 'TRASH' && !asked.has(key) && asked.size < MOST) {
        asked.add(key)
        waiting.push(key)
      }
    }
  }
  if (!elements[id]) throw new Error('Milanote did not show this board')
  return { board: id, elements, comments }
}

/** The address that hands a board to their Wall: after the #, which browsers send to no server. */
export async function addressWith(wall, board) {
  const packed = new Blob([JSON.stringify(board)]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  const bytes = new Uint8Array(await new Response(packed).arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return `${new URL('/add', wall)}#milanote=${btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`
}

/** Browsers cut or refuse an address longer than this. */
export const LONGEST = 1_900_000
