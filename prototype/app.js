{
const $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`)
const clone = o => JSON.parse(JSON.stringify(o)), clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const still = matchMedia('(prefers-reduced-motion: reduce)'), phone = matchMedia('(max-width: 760px)')
const uid = () => 'x' + Math.random().toString(36).slice(2, 9)

/* Icons and marks */
const P = {
  wall: '<rect x="3" y="4" width="8" height="16" rx="1.5"/><rect x="14" y="4" width="7" height="6" rx="1.5"/><rect x="14" y="13" width="7" height="7" rx="1.5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>', tray: '<path d="M4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5l-3-8H7zM4 13h5l1 3h4l1-3h5"/>',
  note: '<path d="M5 4h14v11l-5 5H5zM19 15h-5v5"/>', image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m4 18 5-5 4 4 3-3 4 4"/>',
  check: '<path d="m5 12 5 5 9-10"/>', pen: '<path d="M4 20l1-5L16 4l4 4L9 19zM14 6l4 4"/>', zone: '<rect x="3" y="3" width="18" height="18" rx="3" stroke-dasharray="3 3.4"/>',
  tidy: '<rect x="3" y="3" width="7" height="10" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="11" width="7" height="10" rx="1.5"/>',
  clock: '<path d="M4 12a8 8 0 1 0 3-6.2L4 8M4 4v4h4M12 8v4l3 2"/>', play: '<path d="M7 4.5v15l12-7.5z"/>', pause: '<path d="M8 5v14M16 5v14"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
  left: '<path d="m14 6-6 6 6 6"/>', right: '<path d="m10 6 6 6-6 6"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>', drop: '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/>', undo: '<path d="M8 5 4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', list: '<path d="M4 5h16v6H4zM4 15h7v5H4zM15 15h5v5h-5z"/>', map: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', export: '<path d="M12 15V4M8 8l4-4 4 4M5 14v6h14v-6"/>',
}
const I = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`
const FRAME = '<path d="M645 362h763a162 162 0 0 1 162 162v762" stroke="var(--brand-deep)" stroke-width="161"/><path d="M362 645v763a162 162 0 0 0 162 162h762" stroke="currentColor" stroke-width="161"/>'
const MARKS = {
  opentodo: ['2 2 20 20', '<path d="M6 11.5 4.5 13v4.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V13L18 11.5" stroke="currentColor" stroke-width="2.2"/><path d="m8 8 4 4 7.5-7.5" stroke="var(--brand)" stroke-width="2.2"/>'],
  family: ['230 230 1472 1472', FRAME + '<path d="m641 948 194 194 415-415" stroke="var(--brand)" stroke-width="145"/>'],
  read: ['230 230 1472 1472', FRAME + '<path d="M680 760h570M680 966h570M680 1172h360" stroke="var(--brand)" stroke-width="130"/>'],
  wall: ['230 230 1472 1472', FRAME + '<g fill="var(--brand)"><rect x="650" y="690" width="280" height="560" rx="60"/><rect x="1010" y="690" width="280" height="220" rx="60"/><rect x="1010" y="990" width="280" height="260" rx="60"/></g>'],
}
const M = a => `<svg class="mark" viewBox="${MARKS[a][0]}" aria-hidden="true">${MARKS[a][1]}</svg>`

/* State. Every change is a step in the log; undo, redo and the time line all read it. */
const S0 = { walls: {}, tasks: TASKS, inbox: INBOX }
for (const [k, w] of Object.entries(WALLS)) S0.walls[k] = { ...w, items: Object.fromEntries(w.items.map(i => [i.id, i])) }
const log = [], H = {}
{ // the wall's past: earlier steps have fewer cards, spread out as they were dropped
  const seen = new Set(), all = S0.walls.marea.items
  PAST.forEach(([d, label, ids], n) => {
    ids.forEach(i => seen.add(i))
    const s = clone(S0), last = n === PAST.length - 1
    for (const [id, it] of Object.entries(s.walls.marea.items)) {
      if (!seen.has(id)) { delete s.walls.marea.items[id]; continue }
      if (last || id === 'hero') continue
      const q = Object.keys(all).indexOf(id), r = k => { const v = Math.sin(q * 91.7 + k * 47.3) * 1e4; return v - Math.floor(v) }
      it.x = Math.round((q % 6) * 330 + r(1) * 130); it.y = Math.round(Math.floor(q / 6) * 330 - 190 + r(2) * 170 + (q % 2) * 60)
    }
    s.walls.marea.lines = s.walls.marea.lines.filter(l => seen.has(l.a) && seen.has(l.b))
    log.push({ t: +day(d), label, s })
  })
}
let S = clone(S0), at = log.length - 1, base = at, cur = 'marea', sel = new Set(), cam = { x: 0, y: 0, z: 1 }
log[at].s = clone(S)
let past = null, pen = false, editing = null, hits = null, show = null, flow = phone.matches, shelf = null, lineSel = null
const W = () => S.walls[cur], it = id => W().items[id]
const commit = label => { log.length = at + 1; log.push({ t: Date.now(), label, s: clone(S) }); at = log.length - 1; render() }
const go = n => { if (n < base || n >= log.length) return; at = n; S = clone(log[at].s); if (!S.walls[cur]) cur = 'marea'; sel.clear(); lineSel = null; animate(render) }

/* Cards */
const dueText = n => n == null ? '' : n === 0 ? 'Oggi' : n === 1 ? 'Domani' : n === -1 ? 'Ieri' : day(n).toLocaleDateString('it', n < 7 && n > 0 ? { weekday: 'long' } : { day: 'numeric', month: 'short' })
const wallOf = k => Object.entries(S.walls).find(([, w]) => Object.values(w.items).some(i => i.ids?.includes(k)))
const taskRow = (k, where) => { const t = S.tasks[k]; return `<div class="task ${t.done ? 'done' : ''}"><button data-task="${k}" role="checkbox" aria-checked="${t.done}" aria-label="${esc(t.t)}">${I('check')}</button><span>${esc(t.t)}${where ? `<em>${esc(where)}</em>` : ''}</span><small class="${t.due < 0 && t.due != null && !t.done ? 'late' : ''}">${dueText(t.due)}</small></div>` }
const rich = s => { let o = '', ul = false; for (const l of s.split('\n')) { const li = l.startsWith('- '); if (li !== ul) { o += li ? '<ul>' : '</ul>'; ul = li } o += li ? `<li>${esc(l.slice(2))}</li>` : l.startsWith('# ') ? `<h3>${esc(l.slice(2))}</h3>` : `<p>${esc(l) || '<br>'}</p>` } return o + (ul ? '</ul>' : '') }
const src = i => i.src || `img/${i.k}.jpg`, info = i => IMG[i.k] || { t: i.name || 'Immagine', by: '', c: i.c || '' }
const dark = h => { const [r, g, b] = rgb(h); return r * .3 + g * .59 + b * .11 < 140 }
const kinds = {
  img: i => `<img src="${esc(src(i))}" alt="${esc(info(i).t)}" draggable="false"><figcaption>${esc([info(i).t, info(i).by].filter(Boolean).join(', '))}</figcaption>`,
  note: i => `<div class="b">${rich(i.text)}</div>`,
  pal: i => i.c.split(' ').map(c => `<i style="background:${esc(c)};color:${dark(c) ? '#fff' : '#111'}">${esc(c.slice(1))}</i>`).join(''),
  todo: i => `<h4>${M('opentodo')}${esc(i.title)}</h4>${i.ids.filter(k => S.tasks[k]).map(k => taskRow(k)).join('')}`,
  link: i => `<small>${M(i.src?.includes('Read') ? 'read' : 'wall')}${esc(i.src)}</small><h4>${esc(i.title)}</h4>${i.hl ? `<blockquote><mark>${esc(i.hl)}</mark></blockquote>` : ''}`,
  zone: i => `<h2>${esc(i.title)}</h2>`,
  ink: i => `<svg viewBox="0 0 ${i.vw || i.w} ${i.vh || i.h}" preserveAspectRatio="none">${i.d.map(d => `<path d="${d}"/>`).join('')}</svg>`,
  wall: i => { const w = S.walls[i.to], m = lens(i); return `<header>${I('wall')}<h4>${esc(w.name)}</h4><small>${Object.keys(w.items).length} card</small></header><div class="mini" style="transform:translate(${m.x - i.x}px,${m.y - i.y}px) scale(${m.m})">${Object.values(w.items).map(c => piece(c, 1)).join('')}</div>` },
}
const cls = i => `it t-${i.type}${i.c && i.type === 'note' ? ' c-' + i.c : ''}${i.big ? ' big' : ''}`
const piece = i => `<div class="${cls(i)}" style="transform:translate(${i.x}px,${i.y}px);width:${i.w}px;${i.h ? `height:${i.h}px` : ''}">${i.type === 'wall' ? '' : kinds[i.type](i)}</div>`
const rect = i => ({ x: i.x, y: i.y, w: i.w, h: i.h || H[i.id] || 120 })
const bounds = list => { if (!list.length) return { x: 0, y: 0, w: 900, h: 600 }; const r = list.map(rect), x = Math.min(...r.map(a => a.x)), y = Math.min(...r.map(a => a.y)); return { x, y, w: Math.max(...r.map(a => a.x + a.w)) - x, h: Math.max(...r.map(a => a.y + a.h)) - y } }
/** Where a nested wall's own coordinates land inside its card: the picture in the card is the wall itself, only smaller. */
const lens = i => { const b = bounds(Object.values(S.walls[i.to].items)), p = 14, m = Math.min((i.w - 2 * p) / b.w, (i.h - 40 - 2 * p) / b.h); return { m, x: i.x + (i.w - b.w * m) / 2 - b.x * m, y: i.y + 40 + (i.h - 40 - b.h * m) / 2 - b.y * m } }
const measure = k => { const m = $('#measure'); m.innerHTML = ''; for (const i of Object.values(S.walls[k].items)) if (!i.h) { m.insertAdjacentHTML('beforeend', piece(i)); H[i.id] = m.lastChild.offsetHeight } m.innerHTML = '' }

/* Drawing */
const world = $('#world'), stage = $('#stage'), els = new Map()
const order = () => Object.values(W().items).sort((a, b) => (b.type === 'zone') - (a.type === 'zone'))
function render() {
  Object.keys(S.walls).filter(k => k !== cur).forEach(measure)
  const now = new Set()
  for (const i of order()) {
    now.add(i.id)
    let e = els.get(i.id), fresh = !e
    if (fresh) { e = document.createElement('div'); e.dataset.id = i.id; els.set(i.id, e); world.append(e); e.html = '' }
    if (editing !== i.id) { const h = kinds[i.type](i); if (e.html !== h) { e.innerHTML = h; e.html = h } }
    e.className = `${cls(i)}${sel.has(i.id) ? ' sel' : ''}${(hits && !hits.has(i.id)) || (show != null && !show.has(i.id)) ? ' dim' : ''}${fresh && world.classList.contains('anim') ? ' gone' : ''}`
    e.style.transform = `translate(${i.x}px,${i.y}px)`; e.style.width = i.w + 'px'; e.style.height = i.h ? i.h + 'px' : ''
    e.style.zIndex = i.type === 'zone' ? 0 : 1
    if (fresh && world.classList.contains('anim')) requestAnimationFrame(() => requestAnimationFrame(() => e.classList.remove('gone')))
    if (!i.h) H[i.id] = e.offsetHeight
  }
  for (const [id, e] of els) if (!now.has(id)) { els.delete(id); if (world.classList.contains('anim')) { e.classList.add('gone'); setTimeout(() => e.remove(), 400) } else e.remove() }
  for (const id of sel) if (!it(id)) sel.delete(id)
  lines(); chrome(); side(); if (flow) drawFlow(); if (shelf) drawShelf()
}
let animT
const animate = f => { if (still.matches) return f(); world.classList.add('anim'); world.offsetWidth; f(); clearTimeout(animT); animT = setTimeout(() => { world.classList.remove('anim'); lines() }, 700); const t0 = performance.now(); (function tick(t) { lines(true); if (t - t0 < 680) requestAnimationFrame(tick) })(t0) }
const live = i => { const e = els.get(i.id), m = new DOMMatrix(getComputedStyle(e).transform); return { x: m.e, y: m.f, w: e.offsetWidth, h: e.offsetHeight } }
function curve(a, b) {
  const ca = [a.x + a.w / 2, a.y + a.h / 2], cb = [b.x + b.w / 2, b.y + b.h / 2]
  const gx = Math.max(b.x - a.x - a.w, a.x - b.x - b.w), gy = Math.max(b.y - a.y - a.h, a.y - b.y - b.h), flat = gx >= gy
  const s = flat ? Math.sign(cb[0] - ca[0]) || 1 : Math.sign(cb[1] - ca[1]) || 1
  const p = flat ? [ca[0] + s * a.w / 2, ca[1]] : [ca[0], ca[1] + s * a.h / 2], q = flat ? [cb[0] - s * (b.w / 2 + 11), cb[1]] : [cb[0], cb[1] - s * (b.h / 2 + 11)]
  const k = Math.max(26, Math.abs(flat ? q[0] - p[0] : q[1] - p[1]) / 2), c1 = flat ? [p[0] + s * k, p[1]] : [p[0], p[1] + s * k], c2 = flat ? [q[0] - s * k, q[1]] : [q[0], q[1] - s * k]
  return { d: `M${p}C${c1} ${c2} ${q}`, mid: [(p[0] + 3 * c1[0] + 3 * c2[0] + q[0]) / 8, (p[1] + 3 * c1[1] + 3 * c2[1] + q[1]) / 8], tip: `M0 0l-9-6v12z`, end: q, rot: flat ? (s > 0 ? 0 : 180) : (s > 0 ? 90 : -90) }
}
function lines(moving) {
  $('#lines').innerHTML = W().lines.map(l => { const a = it(l.a), b = it(l.b); if (!a || !b || !els.get(l.a) || !els.get(l.b)) return ''
    const c = moving ? curve(live(a), live(b)) : curve(rect(a), rect(b)), off = (hits && !(hits.has(l.a) && hits.has(l.b))) || (show && !(show.has(l.a) && show.has(l.b)))
    return `<g class="${off ? 'dim' : ''}"><path class="hitline" data-line="${l.id}" d="${c.d}"/><path class="${lineSel === l.id ? 'on' : ''}" d="${c.d}"/><path class="tip" d="${c.tip}" transform="translate(${c.end}) rotate(${c.rot}) translate(9 0)"/>${l.t ? `<text x="${c.mid[0]}" y="${c.mid[1] + 4}">${esc(l.t)}</text>` : ''}</g>` }).join('')
}

/* Camera */
function look() {
  world.style.transform = `translate(${cam.x}px,${cam.y}px) scale(${cam.z})`; world.style.setProperty('--z', cam.z)
  const g = 26 * cam.z * 2 ** Math.max(0, Math.ceil(Math.log2(.6 / cam.z)))
  stage.style.background = `radial-gradient(circle,var(--dot) 1.2px,transparent 1.6px) ${cam.x}px ${cam.y}px/${g}px ${g}px var(--canvas)`
  $('#pct').textContent = Math.round(cam.z * 100) + '%'; ctx()
}
const view = () => ({ w: stage.clientWidth, h: stage.clientHeight })
const fitTo = (r, pad = 60, max = 1.4) => { const v = view(), px = Math.min(pad, v.w * .06), top = show ? 40 : hits ? $('#find').offsetHeight + 80 : 66, bot = 80, z = clamp(Math.min((v.w - 2 * px) / r.w, (v.h - top - bot) / r.h), .04, max); return { z, x: (v.w - r.w * z) / 2 - r.x * z, y: top + (v.h - top - bot - r.h * z) / 2 - r.y * z } }
let flying = 0
function fly(to, ms = 650) {
  const id = ++flying; if (still.matches || !ms) { Object.assign(cam, to); look(); return Promise.resolve() }
  const f = { ...cam }, v = view(), mid = c => [(v.w / 2 - c.x) / c.z, (v.h / 2 - c.y) / c.z], a = mid(f), b = mid(to), t0 = performance.now()
  return new Promise(done => (function step(t) {
    if (id !== flying) return done()
    const p = clamp((t - t0) / ms, 0, 1), e = p < .5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2, z = f.z * (to.z / f.z) ** e
    const k = Math.abs(to.z / f.z - 1) < .01 ? e : (1 / z - 1 / f.z) / (1 / to.z - 1 / f.z), m = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]
    Object.assign(cam, p === 1 ? to : { z, x: v.w / 2 - m[0] * z, y: v.h / 2 - m[1] * z }); look(); p < 1 ? requestAnimationFrame(step) : done()
  })(t0))
}
const fitAll = ms => fly(fitTo(bounds(Object.values(W().items))), ms)
function zoomAt(px, py, f) { flying++; const z = clamp(cam.z * f, .04, 6); cam.x = px - (px - cam.x) * z / cam.z; cam.y = py - (py - cam.y) * z / cam.z; cam.z = z; look(); through() }
/* Zoom far enough into a wall's card and you are in that wall; zoom out of it and you are back. The camera never jumps. */
const door = k => { const up = S.walls[k]?.up; return up && S.walls[up] && Object.values(S.walls[up].items).find(i => i.type === 'wall' && i.to === k) }
function enter(i) { const m = lens(i); cam = { z: cam.z * m.m, x: cam.x + cam.z * m.x, y: cam.y + cam.z * m.y }; open(i.to) }
function leave() { const i = door(cur); if (!i) return; const up = S.walls[cur].up, m = lens(i), z = cam.z / m.m; cam = { z, x: cam.x - z * m.x, y: cam.y - z * m.y }; open(up) }
function open(k) { cur = k; sel.clear(); lineSel = null; editing = null; els.forEach(e => e.remove()); els.clear(); world.classList.remove('swap', 'anim'); render(); look(); world.offsetWidth; world.classList.add('swap') }
function through() {
  if (past || show || hits) return
  const v = view(), on = (i, z, x, y) => ({ w: i.w * z, h: i.h * z, x: x + i.x * z, y: y + i.y * z })
  for (const i of Object.values(W().items)) if (i.type === 'wall') { const r = on(i, cam.z, cam.x, cam.y); if ((r.w > v.w * .92 || r.h > v.h * .98) && r.x < v.w / 2 && r.x + r.w > v.w / 2 && r.y < v.h / 2 && r.y + r.h > v.h / 2) return enter(i) }
  const d = door(cur); if (d) { const m = lens(d), z = cam.z / m.m; if (d.w * z < v.w * .6 && d.h * z < v.h * .66) leave() }
}
async function visit(k, target) { // from anywhere to a wall, and to a card on it
  if (flow) { flow = false; document.body.classList.remove('flow') }
  if (k !== cur) { const i = Object.values(W().items).find(i => i.type === 'wall' && i.to === k)
    if (i) { await fly(fitTo(rect(i), 0, 9)); enter(i) } else if (S.walls[cur].up === k) { await fly(fitTo(bounds(Object.values(W().items)), 200, .5), 300); leave() } else { open(k); fitAll(0) } }
  target ? fly(fitTo(rect(it(target)), 160, 1.5)) : fitAll()
}

