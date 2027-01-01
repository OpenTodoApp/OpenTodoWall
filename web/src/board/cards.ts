import { about, aboutLine } from '../data/files'
import type { Card } from '../data/model'
import type { Pictures } from '../data/pictures'
import { BADGES } from '../ui/badge'
import { icon } from '../ui/icons'
import { isDark } from './colour'
import { cropOf, partStyle } from './crop'
import { CAPTION_PAD, captionHeight, captionLines, headed, LINK_TOP, PAD, shownOf, wordsOf } from './geometry'
import type { Source } from './paint'
import { CELL, layOut } from './table'
import type { Run } from './inline'
import { linesOf, looksOf } from './text'

/** A card's inside, as elements: what the canvas paints when the card is far (paint.ts), sharp and with words that can be
 * read aloud when it is near. */
export function fill(el: HTMLElement, c: Card, pictures: Pictures, source: Source, wide: number) {
  el.className = `card card-${c.type}${c.color ? ` ${c.type === 'ink' ? 'ink' : 'paper'}-${c.color}` : ''}${c.stroke ? ` stroke-${c.stroke}` : ''}${c.size === 'big' ? ' big' : ''}${
    c.type === 'file' ? (c.picture ? ' card-image' : ' card-link') : ''
  }`
  switch (c.type) {
    case 'image': {
      const img = document.createElement('img')
      img.draggable = false
      img.decoding = 'async'
      img.alt = c.text
      show(img, c, pictures, wide)
      el.style.backgroundColor = c.colors[0] ?? ''
      shot(el, img, c)
      return
    }
    case 'palette':
      el.replaceChildren(
        ...c.colors.map((color) => {
          const i = make('span', 'swatch', color.slice(1))
          i.style.backgroundColor = color
          i.style.color = isDark(color) ? '#fff' : '#111'
          return i
        }),
      )
      return
    case 'ink': {
      const [w, h] = c.size.split(' ')
      el.replaceChildren(svg(`0 0 ${w || c.w} ${h || c.h}`, c.path))
      return
    }
    case 'wall':
      {
        const head = make('h3', 'door')
        head.append(...doorWords(source, c.to))
        el.replaceChildren(head, document.createElement('canvas'))
      }
      return
    case 'link': {
      const a = make('a', 'site', headed(c)!) as HTMLAnchorElement
      a.href = /^https?:/.test(c.url) ? c.url : '#'
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      a.append(icon('open'))
      const top = shownOf(c)
      el.replaceChildren(a, words(c, LINK_TOP + top))
      if (!top) return
      a.style.marginTop = `${top}px`
      const img = document.createElement('img')
      img.draggable = false
      img.decoding = 'async'
      img.alt = ''
      show(img, c, pictures, wide)
      const box = make('div', 'shot')
      box.style.height = `${top}px`
      box.style.backgroundColor = c.colors[0] ?? ''
      box.append(img)
      el.prepend(box)
      return
    }
    case 'table':
      el.replaceChildren(table(c))
      return
    case 'file':
      if (c.picture) {
        const img = document.createElement('img')
        img.draggable = false
        img.decoding = 'async'
        img.alt = c.text
        show(img, c, pictures, wide)
        shot(el, img, c, about(c).film ? make('span', 'play') : make('span', 'kind', aboutLine(c)))
      } else el.replaceChildren(make('span', 'site', headed(c)!), words(c, LINK_TOP))
      return
    default:
      el.replaceChildren(words(c, PAD.y))
  }
}

/** A picture, the part of it that shows, and the words under it. */
function shot(el: HTMLElement, img: HTMLImageElement, c: Card, ...more: HTMLElement[]) {
  Object.assign(img.style, partStyle(c))
  const box = make('div', 'shot')
  box.append(img, ...more)
  el.replaceChildren(box)
  if (!c.caption) return
  const under = make('div', 'caption')
  under.dir = 'auto'
  under.style.height = `${captionHeight(c)}px`
  for (const l of captionLines(c)) {
    const line = make('div', 'line')
    Object.assign(line.style, { top: `${CAPTION_PAD.y + l.y}px`, left: `${CAPTION_PAD.x}px` })
    line.append(...l.runs.map(said))
    under.append(line)
  }
  el.append(under)
}

