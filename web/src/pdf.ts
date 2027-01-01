/** A PDF, written by hand: pages of pictures, with the words over them that a reader finds and copies, and links. */
export interface PdfWords {
  text: string
  /** Where the line of the words is, its left end, and how wide they are; from the top of the page, in points. */
  x: number
  y: number
  w: number
  size: number
}
export interface PdfPage {
  w: number
  h: number
  /** JPEG files, each where it goes on the page. */
  pictures: { jpeg: Uint8Array; px: [w: number, h: number]; x: number; y: number; w: number; h: number }[]
  words: PdfWords[]
  links: { x: number; y: number; w: number; h: number; to: string | number }[]
}

/** The letters of WinAnsi from 0x80 on that are not those of Latin 1. */
const WIN = '€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ'
const winOf = (ch: string) => {
  const n = ch.charCodeAt(0)
  if ((n >= 32 && n < 127) || (n >= 160 && n < 256)) return n
  const i = ch === '\0' ? -1 : WIN.indexOf(ch)
  return i < 0 ? 0 : 128 + i
}
const hex = (n: number, digits: number) => n.toString(16).padStart(digits, '0')
const utf16 = (s: string) => Array.from({ length: s.length }, (_, i) => hex(s.charCodeAt(i), 4)).join('')
const num = (n: number) => String(Math.round(n * 100) / 100)

/** Words in the font that every reader has, when it has their letters; any others in one that only says what they are. */
function written(text: string): { font: string; hex: string } {
  const codes = Array.from(text, winOf)
  return codes.every(Boolean)
    ? { font: 'F1', hex: codes.map((n) => hex(n, 2)).join('') }
    : { font: 'F2', hex: utf16(text) }
}

/** `natural` is how wide words are in Helvetica of one point. */
export function pdf(pages: PdfPage[], title: string, natural: (text: string) => number): Blob {
  const parts: Uint8Array<ArrayBuffer>[] = []
  const at: number[] = []
  let size = 0
  const put = (bytes: Uint8Array) => {
    parts.push(bytes as Uint8Array<ArrayBuffer>)
    size += bytes.length
  }
  const say = (s: string) => put(new TextEncoder().encode(s))
  const object = (n: number, head: string, body?: Uint8Array) => {
    at[n] = size
    say(`${n} 0 obj\n`)
    if (!body) return say(`${head}\nendobj\n`)
    say(`<<${head}/Length ${body.length}>>\nstream\n`)
    put(body)
    say('\nendstream\nendobj\n')
  }
  // 1 the catalogue, 2 the pages, 3 to 7 the fonts, 8 about it, then each page with its words, pictures and links.
  let next = 9
  const first = pages.map((p) => {
    const n = next
    next += 2 + p.pictures.length + p.links.length
    return n
  })
  say('%PDF-1.7\n')
  put(new Uint8Array([37, 226, 227, 207, 211, 10]))
  object(1, '<</Type/Catalog/Pages 2 0 R>>')
  object(2, `<</Type/Pages/Count ${pages.length}/Kids[${first.map((n) => `${n} 0 R`).join(' ')}]>>`)
  object(3, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>')
  object(4, '<</Type/Font/Subtype/Type0/BaseFont/Wall/Encoding/Identity-H/DescendantFonts[5 0 R]/ToUnicode 7 0 R>>')
  object(
    5,
    '<</Type/Font/Subtype/CIDFontType2/BaseFont/Wall/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/DW 500/FontDescriptor 6 0 R>>',
  )
  object(
    6,
    '<</Type/FontDescriptor/FontName/Wall/Flags 4/FontBBox[0 -200 1000 800]/ItalicAngle 0/Ascent 800/Descent -200/CapHeight 700/StemV 80>>',
  )
  const ranges = Array.from({ length: 256 }, (_, n) => `<${hex(n, 2)}00><${hex(n, 2)}ff><${hex(n, 2)}00>`)
  const blocks = [0, 100, 200].map((i) => ranges.slice(i, i + 100))
  object(
    7,
    '',
    new TextEncoder().encode(
      `/CIDInit/ProcSet findresource begin 12 dict begin begincmap/CMapName/Wall def/CMapType 2 def 1 begincodespacerange<0000><ffff>endcodespacerange\n${blocks
        .map((b) => `${b.length} beginbfrange\n${b.join('\n')}\nendbfrange\n`)
        .join('')}endcmap end end`,
    ),
  )
  object(8, `<</Title<feff${utf16(title)}>/Producer(OpenTodo Wall)>>`)
  pages.forEach((p, i) => {
    const n = first[i]!
    const links = n + 2 + p.pictures.length
    const ids = (from: number, count: number) => Array.from({ length: count }, (_, k) => `${from + k} 0 R`)
    object(
      n,
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${num(p.w)} ${num(p.h)}]/Contents ${n + 1} 0 R/Resources<</Font<</F1 3 0 R/F2 4 0 R>>/XObject<<${p.pictures
        .map((_, k) => `/P${k} ${n + 2 + k} 0 R`)
        .join('')}>>>>/Annots[${ids(links, p.links.length).join(' ')}]>>`,
    )
    const drawn = p.pictures.map(
      (o, k) => `q ${num(o.w)} 0 0 ${num(o.h)} ${num(o.x)} ${num(p.h - o.y - o.h)} cm /P${k} Do Q`,
    )
    const said = p.words.map(({ text, x, y, w, size }) => {
      const { font, hex } = written(text)
      const wide = (font === 'F1' ? natural(text) : text.length * 0.5) * size
      // Three tenths under the middle of the line is where letters stand.
      return `/${font} ${num(size)} Tf ${num(wide ? (100 * w) / wide : 100)} Tz 1 0 0 1 ${num(x)} ${num(p.h - y - size * 0.3)} Tm <${hex}> Tj`
    })
    object(n + 1, '', new TextEncoder().encode(`${drawn.join('\n')}\nBT 3 Tr\n${said.join('\n')}\nET`))
    p.pictures.forEach((o, k) =>
      object(
        n + 2 + k,
        `/Type/XObject/Subtype/Image/Width ${o.px[0]}/Height ${o.px[1]}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode`,
        o.jpeg,
      ),
    )
    p.links.forEach((l, k) => {
      const box = [l.x, p.h - l.y - l.h, l.x + l.w, p.h - l.y].map(num).join(' ')
      const to =
        typeof l.to === 'number'
          ? `/Dest[${first[l.to]} 0 R/Fit]`
          : `/A<</S/URI/URI(${encodeURI(l.to).replace(/[()\\]/g, (c) => `%${hex(c.charCodeAt(0), 2)}`)})>>`
      object(links + k, `<</Type/Annot/Subtype/Link/Border[0 0 0]/Rect[${box}]${to}>>`)
    })
  })
  const index = size
  const rows = Array.from({ length: next - 1 }, (_, i) => `${String(at[i + 1]).padStart(10, '0')} 00000 n \n`)
  say(`xref\n0 ${next}\n0000000000 65535 f \n${rows.join('')}`)
  say(`trailer\n<</Size ${next}/Root 1 0 R/Info 8 0 R>>\nstartxref\n${index}\n%%EOF\n`)
  return new Blob(parts, { type: 'application/pdf' })
}