/* Handles and the bar over a selection */
function ctx() {
  const c = $('#ctx'), hs = $('#hs'), hl = $('#hl'), none = !sel.size || editing || past || show || dragging || flow || hits
  c.hidden = none; hs.hidden = hl.hidden = none || sel.size > 1; if (none) return
  const list = [...sel].map(it).filter(Boolean); if (!list.length) return
  const r = bounds(list), v = view(), X = cam.x + (r.x + r.w / 2) * cam.z, Y = cam.y + r.y * cam.z
  c.style.left = clamp(X, c.offsetWidth / 2 + 6, v.w - c.offsetWidth / 2 - 6) + 'px'; c.style.top = clamp(Y - 14, 112, v.h - 80) + 'px'
  if (sel.size === 1) { hs.style.left = cam.x + (r.x + r.w) * cam.z + 'px'; hs.style.top = cam.y + (r.y + r.h) * cam.z + 'px'; hl.style.left = cam.x + (r.x + r.w) * cam.z + 'px'; hl.style.top = cam.y + (r.y + r.h / 2) * cam.z + 'px'; hs.hidden = ['todo', 'link'].includes(list[0].type) && false }
}
const B = (a, icon, label, more = '') => `<button class="b1" data-do="${a}" ${more}>${icon ? I(icon) : ''}${label ? `<span>${label}</span>` : ''}</button>`
function chrome() {
  const one = sel.size === 1 && it([...sel][0]); let h = ''
  if (one?.type === 'note' && !one.big) h += ['', 'yellow', 'blue', 'green', 'pink'].map((c, n) => `<button class="dotc" data-do="color:${c}" aria-label="${['Bianco', 'Giallo', 'Blu', 'Verde', 'Rosa'][n]}" style="background:var(--${c || 'surface'})"></button>`).join('') + '<hr>'
  if (one?.type === 'note') h += B('tasks', 'check', 'Fai diventare task')
  if (one?.type === 'img') h += B('palette', 'drop', 'Prendi i colori') + B('like', 'search', 'Simili')
  if (one?.type === 'wall') h += B('enter', 'wall', 'Entra')
  if (one?.type === 'zone') h += B('tidy', 'tidy', 'Riordina') + B('hue', 'drop', 'Per colore')
  if (sel.size > 1) h += B('tidy', 'tidy', 'Riordina') + B('hue', 'drop', 'Per colore') + B('group', 'zone', 'Sezione')
  h += B('dup', 'copy', '', 'aria-label="Duplica"') + B('del', 'trash', '', 'aria-label="Elimina"')
  if ($('#ctx').html !== h) { $('#ctx').innerHTML = h; $('#ctx').html = h }
  const up = S.walls[cur].up
  $('#crumb').innerHTML = (up ? `<button data-wall="${up}">${esc(S.walls[up].name)}</button>/` : '') + `<b>${esc(W().name)}</b>`
  $('[data-do=undo]').disabled = at <= base; $('#view').innerHTML = I(flow ? 'map' : 'list'); $('#view').ariaLabel = flow ? 'Vedi come muro' : 'Vedi come pagina'
  for (const a of ['pen', 'time', 'shelf']) $(`[data-do=${a}]`).ariaPressed = a === 'pen' ? pen : a === 'time' ? !!past : !!shelf
  $('#inbox').textContent = S.inbox.length || ''; stage.classList.toggle('pen', pen); document.body.classList.toggle('flow', flow); ctx()
}
function side() {
  const n = Object.entries(S.walls), row = ([k, w]) => `<button class="row ${w.up ? 'sub' : ''}" data-wall="${k}" ${k === cur ? 'aria-current="page"' : ''}>${I('wall')}<span>${esc(w.name)}</span></button>`
  $('#walls').innerHTML = n.filter(([, w]) => !w.up).map(e => row(e) + n.filter(([, w]) => w.up === e[0]).map(row).join('')).join('')
}