/** The picture's file when it is shown large, the small one before. */
export function show(img: HTMLImageElement, c: Card, pictures: Pictures, wide: number) {
  wide /= cropOf(c).w
  const src = pictures.url(c.picture, wide <= 640)
  if (img.dataset.src === src || (img.dataset.src && wide <= 640)) return
  img.dataset.src = src
  img.src = src
}

/** A table, to be read as one; also on the page of a phone (Page.tsx). */
export function table(c: Card, width = c.w): HTMLElement {
  const { columns, rows, height } = layOut(c.text, width)
  const box = make('div', 'table')
  box.role = 'table'
  box.style.height = `${height}px`
  rows.forEach((r, n) => {
    const row = make('div', 'row-of')
    row.role = 'row'
    row.style.transform = `translateY(${r.y}px)`
    row.style.height = `${r.h}px`
    r.cells.forEach((lines, i) => {
      const { x, w, number } = columns[i]!
      const cell = make('div', `cell${n ? '' : ' names'}${number && n ? ' number' : ''}`)
      cell.role = n ? 'cell' : 'columnheader'
      cell.dir = 'auto'
      Object.assign(cell.style, { left: `${x}px`, width: `${w}px`, padding: `${CELL.y}px ${CELL.x}px` })
      cell.append(...linked(lines.join('\n')))
      row.append(cell)
    })
    box.append(row)
  })
  return box
}

function words(c: Card, top: number): HTMLElement {
  const box = make('div', 'words')
  const looks = looksOf(c.size)
  for (const l of linesOf(wordsOf(c), c.w - 2 * PAD.x, c.size)) {
    const line = make('div', `line line-${l.style}`)
    line.dir = 'auto'
    line.style.top = `${top + l.y}px`
    line.style.left = `${PAD.x + looks[l.style].indent}px`
    line.append(...l.runs.map(said))
    box.append(line)
    if (l.first && l.style === 'item') mark('span', 'bullet')
    if (l.first && (l.style === 'todo' || l.style === 'done')) {
      const b = mark('button', 'tick')
      b.dataset.tick = String(l.source)
      b.setAttribute('role', 'checkbox')
      b.setAttribute('aria-checked', String(l.style === 'done'))
      b.setAttribute('aria-label', l.text)
      b.append(icon('check'))
    }
    function mark(tag: string, name: string) {
      const m = make(tag, name)
      m.style.top = `${top + l.y + l.height / 2}px`
      m.style.left = `${PAD.x}px`
      box.append(m)
      return m
    }
  }
  return box
}

/** Words as they are marked. */
function said({ text, bold, italic, strike, url }: Run): string | HTMLElement {
  let el: string | HTMLElement = text
  const around = (tag: string, name = '') => {
    const e = make(tag, name)
    e.append(el)
    return (el = e)
  }
  if (bold) around('strong')
  if (italic) around('em')
  if (strike) around('s')
  if (url) Object.assign(around('a', 'inline'), { href: url, target: '_blank', rel: 'noopener noreferrer' })
  return el
}

/** Words, with the addresses in them as links. */
function linked(text: string): (string | HTMLElement)[] {
  return text.split(/(https?:\/\/[^\s<>"]+)/).map((part, i) => {
    if (i % 2 === 0) return part
    const a = make('a', 'inline', part) as HTMLAnchorElement
    a.href = part
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    return a
  })
}

/** What the card of a wall says of it, over what is in it. */
export function doorWords(source: Source, wall: string) {
  const { sign, colour } = source.badge(wall)
  const badge = make('span', 'badge')
  badge.style.background = `linear-gradient(${BADGES[colour].join()})`
  badge.append(icon(sign))
  return [badge, source.title(wall)]
}

function make(tag: string, name: string, text = ''): HTMLElement {
  const el = document.createElement(tag)
  el.className = name
  if (text) el.textContent = text
  return el
}

function svg(viewBox: string, d: string): SVGElement {
  const NS = 'http://www.w3.org/2000/svg'
  const s = document.createElementNS(NS, 'svg')
  s.setAttribute('viewBox', viewBox)
  s.setAttribute('preserveAspectRatio', 'none')
  const p = document.createElementNS(NS, 'path')
  p.setAttribute('d', d)
  s.append(p)
  return s
}
