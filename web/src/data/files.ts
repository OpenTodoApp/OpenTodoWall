import type { Card } from './model'

/** What the server takes of a file that is not a picture (internal/server/files.go). */
export const MOST = 200 << 20

type Plays = 'video' | 'audio' | 'pdf' | ''
const KINDS: Record<string, Plays> = { pdf: 'pdf' }
for (const e of ['mp4', 'm4v', 'mov', 'webm']) KINDS[e] = 'video'
for (const e of ['mp3', 'm4a', 'wav', 'ogg', 'oga', 'opus']) KINDS[e] = 'audio'

/** A file's card keeps its bytes and its kind in `size`, as "2400000 pdf": the name is the person's to change. */
export const sizeOf = (f: File) => `${f.size} ${/\.(\w{1,8})$/.exec(f.name)?.[1]?.toLowerCase() ?? ''}`.trim()

export function about(c: Card) {
  const [bytes = '0', kind = ''] = c.size.split(' ')
  const name = c.text || 'file'
  return {
    bytes: Number(bytes) || 0,
    kind,
    plays: KINDS[kind] ?? '',
    /** Shown with the sign to play it. */
    film: KINDS[kind] === 'video' || KINDS[kind] === 'audio',
    name: !kind || name.toLowerCase().endsWith(`.${kind}`) ? name : `${name}.${kind}`,
  }
}

/** The line above a file's name: "PDF, 2.4 MB". */
export function aboutLine(c: Card): string {
  const { bytes, kind } = about(c)
  const [n, unit] = bytes < 1000 ? [bytes, 'B'] : bytes < 1e6 ? [bytes / 1e3, 'KB'] : [bytes / 1e6, 'MB']
  const size = `${n < 10 && unit === 'MB' ? n.toFixed(1) : Math.round(n)} ${unit}`
  return [kind.toUpperCase(), size].filter(Boolean).join(', ')
}

/** A picture from near the beginning of a film; none when this browser cannot play it. */
export async function poster(film: Blob): Promise<Blob | null> {
  const video = document.createElement('video')
  const url = URL.createObjectURL(film)
  try {
    video.muted = true
    video.preload = 'auto'
    const comes = (event: string) =>
      new Promise((ok, no) => {
        video.addEventListener(event, ok, { once: true })
        video.addEventListener('error', no, { once: true })
        setTimeout(no, 10_000)
      })
    const loaded = comes('loadeddata')
    video.src = url
    await loaded
    const sought = comes('seeked')
    video.currentTime = Math.min(1, (video.duration || 0) / 4)
    await sought
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    if (!canvas.width) return null
    canvas.getContext('2d')!.drawImage(video, 0, 0)
    return await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85))
  } catch {
    return null
  } finally {
    video.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
}