/* The phone's page: the same cards, in reading order */
const inside = z => Object.values(W().items).filter(i => i.type !== 'zone' && i.x + i.w / 2 > z.x && i.x + i.w / 2 < z.x + z.w && i.y + rect(i).h / 2 > z.y && i.y + rect(i).h / 2 < z.y + z.h)
const scenes = () => Object.values(W().items).filter(i => i.type === 'zone').sort((a, b) => Math.abs(a.y - b.y) > 200 ? a.y - b.y : a.x - b.x)
function drawFlow() {
  const used = new Set(), read = l => l.sort((a, b) => Math.abs(a.y - b.y) > 60 ? a.y - b.y : a.x - b.x)
  const card = i => `<div class="${cls(i)} ${i.type === 'img' ? '' : 'full'}" data-id="${i.id}" ${i.type === 'ink' || i.type === 'pal' ? `style="height:${Math.min(i.h, 220)}px"` : ''}>${i.type === 'wall' ? kinds.wall({ ...i, w: innerWidth - 28, h: 210, x: 0, y: 0 }) : i.type === 'ink' ? kinds.ink(i).replace('"none"', '"xMidYMid"') : kinds[i.type](i)}</div>`
  const part = l => { const im = l.filter(i => i.type === 'img'), c = [[], []], h = [0, 0]; im.forEach(i => { const k = h[0] <= h[1] ? 0 : 1; c[k].push(card(i)); h[k] += i.h / i.w }); const rest = l.filter(i => i.type !== 'img'); return rest.slice(0, 1).map(card).join('') + (im.length ? `<div class="bricks full">${c.filter(x => x.length).map(x => `<div>${x.join('')}</div>`).join('')}</div>` : '') + rest.slice(1).map(card).join('') }
  const z = scenes().map(z => { const l = read(inside(z)); l.forEach(i => used.add(i.id)); return `<h2>${esc(z.title)}</h2>${part(l)}` })
  const f = $('#flow'), y = f.scrollTop; f.innerHTML = part(read(Object.values(W().items).filter(i => i.type !== 'zone' && !used.has(i.id)))) + z.join(''); f.scrollTop = y
}

