const MOST = 5000
const BIGGEST = 64 << 20

export async function inflated(bytes: Blob, most: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = bytes.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const parts: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    size += r.value.length
    if (size > most) {
      await reader.cancel()
      throw new Error('more than it said')
    }
    parts.push(r.value as Uint8Array<ArrayBuffer>)
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer())
}

/** The files in a zip, by path. */
export async function unzip(zip: Blob): Promise<Map<string, Blob>> {
  const files = new Map<string, Blob>()
  const tail = new DataView(await zip.slice(-65_558).arrayBuffer())
  let end = tail.byteLength - 22
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('not a zip')
  const count = tail.getUint16(end + 10, true)
  const [size, start] = [tail.getUint32(end + 12, true), tail.getUint32(end + 16, true)]
  const index = new DataView(await zip.slice(start, start + size).arrayBuffer())
  for (let i = 0, at = 0; i < Math.min(count, MOST) && at + 46 <= index.byteLength; i++) {
    if (index.getUint32(at, true) !== 0x02014b50) throw new Error('not a zip')
    const u16 = (n: number) => index.getUint16(at + n, true)
    const u32 = (n: number) => index.getUint32(at + n, true)
    const [flags, how, packed, whole, name, extra, note, from] = [
      u16(8),
      u16(10),
      u32(20),
      u32(24),
      u16(28),
      u16(30),
      u16(32),
      u32(42),
    ]
    const path = new TextDecoder().decode(new Uint8Array(index.buffer, at + 46, name)).replaceAll('\\', '/')
    at += 46 + name + extra + note
    const hidden = path.endsWith('/') || path.split('/').some((p) => p.startsWith('.') || p === '__MACOSX')
    if (hidden || flags & 1 || whole > BIGGEST || (how !== 0 && how !== 8)) continue
    const head = new DataView(await zip.slice(from, from + 30).arrayBuffer())
    const body = from + 30 + head.getUint16(26, true) + head.getUint16(28, true)
    const bytes = zip.slice(body, body + packed)
    files.set(path, how === 0 ? bytes : new Blob([await inflated(bytes, BIGGEST)]))
  }
  return files
}
