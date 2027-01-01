import { t } from '../i18n'
import { icon } from '../ui/icons'
import { CELL, COLUMNS, layOut, parsed, ROWS, rowsOf, textOf, type Rows } from './table'

export interface Grid {
  el: HTMLElement
  text: () => string
}

/** Writes a table where it is: a field for each cell, at the place its words have. Rows and columns nobody writes in are
 * not kept, so to clear one is to delete it. */
export function gridOf(text: string, width: number, onSize: (h: number) => void, onDone: () => void): Grid {
  let rows = rowsOf(text)
  const el = document.createElement('div')
  el.className = 'grid'
  const fields = new Map<string, HTMLTextAreaElement>()
  const add = (kind: 'row' | 'column') => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = `more more-${kind}`
    b.ariaLabel = kind === 'row' ? t.addRow : t.addColumn
    b.append(icon('plus'))
    // The field keeps the focus: to leave it would end the writing.
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      e.stopPropagation()
    })
    b.addEventListener('click', () => (kind === 'row' ? go(rows.length, 0) : go(0, rows[0]!.length)))
    return b
  }

  const place = () => {
    const laid = layOut(rows.map((r) => r.map((c) => c.replace(/[\t\n]/g, ' ')).join('\t')).join('\n'), width)
    for (const [key, f] of fields) {
      const [r, c] = key.split(' ').map(Number) as [number, number]
      const [row, column] = [laid.rows[r], laid.columns[c]]
      if (!row || !column) {
        f.remove()
        fields.delete(key)
        continue
      }
      f.classList.toggle('number', column.number && r > 0)
      Object.assign(f.style, {
        transform: `translate(${column.x}px,${row.y}px)`,
        width: `${column.w}px`,
        height: `${row.h}px`,
      })
    }
    onSize(laid.height)
  }
  const draw = () => {
    rows.forEach((row, r) =>
      row.forEach((cell, c) => {
        const key = `${r} ${c}`
        let f = fields.get(key)
        if (!f) {
          f = document.createElement('textarea')
          f.rows = 1
          f.dir = 'auto'
          f.className = r ? 'cell' : 'cell names'
          f.style.padding = `${CELL.y}px ${CELL.x}px`
          f.setAttribute('aria-label', t.cell(r + 1, c + 1))
          f.dataset.at = key
          fields.set(key, f)
          el.append(f)
        }
        if (f.value !== cell) f.value = cell
      }),
    )
    place()
  }
  /** To a cell, making the row or the column it is in when there is none yet. */
  const go = (r: number, c: number) => {
    if (r < 0 || c < 0 || r > ROWS - 1 || c > COLUMNS - 1) return
    while (rows.length <= r) rows.push(rows[0]!.map(() => ''))
    if (c >= rows[0]!.length) rows = rows.map((row) => [...row, ''])
    draw()
    const f = fields.get(`${r} ${c}`)!
    f.focus({ preventScroll: true })
    f.select()
  }
  const at = (e: Event) => (e.target as HTMLElement).dataset.at!.split(' ').map(Number) as [number, number]

  el.addEventListener('input', (e) => {
    const [r, c] = at(e)
    rows[r]![c] = (e.target as HTMLTextAreaElement).value
    place()
  })
  el.addEventListener('paste', (e) => {
    const said = e.clipboardData?.getData('text/plain') ?? ''
    e.stopPropagation()
    if (!/[\t\n]/.test(said.trim())) return
    e.preventDefault()
    const [r, c] = at(e)
    const come: Rows = parsed(said.replace(/\r?\n$/, ''), '\t')
    const [high, wide] = [Math.min(ROWS, r + come.length), Math.min(COLUMNS, c + come[0]!.length)]
    while (rows.length < high) rows.push(rows[0]!.map(() => ''))
    if (rows[0]!.length < wide) rows = rows.map((row) => [...row, ...Array<string>(wide - row.length).fill('')])
    come.forEach((row, i) =>
      row.forEach((cell, k) => {
        if (r + i < high && c + k < wide) rows[r + i]![c + k] = cell
      }),
    )
    draw()
  })
  el.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.isComposing) return
    const [r, c] = at(e)
    const f = e.target as HTMLTextAreaElement
    const does = (what: () => void) => {
      e.preventDefault()
      what()
    }
    const wide = rows[0]!.length
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) does(onDone)
    else if (e.key === 'Enter') does(() => go(r + 1, c))
    // At the end of the names Tab makes a column; at the end of the last row, a row.
    else if (e.key === 'Tab' && !e.shiftKey) does(() => (c + 1 < wide || r === 0 ? go(r, c + 1) : go(r + 1, 0)))
    else if (e.key === 'Tab') does(() => (c > 0 ? go(r, c - 1) : go(r - 1, wide - 1)))
    else if (e.key === 'ArrowUp' && r > 0) does(() => go(r - 1, c))
    else if (e.key === 'ArrowDown' && r + 1 < rows.length) does(() => go(r + 1, c))
    else if (e.key === 'ArrowLeft' && f.selectionEnd === 0 && c > 0) does(() => go(r, c - 1))
    else if (e.key === 'ArrowRight' && f.selectionStart === f.value.length && c + 1 < wide) does(() => go(r, c + 1))
  })
  el.addEventListener('focusout', (e) => !el.contains(e.relatedTarget as Node | null) && el.isConnected && onDone())
  el.append(add('row'), add('column'))
  draw()
  return { el, text: () => textOf(rows) }
}