/* Making things */
const centre = () => { const v = view(); return [(v.w / 2 - cam.x) / cam.z, (v.h / 2 - cam.y) / cam.z] }
function add(o, x, y, label) { const id = uid(); if (x == null) { [x, y] = centre(); x -= (o.w || 260) / 2; y -= 80 } W().items[id] = { ...o, id, x: Math.round(x), y: Math.round(y) }; delete W().items[id].from; sel = new Set([id]); if (label) commit(label); return id }
const addPic = (k, w, x, y, l) => add({ type: 'img', k, w, h: Math.round(w * IMG[k].h / IMG[k].w) }, x, y, l)
function newNote(x, y) { if (flow) { const b = bounds(Object.values(W().items)); x = b.x; y = b.y - 150 } const id = add({ type: 'note', w: 260, text: '' }, x, y); render(); edit(id) }
function edit(id) {
  const i = it(id); if (!i) return
  const root = flow ? $(`#flow [data-id="${id}"]`) : els.get(id), field = { note: '.b', zone: 'h2', todo: 'h4', wall: 'h4' }[i.type]; if (!field) return
  const b = root.querySelector(field), was = i.type === 'note' ? i.text : i.type === 'wall' ? S.walls[i.to].name : i.title
  editing = id; b.textContent = was; b.contentEditable = 'plaintext-only'; if (b.contentEditable !== 'plaintext-only') b.contentEditable = 'true'
  b.focus(); getSelection().selectAllChildren(b); if (i.type === 'note') getSelection().collapseToEnd(); ctx()
  b.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (i.type !== 'note' || e.metaKey || e.ctrlKey))) { e.preventDefault(); b.blur() } }
  b.oninput = () => { if (!flow) { H[id] = root.offsetHeight; lines() } }
  b.onblur = () => {
    const now = b.innerText.replace(/\n$/, '').trim(); editing = null; const e = els.get(id); if (e) e.html = null; b.contentEditable = 'false'
    if (!it(id)) return
    if (i.type === 'note' && !now) { delete W().items[id]; return was ? commit('Nota eliminata') : render() }
    if (now === was || !now) return render()
    if (i.type === 'note') it(id).text = now; else if (i.type === 'wall') S.walls[i.to].name = now; else it(id).title = now
    commit(was ? 'Testo cambiato' : 'Nota aggiunta')
  }
}
function colours(img) { // the colours that stand out in a picture
  const c = document.createElement('canvas'), n = 48; c.width = c.height = n; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, n, n)
  const d = g.getImageData(0, 0, n, n).data, bin = {}
  for (let i = 0; i < d.length; i += 4) { const k = (d[i] >> 5) + ',' + (d[i + 1] >> 5) + ',' + (d[i + 2] >> 5), b = bin[k] ??= [0, 0, 0, 0]; b[0]++; b[1] += d[i]; b[2] += d[i + 1]; b[3] += d[i + 2] }
  const all = Object.values(bin).map(([n, r, g, b]) => ({ n, c: [r / n, g / n, b / n].map(Math.round) })).sort((a, b) => s(b) - s(a)), out = []; function s({ n, c }) { return Math.sqrt(n) * (.25 + (Math.max(...c) - Math.min(...c)) / 255) }
  for (const { c } of all) if (out.length < 5 && out.every(o => o.reduce((t, v, i) => t + (v - c[i]) ** 2, 0) > 2600)) out.push(c)
  return out.map(c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('')).join(' ')
}
const load = u => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u })
async function files(list, x, y) {
  let n = 0; const ids = []
  for (const f of list) if (f.type.startsWith('image/')) try { const u = URL.createObjectURL(f), im = await load(u), w = 320; ids.push(add({ type: 'img', src: u, name: f.name, c: colours(im), w, h: Math.round(w * im.naturalHeight / im.naturalWidth) }, x == null ? x : x + n * 30, y == null ? y : y + n * 30)); n++ } catch { toast(`${f.name} non si apre`) }
  if (n) { sel = new Set(ids); commit(n > 1 ? `${n} immagini aggiunte` : 'Immagine aggiunta'); if (n > 2) act.tidy() }
}
function paste(text, x, y) {
  text = text.trim(); if (!text) return
  if (/^https?:\/\/\S+$/.test(text)) { let h = text; try { const u = new URL(text); h = u.hostname.replace('www.', ''); add({ type: 'link', w: 300, title: decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || h).replace(/[-_]/g, ' '), src: h, url: text }, x, y, 'Link aggiunto') } catch {} } else add({ type: 'note', w: 280, text }, x, y, 'Nota aggiunta')
}

/* Tidying up: columns of equal width, filled from the shortest */
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
const lch = h => { const [r, g, b] = rgb(h).map(v => (v /= 255) > .04045 ? ((v + .055) / 1.055) ** 2.4 : v / 12.92), l = Math.cbrt(.4122 * r + .5363 * g + .0815 * b), m = Math.cbrt(.2119 * r + .6807 * g + .1074 * b), s = Math.cbrt(.0883 * r + .2817 * g + .63 * b), A = 1.978 * l - 2.4286 * m + .4506 * s, C = .0259 * l + .7828 * m - .8087 * s; return { l: .2105 * l + .7936 * m - .0041 * s, c: Math.hypot(A, C), h: (Math.atan2(C, A) * 180 / Math.PI + 360) % 360 } }
const palette = i => i.type === 'img' ? (i.k ? IMG[i.k].c : i.c) : i.type === 'pal' ? i.c : ''
const hue = i => { const p = palette(i); if (!p) return 999; const c = lch(p.split(' ')[0]); return c.c < .03 ? 400 + c.l : (c.h + 330) % 360 }
function pack(list, mode, x, y, width, want = 270) {
  const n = Math.max(1, Math.min(list.length, Math.round((width + 20) / (want + 20)))), w = Math.round((width - 20 * (n - 1)) / n), h = Array(n).fill(y)
  const key = mode === 'hue' ? hue : null, l = [...list].sort((a, b) => key ? key(a) - key(b) : Math.abs(a.y - b.y) > 90 ? a.y - b.y : a.x - b.x)
  for (const i of l) { const r = rect(i), k = h.indexOf(Math.min(...h)); if (i.h && i.type !== 'pal') i.h = Math.round(r.h * w / i.w); if (i.type === 'ink') { i.vw ||= i.w; i.vh ||= r.h } i.w = w; i.x = x + k * (w + 20); i.y = h[k]
    if (!i.h) { const m = $('#measure'); m.innerHTML = piece(i); H[i.id] = m.firstChild.offsetHeight; m.innerHTML = '' } h[k] += (i.h || H[i.id]) + 20 }
  return Math.max(...h) - 20
}
function tidy(mode) {
  const label = mode === 'hue' ? 'Messo in ordine per colore' : 'Riordinato', p = [...sel].map(it).filter(Boolean), z = p.length === 1 && p[0].type === 'zone' && p[0]
  const zone = z => { const l = inside(z), e = pack(l, mode, z.x + 22, z.y + 66, z.w - 44); z.h = e - z.y + 22 }
  if (z) zone(z)
  else if (p.filter(i => i.type !== 'zone').length > 1) { const l = p.filter(i => i.type !== 'zone'), b = bounds(l); pack(l, mode, b.x, b.y, clamp(Math.sqrt(l.reduce((s, i) => s + rect(i).w * rect(i).h, 0) * 1.6), 290, 2400)) }
  else {
    const zs = scenes(), lots = zs.map(inside), used = new Set(lots.flat().map(i => i.id)), loose = Object.values(W().items).filter(i => i.type !== 'zone' && !used.has(i.id) && !i.big)
    if (!zs.length) { const b = bounds(loose); pack(loose, mode, b.x, b.y, clamp(Math.sqrt(b.w * b.h * 1.4), 600, 1800)) }
    else { const X = [0, 0], x0 = Math.min(...zs.map(z => z.x)), y0 = Math.min(...zs.map(z => z.y)); const wL = 1180
      zs.forEach((z, n) => { const k = X[0] <= X[1] ? 0 : 1, nx = x0 + k * (wL + 60), ny = y0 + X[k], l = lots[n]; l.forEach(i => { i.x += nx - z.x; i.y += ny - z.y }); z.x = nx; z.y = ny; z.w = k ? 820 : wL; z.h = pack(l, mode, nx + 22, ny + 66, z.w - 44) - ny + 22; X[k] += z.h + 60 })
      if (loose.length) pack(loose, mode, x0, y0 + Math.max(...X), Math.min(2060, loose.length * 320)) }
  }
  animate(() => commit(label)); if (!z && p.length < 2) fitAll(); toast(label, 1)
}

/* Finding, by words or by colour, on every wall */
const DOTS = ['#054372', '#6fa3c4', '#4b8f82', '#5a6a35', '#c9a43c', '#b0713a', '#8c3422', '#e0c9a8', '#1f1613']
const WORDS = { blu: 0, azzurro: 1, celeste: 1, acqua: 2, verde: 3, giallo: 4, oro: 4, arancione: 5, marrone: 5, rosso: 6, ruggine: 6, sabbia: 7, beige: 7, nero: 8 }
const near = (i, c) => { const a = lch(c); return palette(i).split(' ').filter(Boolean).some((p, n) => { if (n > 2) return false; const b = lch(p), d = Math.abs((a.h - b.h + 540) % 360 - 180); return a.c < .035 ? b.c < .045 && Math.abs(a.l - b.l) < .15 : d < 26 && b.c > a.c * .45 && Math.abs(a.l - b.l) < .2 }) }
const words = i => [i.text, i.title, i.hl, i.src?.startsWith?.('blob') ? i.name : i.src, i.type === 'img' && info(i).t + ' ' + info(i).by, ...(i.ids || []).map(k => S.tasks[k]?.t), i.type === 'wall' && S.walls[i.to].name].filter(Boolean).join(' ')
let dot = null, first = null
function find() {
  const q = $('#q').value.trim().toLowerCase(), c = dot ?? (q in WORDS ? DOTS[WORDS[q]] : null), out = []
  $('#dots').innerHTML = DOTS.map(d => `<button data-dot="${d}" aria-pressed="${d === c}" aria-label="Colore ${d}" style="background:${d}"></button>`).join('')
  if (!q && !c) { hits = null; $('#res').innerHTML = ''; render(); return }
  for (const [k, w] of Object.entries(S.walls)) for (const i of Object.values(w.items)) if ((c && near(i, c)) || (q && words(i).toLowerCase().includes(q))) out.push([k, i])
  hits = new Set(out.filter(([k]) => k === cur).map(([, i]) => i.id)); first = out[0]
  const other = out.filter(([k]) => k !== cur), text = i => words(i).replace(/^# |\n#? ?-? ?/g, ' ').trim()
  $('#res').innerHTML = (c && !q && !other.length ? [] : c ? other : out).slice(0, 30).map(([k, i]) => `<button class="row" data-goto="${k}:${i.id}">${i.type === 'img' ? `<img src="${esc(src(i))}" alt="">` : `<b>${I({ todo: 'check', wall: 'wall', zone: 'zone', pal: 'drop' }[i.type] || 'note')}</b>`}<span>${esc(text(i) || 'Palette')}</span><small>${esc(S.walls[k].name)}</small></button>`).join('') || (out.length ? '' : '<p>Niente su nessun muro.</p>')
  render(); const h = [...hits].map(it).filter(i => i.type !== 'zone'); if (h.length && !flow) fly(fitTo(bounds(h), 90, 1.1), 500)
}
const closeFind = () => { if ($('#find').hidden) return; $('#q').blur(); $('#find').hidden = true; $('#q').value = ''; dot = null; hits = null; render() }

/* The time line */
let playing
function scrub(n) { past.n = n; S = clone(log[n].s); const e = log[n]; $('#range').value = n; $('#when').innerHTML = `${esc(e.label)}<small>${new Date(e.t).toLocaleDateString('it', { day: 'numeric', month: 'long' })}</small>`; $('[data-do=restore]').disabled = n === past.top; animate(render) }
function time(on) {
  if (on && !past) { closeFind(); if (cur !== 'marea') { open('marea') } if (flow) act.view(); past = { top: at, n: at }; sel.clear(); $('#range').max = at; $('#time').hidden = false; $('#tools').hidden = $('#zoom').hidden = true; scrub(at); fly(fitTo({ x: -60, y: -280, w: 2180, h: 1880 })) }
  else if (!on && past) { clearInterval(playing); playing = 0; $('#playb').innerHTML = I('play'); const p = past; past = null; S = clone(log[p.top].s); $('#time').hidden = true; $('#tools').hidden = $('#zoom').hidden = false; animate(render) }
}

/* What the shelf holds */
function drawShelf() {
  const tab = (k, i, l) => `<button class="b1" role="tab" data-tab="${k}" aria-selected="${shelf === k}">${i}${l}</button>`
  let h = ''
  if (shelf === 'in') h = S.inbox.map((o, n) => `<div class="card" data-out="in:${n}" tabindex="0">${o.type === 'img' ? `<img src="${esc(src(o))}" alt="">` : `<div class="t-note c-${o.c}">${esc(o.text)}</div>`}</div><h3 style="margin:-4px 3px 4px;font-weight:400">${esc(o.from)}</h3>`).join('') || '<h3>Tutto a posto.</h3>'
  if (shelf === 'todo') { const g = [['In ritardo', t => t.due != null && t.due < 0], ['Oggi', t => t.due === 0], ['Prossimi giorni', t => t.due > 0], ['Senza data', t => t.due == null && !t.done], ['Fatti', t => t.done]], left = new Set(Object.keys(S.tasks).filter(k => wallOf(k)))
    h = g.map(([n, f]) => { const l = [...left].filter(k => (n === 'Fatti' || !S.tasks[k].done) && f(S.tasks[k])); l.forEach(k => left.delete(k)); return l.length ? `<h3 class="${n === 'In ritardo' ? 'late' : ''}">${n}</h3>${l.map(k => `<div class="card" data-out="task:${k}" style="padding:7px 11px">${taskRow(k, wallOf(k)[1].name)}</div>`).join('')}` : '' }).join('') }
  if (shelf === 'read') h = READ.map((o, n) => `<div class="card" data-out="read:${n}" tabindex="0"><div class="t-link">${kinds.link(o)}</div></div>`).join('')
  $('#shelf .tabs').innerHTML = tab('in', I('tray'), 'Arrivi') + tab('todo', M('opentodo'), 'Task') + tab('read', M('read'), 'Read'); const b = $('#shelfb'), y = b.scrollTop; b.innerHTML = h; b.scrollTop = y
}
function take(key, x, y) {
  const [k, n] = key.split(':')
  if (k === 'in') { const o = S.inbox.splice(+n, 1)[0]; o.type === 'img' ? addPic(o.k, o.w, x, y, 'Presa dagli arrivi') : add(o, x, y, 'Presa dagli arrivi') }
  if (k === 'read') add({ type: 'link', w: 320, ...READ[n] }, x, y, 'Articolo da Read')
  if (k === 'task') { const o = wallOf(n), i = Object.values(o[1].items).find(i => i.ids?.includes(n)); add({ type: 'todo', w: 320, title: i.title, ids: [n] }, x, y, 'Task sul muro') }
}
const toggle = k => { const t = S.tasks[k]; t.done = !t.done; if (past) { t.done = !t.done; return } commit(t.done ? 'Task completato' : 'Task riaperto') }
let toastT; const toast = (t, undo) => { const e = $('#toast'); e.innerHTML = esc(t) + (undo ? '<button data-do="undo">Annulla</button>' : ''); e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => e.hidden = true, 3200) }

/* Presenting: each section is a scene */
let sc = 0
function scene(n) { const z = scenes(), all = [null, ...z]; sc = clamp(n, 0, all.length - 1); const s = all[sc]; show = s ? new Set([s.id, ...inside(s).map(i => i.id)]) : new Set(Object.keys(W().items)); $('#show span').innerHTML = `${esc(s ? s.title : W().name)}<small>${sc + 1} di ${all.length}</small>`; render(); fly(fitTo(s ? rect(s) : bounds(Object.values(W().items)), 40, 2), 900) }
function present(on) { if (on) { closeFind(); time(false); if (flow) act.view(); sel.clear(); document.body.classList.add('present'); $('#show').hidden = false; stage.requestFullscreen?.().catch(() => {}); show = new Set(); scene(0) } else if (show) { show = null; document.body.classList.remove('present'); $('#show').hidden = true; if (document.fullscreenElement) document.exitFullscreen(); render(); fitAll() } }

const act = {
  note: () => newNote(), image: () => $('#file').click(), pen: () => { pen = !pen; sel.clear(); render() }, tidy: () => tidy(), hue: () => tidy('hue'),
  todo: () => { const k = uid(); S.tasks[k] = task('Nuovo task', 0); const id = add({ type: 'todo', w: 300, title: 'Da fare', ids: [k] }); commit('Lista di task aggiunta'); if (!flow) edit(id) },
  wall: () => { const k = uid(); S.walls[k] = { name: 'Nuovo muro', up: cur, items: {}, lines: [] }; S.walls[k].items[k + 'n'] = { id: k + 'n', type: 'note', big: 1, w: 640, x: 0, y: 0, text: '# Nuovo muro' }; const id = add({ type: 'wall', w: 380, h: 270, to: k }); commit('Nuovo muro'); if (!flow) edit(id) },
  zone: () => { const id = add({ type: 'zone', w: 620, h: 440, title: 'Sezione' }); commit('Sezione aggiunta'); if (!flow) edit(id) },
  group: () => { const l = [...sel].map(it).filter(i => i.type !== 'zone'), b = bounds(l), id = add({ type: 'zone', w: b.w + 44, h: b.h + 88, title: 'Sezione' }, b.x - 22, b.y - 66); commit('Sezione aggiunta'); edit(id) },
  find: () => { if (past) time(false); $('#find').hidden = false; $('#q').focus(); find() }, time: () => time(!past), play: () => present(true),
  shelf: () => { shelf = shelf ? null : 'todo'; $('#shelf').hidden = !shelf; render(); if (!flow && !phone.matches) fitAll() }, menu: () => { $('#side').classList.toggle('off'); if (!phone.matches) fitAll(0) },
  view: () => { flow = !flow; sel.clear(); render(); if (!flow) fitAll(0) }, undo: () => { time(false); go(at - 1) }, redo: () => go(at + 1), fit: () => fitAll(),
  in: () => zoomAt(view().w / 2, view().h / 2, 1.3), out: () => zoomAt(view().w / 2, view().h / 2, 1 / 1.3), enter: () => visit(it([...sel][0]).to),
  del: () => { const n = sel.size + !!lineSel; if (!n) return; for (const id of sel) delete W().items[id]; W().lines = W().lines.filter(l => l.id !== lineSel && it(l.a) && it(l.b)); sel.clear(); lineSel = null; animate(() => commit(n > 1 ? `${n} card eliminate` : 'Eliminata')); toast(n > 1 ? `${n} eliminate` : 'Eliminata', 1) },
  dup: () => { const ids = []; for (const i of [...sel].map(it)) { if (i.type === 'wall') continue; const id = uid(); W().items[id] = { ...clone(i), id, x: i.x + 28, y: i.y + 28 }; ids.push(id) } if (ids.length) { sel = new Set(ids); commit('Duplicata') } },
  palette: () => { const i = it([...sel][0]); add({ type: 'pal', w: i.w, h: 100, c: palette(i) }, i.x, i.y + i.h + 14); animate(() => commit('Palette presa da un’immagine')) },
  like: () => { const c = palette(it([...sel][0])).split(' ')[0]; act.find(); dot = c; find() },
  tasks: () => { const i = it([...sel][0]), l = i.text.split('\n').map(s => s.trim()).filter(Boolean), head = l[0].startsWith('# '), rows = (head ? l.slice(1) : l).map(s => s.replace(/^[-#] /, '')); const ids = (rows.length ? rows : [l[0].slice(2)]).map(t => { const k = uid(); S.tasks[k] = task(t, 0); return k }); W().items[i.id] = { id: i.id, type: 'todo', x: i.x, y: i.y, w: Math.max(300, i.w), title: head && rows.length ? l[0].slice(2) : 'Da fare', ids }; commit('Nota diventata task'); shelf = 'todo'; $('#shelf').hidden = false; render(); toast(ids.length > 1 ? `${ids.length} task, anche in OpenTodo` : 'Ora è un task, anche in OpenTodo', 1) },
  restore: () => { const s = clone(log[past.n].s), l = log[past.n].label; time(false); S = s; animate(() => commit(`Tornato a: ${l}`)); fitAll(); toast('Il muro è tornato com’era', 1) },
  replay: () => { if (playing) { clearInterval(playing); playing = 0 } else { let n = past.n >= past.top ? 0 : past.n + 1; scrub(n); playing = setInterval(() => { if (++n > past.top) { clearInterval(playing); playing = 0; $('#playb').innerHTML = I('play'); return } scrub(n) }, 950) } $('#playb').innerHTML = I(playing ? 'pause' : 'play') },
  endtime: () => time(false), prev: () => scene(sc - 1), next: () => scene(sc + 1), endshow: () => present(false),
  add: () => { const m = $('#addm'); m.hidden = !m.hidden },
  export: async () => { const n = Object.values(W().items).map(i => { const r = rect(i), b = { id: i.id, x: r.x, y: r.y, width: r.w, height: Math.round(r.h) }; return i.type === 'img' ? { ...b, type: 'file', file: src(i) } : i.type === 'zone' ? { ...b, type: 'group', label: i.title } : i.url ? { ...b, type: 'link', url: i.url } : { ...b, type: 'text', text: i.type === 'todo' ? `## ${i.title}\n` + i.ids.map(k => `- [${S.tasks[k].done ? 'x' : ' '}] ${S.tasks[k].t}`).join('\n') : i.text || (i.hl ? `## ${i.title}\n> ${i.hl}` : words(i) || i.c || 'Schizzo') } })
    try { await navigator.clipboard.writeText(JSON.stringify({ nodes: n, edges: W().lines.map(l => ({ id: l.id, fromNode: l.a, toNode: l.b, label: l.t })) }, null, 2)); toast('Copiato come JSON Canvas: si apre in Obsidian') } catch { toast('Il browser non lascia copiare') } },
}

/* Pointers */
const pts = new Map(); let dragging = null, space = false, pinch = null
const here = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }, toW = ([x, y]) => [(x - cam.x) / cam.z, (y - cam.y) / cam.z]
stage.addEventListener('pointerdown', e => {
  if (e.target.closest('.float, #top, #show, #flow, #toast') || (editing && e.target.closest('[contenteditable]:not([contenteditable=false])'))) return
  if (editing) document.activeElement.blur()
  $('#addm').hidden = true; if (phone.matches) $('#side').classList.add('off')
  const p = here(e); pts.set(e.pointerId, p)
  if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; if (dragging?.undo) dragging.undo(); dragging = null; return }
  if (pts.size > 2) return
  const w = toW(p), card = e.target.closest('#world > .it'), id = card?.dataset.id, touch = e.pointerType === 'touch'
  if (e.button === 1 || space || show || past || (touch && !card && !pen && !e.target.closest('.h'))) dragging = { k: 'pan', c: { ...cam }, p, clear: 1 }
  else if (e.button) { pts.delete(e.pointerId); return }
  else if (pen) dragging = { k: 'pen', pts: [w] }
  else if (e.target.id === 'hs') { const i = it([...sel][0]); dragging = { k: 'size', i, r: rect(i), w } }
  else if (e.target.id === 'hl') dragging = { k: 'line', a: [...sel][0], w }
  else if (e.target.closest('[data-task]')) { pts.delete(e.pointerId); return }
  else if (e.target.dataset.line) { lineSel = e.target.dataset.line; sel.clear(); render(); pts.delete(e.pointerId); return }
  else if (id) {
    lineSel = null; if (e.shiftKey) { sel.has(id) ? sel.delete(id) : sel.add(id) } else if (!sel.has(id)) sel = new Set([id])
    const set = new Set(sel); for (const s of sel) if (it(s)?.type === 'zone') inside(it(s)).forEach(i => set.add(i.id))
    const items = [...set].map(it), from = items.map(i => [i.x, i.y]); dragging = { k: 'move', w, p, items, from, undo: () => { items.forEach((i, n) => [i.x, i.y] = from[n]); render() } }; render()
  } else { lineSel = null; dragging = { k: 'lasso', w, p, keep: e.shiftKey ? new Set(sel) : new Set() }; if (!e.shiftKey) sel.clear(); render() }
  flying++; stage.setPointerCapture(e.pointerId); if (dragging.k === 'pan') stage.classList.add('grabbing')
})
stage.addEventListener('pointermove', e => {
  if (!pts.has(e.pointerId)) return; const p = here(e); pts.set(e.pointerId, p)
  if (pinch && pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; cam.x += m[0] - pinch.m[0]; cam.y += m[1] - pinch.m[1]; zoomAt(...m, d / pinch.d); pinch = { d, m }; return }
  const g = dragging; if (!g) return; const w = toW(p)
  if (g.k === 'pan') { cam.x = g.c.x + p[0] - g.p[0]; cam.y = g.c.y + p[1] - g.p[1]; g.far ||= Math.hypot(p[0] - g.p[0], p[1] - g.p[1]) > 5; return look() }
  if (g.k === 'pen') { g.pts.push(w); let t = $('#lines .now'); if (!t) { t = document.createElementNS('http://www.w3.org/2000/svg', 'path'); t.setAttribute('class', 'now'); t.style.cssText = 'stroke:var(--text);stroke-width:4;stroke-linejoin:round'; $('#lines').append(t) } return t.setAttribute('d', smooth(g.pts)) }
  if (g.k === 'size') { const i = g.i, nw = Math.max(90, Math.round(g.r.w + w[0] - g.w[0])); if (i.type === 'ink') { i.vw ||= g.r.w; i.vh ||= g.r.h } if (['img', 'ink'].includes(i.type)) i.h = Math.round(g.r.h * nw / g.r.w); else if (['zone', 'wall', 'pal'].includes(i.type)) i.h = Math.max(70, Math.round(g.r.h + w[1] - g.w[1])); i.w = nw; g.far = 1; return render() }
  if (g.k === 'line') { const t = under(e, g.a); document.querySelectorAll('.hit').forEach(n => n.classList.remove('hit')); if (t) els.get(t).classList.add('hit'); g.to = t; g.end = w; lines(); const c = curve(rect(it(g.a)), t ? rect(it(t)) : { x: w[0], y: w[1], w: 0, h: 0 }); return $('#lines').insertAdjacentHTML('beforeend', `<path class="on" d="${c.d}"/>`) }
  if (g.k === 'lasso') { const a = [Math.min(g.p[0], p[0]), Math.min(g.p[1], p[1])], z = [Math.abs(p[0] - g.p[0]), Math.abs(p[1] - g.p[1])]; Object.assign($('#lasso').style, { left: a[0] + 'px', top: a[1] + 'px', width: z[0] + 'px', height: z[1] + 'px' }); $('#lasso').hidden = false
    const [x, y] = toW(a), X = x + z[0] / cam.z, Y = y + z[1] / cam.z; sel = new Set(g.keep); for (const i of Object.values(W().items)) { const r = rect(i); if (i.type === 'zone' ? r.x > x && r.y > y && r.x + r.w < X && r.y + r.h < Y : r.x < X && r.x + r.w > x && r.y < Y && r.y + r.h > y) sel.add(i.id) } els.forEach((n, id) => n.classList.toggle('sel', sel.has(id))); return }
  if (!g.far && Math.hypot(p[0] - g.p[0], p[1] - g.p[1]) < 5) return
  g.far = 1; let dx = w[0] - g.w[0], dy = w[1] - g.w[1]
  g.items.forEach((i, n) => { i.x = g.from[n][0] + dx; i.y = g.from[n][1] + dy })
  const mine = new Set(g.items.map(i => i.id)), b = bounds(g.items), t = 7 / cam.z, best = { x: [t], y: [t] }; document.querySelectorAll('.guide').forEach(n => n.remove())
  if (!e.altKey) { for (const o of Object.values(W().items)) if (!mine.has(o.id)) { const r = rect(o); for (const [ax, sz] of [['x', 'w'], ['y', 'h']]) for (const m of [b[ax], b[ax] + b[sz] / 2, b[ax] + b[sz]]) for (const q of [r[ax], r[ax] + r[sz] / 2, r[ax] + r[sz]]) if (Math.abs(q - m) < best[ax][0]) best[ax] = [Math.abs(q - m), q - m, q, r] }
    dx = best.x[1] || 0; dy = best.y[1] || 0; for (const ax of ['x', 'y']) if (best[ax][3]) { const [, , q, r] = best[ax], o = ax === 'x' ? 'y' : 'x', s = ax === 'x' ? 'h' : 'w', a = Math.min(b[o], r[o]), z = Math.max(b[o] + b[s], r[o] + r[s]), d = document.createElement('i'); d.className = 'guide'; d.style.cssText = ax === 'x' ? `left:${q}px;top:${a}px;width:${1.4 / cam.z}px;height:${z - a}px` : `top:${q}px;left:${a}px;height:${1.4 / cam.z}px;width:${z - a}px`; world.append(d) } }
  g.items.forEach(i => { i.x = Math.round(i.x + dx); i.y = Math.round(i.y + dy); const n = els.get(i.id); n.style.transform = `translate(${i.x}px,${i.y}px)`; n.style.zIndex = i.type === 'zone' ? 0 : 5; if (sel.has(i.id)) n.classList.add('drag') }); lines(); ctx()
})
const under = (e, not) => document.elementsFromPoint(e.clientX, e.clientY).map(n => n.closest?.('#world > .it')).find(n => n && n.dataset.id !== not && it(n.dataset.id)?.type !== 'zone')?.dataset.id
const smooth = p => p.length < 3 ? `M${p[0]}L${p.at(-1)}` : `M${p[0].map(Math.round)}` + p.slice(1, -1).map((q, n) => `Q${q.map(Math.round)} ${Math.round((q[0] + p[n + 2][0]) / 2)} ${Math.round((q[1] + p[n + 2][1]) / 2)}`).join('')
function up(e) {
  if (!pts.delete(e.pointerId)) return; if (pinch) { if (!pts.size) pinch = null; return }
  const g = dragging; dragging = null; stage.classList.remove('grabbing'); $('#lasso').hidden = true; document.querySelectorAll('.guide').forEach(n => n.remove()); if (!g) return
  if (g.k === 'pan') { if (g.clear && !g.far && sel.size) { sel.clear(); render() } return }
  if (g.k === 'pen') { if (g.pts.length < 3) return lines(); const xs = g.pts.map(p => p[0]), ys = g.pts.map(p => p[1]), x = Math.min(...xs), y = Math.min(...ys); add({ type: 'ink', w: Math.max(8, Math.round(Math.max(...xs) - x)), h: Math.max(8, Math.round(Math.max(...ys) - y)), d: [smooth(g.pts.map(p => [p[0] - x, p[1] - y]))] }, x, y); sel.clear(); return commit('Disegno') }
  if (g.k === 'line') { if (!g.end) return; let to = g.to; if (!to && Math.hypot(g.end[0] - g.w[0], g.end[1] - g.w[1]) > 40) { to = add({ type: 'note', w: 240, text: '' }, g.end[0], g.end[1] - 24); W().lines.push({ id: uid(), a: g.a, b: to }); render(); return edit(to) } if (to) { W().lines.push({ id: uid(), a: g.a, b: to }); commit('Card collegate') } else render(); return }
  if (g.k === 'lasso') return render(); if (g.far) return commit(g.k === 'size' ? 'Dimensione cambiata' : 'Spostata'); render()
}
stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up)
stage.addEventListener('dblclick', e => { if (show || past || pen || e.target.closest('.float, #top, #flow, [data-task], [contenteditable]:not([contenteditable=false])')) return
  const l = e.target.dataset.line, id = under(e) || e.target.closest('#world > .t-zone h2')?.parentNode.dataset.id
  if (l) return; if (!id) return newNote(...toW(here(e)).map((v, n) => v - (n ? 20 : 20))); const i = it(id); i.type === 'wall' ? visit(i.to) : i.type === 'img' ? fly(fitTo(rect(i), 60, 3)) : edit(id) })
stage.addEventListener('wheel', e => { if (e.target.closest('.float, #flow')) return; e.preventDefault(); if (show) return; const p = here(e); if (e.ctrlKey || e.metaKey) zoomAt(...p, Math.exp(-clamp(e.deltaY, -60, 60) * .011)); else { flying++; cam.x -= e.shiftKey ? e.deltaY : e.deltaX; cam.y -= e.shiftKey ? 0 : e.deltaY; look() } }, { passive: false })

/* Things dragged off the shelf */
$('#shelf').addEventListener('pointerdown', e => { const c = e.target.closest('[data-out]'); if (!c || e.target.closest('[data-task]') || e.button) return; const s = [e.clientX, e.clientY], key = c.dataset.out; let g
  const mv = m => { if (!g && Math.hypot(m.clientX - s[0], m.clientY - s[1]) > 7) { g = c.cloneNode(true); g.className = 'ghost'; g.style.width = c.offsetWidth * .8 + 'px'; document.body.append(g) } if (g) { g.style.left = m.clientX - 40 + 'px'; g.style.top = m.clientY - 24 + 'px' } }
  const end = m => { removeEventListener('pointermove', mv); removeEventListener('pointerup', end); removeEventListener('pointercancel', stop); if (g) { g.remove(); if (document.elementFromPoint(m.clientX, m.clientY)?.closest('#stage') && !past) { const [x, y] = toW(here(m)); take(key, x - 40 / cam.z, y - 24 / cam.z) } } else if (!past) { take(key); toast('Sul muro', 1) } }
  const stop = () => { g?.remove(); removeEventListener('pointermove', mv); removeEventListener('pointerup', end); removeEventListener('pointercancel', stop) }
  addEventListener('pointermove', mv); addEventListener('pointerup', end); addEventListener('pointercancel', stop) })

document.addEventListener('click', e => { const t = e.target.closest('[data-do],[data-wall],[data-task],[data-tab],[data-goto],[data-dot]'); if (!t) { const c = e.target.closest('#flow [data-id]'); if (c && !editing) { const i = it(c.dataset.id); i.type === 'note' ? edit(i.id) : i.type === 'wall' ? (open(i.to), $('#flow').scrollTop = 0) : i.type === 'img' ? visit(cur, i.id) : 0 } return }
  const d = t.dataset
  if (d.do) { if (d.do.startsWith('color:')) { const i = it([...sel][0]); i.c = d.do.slice(6); return commit('Colore cambiato') } if (t.closest('#addm')) $('#addm').hidden = true; act[d.do]() }
  else if (d.wall) { time(false); closeFind(); if (phone.matches) $('#side').classList.add('off'); if (flow) { open(d.wall); $('#flow').scrollTop = 0 } else if (d.wall !== cur) visit(d.wall); else fitAll() }
  else if (d.task) toggle(d.task); else if (d.tab) { shelf = d.tab; drawShelf() } else if (d.dot) { dot = dot === d.dot ? null : d.dot; $('#q').value = ''; find() }
  else if (d.goto) { const [k, id] = d.goto.split(':'); closeFind(); sel = new Set(); visit(k, id).then(() => { sel = new Set([id]); render() }) } })
$('#q').addEventListener('input', () => { dot = null; find() })
$('#q').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') closeFind(); if (e.key === 'Enter' && first) { const [k, i] = first; closeFind(); visit(k, i.id).then(() => { sel = new Set([i.id]); render() }) } })
$('#range').addEventListener('input', e => { clearInterval(playing); playing = 0; $('#playb').innerHTML = I('play'); scrub(+e.target.value) })
$('#file').addEventListener('change', e => { files([...e.target.files]); e.target.value = '' })
addEventListener('dragover', e => { e.preventDefault(); $('#drop').hidden = false }); addEventListener('dragleave', e => { if (!e.relatedTarget) $('#drop').hidden = true })
addEventListener('drop', e => { e.preventDefault(); $('#drop').hidden = true; if (past || show) return; const p = toW(here(e)); if (e.dataTransfer.files.length) files([...e.dataTransfer.files], ...p); else paste(e.dataTransfer.getData('text/plain'), ...p) })
addEventListener('paste', e => { if (editing || past || show || e.target.tagName === 'INPUT') return; e.clipboardData.files.length ? files([...e.clipboardData.files]) : paste(e.clipboardData.getData('text/plain')) })
addEventListener('keydown', e => {
  if (editing || e.target.tagName === 'INPUT') return; const k = e.key.toLowerCase(), c = e.metaKey || e.ctrlKey, stop = f => { e.preventDefault(); f() }
  if (show) { if (['arrowright', ' ', 'enter'].includes(k)) stop(act.next); if (k === 'arrowleft') stop(act.prev); if (k === 'escape') present(false); return }
  if (c && k === 'z') return stop(e.shiftKey ? act.redo : act.undo); if (c && k === 'k') return stop(act.find)
  if (past) { if (k === 'escape') time(false); if (k === 'arrowleft') stop(() => scrub(Math.max(0, past.n - 1))); if (k === 'arrowright') stop(() => scrub(Math.min(past.top, past.n + 1))); return }
  if (c && k === 'd') return stop(act.dup); if (c && k === 'a') return stop(() => { sel = new Set(Object.keys(W().items)); render() }); if (c) return
  if (k === ' ' && !e.target.closest('button')) return stop(() => { space = true; stage.classList.add('grab') })
  if (k.startsWith('arrow') && sel.size) return stop(() => { const s = e.shiftKey ? 20 : 2; for (const i of [...sel].map(it)) { i.x += k.endsWith('right') ? s : k.endsWith('left') ? -s : 0; i.y += k.endsWith('down') ? s : k.endsWith('up') ? -s : 0 } commit('Spostata') })
  if (k === 'enter' && sel.size === 1 && !e.target.closest('button')) return stop(() => { const i = it([...sel][0]); i.type === 'wall' ? visit(i.to) : edit(i.id) })
  if (k === 'escape') { if (!$('#find').hidden) return closeFind(); pen = false; $('#addm').hidden = true; if (sel.size) { sel.clear(); return render() } if (S.walls[cur].up) return visit(S.walls[cur].up); return render() }
  const m = { n: 'note', t: 'tidy', c: 'hue', p: 'pen', '/': 'find', h: 'time', o: 'shelf', delete: 'del', backspace: 'del', 0: 'fit', '+': 'in', '=': 'in', '-': 'out' }[k]; if (m) stop(act[m])
})
addEventListener('keyup', e => { if (e.key === ' ') { space = false; stage.classList.remove('grab') } })
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && show && fsWas) present(false); fsWas = !!document.fullscreenElement; if (show) setTimeout(() => scene(sc), 60) }); let fsWas = false
phone.addEventListener('change', () => { flow = phone.matches; $('#side').classList.toggle('off', phone.matches); render(); fitAll(0) })

/* Start */
document.querySelectorAll('[data-i]').forEach(n => n.insertAdjacentHTML('afterbegin', I(n.dataset.i))); document.querySelectorAll('[data-m]').forEach(n => n.insertAdjacentHTML('afterbegin', M(n.dataset.m)))
if (phone.matches) $('#side').classList.add('off')
render(); (document.fonts?.ready || Promise.resolve()).then(() => { Object.keys(S.walls).forEach(measure); render(); fitAll(0) })
window.wall = { get state() { return S }, get cam() { return cam }, get cur() { return cur }, act, log } // for the check script
}
