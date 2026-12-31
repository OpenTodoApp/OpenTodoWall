// Sample content. Nothing here is saved or sent anywhere.
const day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d }
const pic = (id, k, x, y, w, o) => ({ id, type: 'img', k, x, y, w, h: Math.round(w * IMG[k].h / IMG[k].w), ...o })
const box = (id, type, x, y, w, o) => ({ id, type, x, y, w, ...o })

const task = (t, due, o) => ({ t, due, done: false, ...o })
const TASKS = {
  k1: task('Scegliere la carta del manifesto', 0),
  k2: task('Mandare il file in tipografia', 3),
  k3: task('Prova colore su carta usomano', -1),
  k4: task('Schizzo approvato', null, { done: true }),
  k5: task('Permesso del porto per il molo', 0),
  k6: task('Misurare il pontile con Ada', 5),
  k7: task('Confermare il quartetto di venerdì', 2),
  k8: task('Chiedere la scheda tecnica audio', 6),
  k9: task('Preventivo per le 40 lanterne', 1),
  k10: task('Corrente a prua: serve un quadro da 32 A?', 4),
  k11: task('Campioni di tessuto per le tende', 0),
  k12: task('Chiamare il falegname', 8),
}

const WALLS = {
  marea: { name: 'Festival Marea', items: [
    box('z1', 'zone', 0, 0, 1180, { h: 862, title: 'Direzione visiva' }),
    box('z2', 'zone', 1240, 0, 820, { h: 862, title: 'Manifesto' }),
    box('z3', 'zone', 0, 922, 1180, { h: 620, title: 'Palco e spazi' }),
    box('z4', 'zone', 1240, 922, 820, { h: 620, title: 'Programma' }),
    box('hero', 'note', 6, -200, 900, { big: 1, text: '# Festival Marea\nTre sere di musica sul molo, 18–20 giugno 2027.\nTutto quello che serve per arrivarci è su questo muro.' }),
    pic('wave', 'wave', 22, 66, 460),
    pic('fern', 'fern', 502, 66, 230),
    box('n1', 'note', 752, 66, 406, { text: '# Un blu solo, ma vero\nQuello delle cianografie: nasce dal sole e dall’acqua. Il resto è carta, sabbia e un filo di ruggine.' }),
    box('pal', 'pal', 752, 236, 406, { h: 118, c: '#054372 #396d8e #779fb0 #e3d3b5 #8c3824' }),
    pic('ril', 'rilievo', 752, 374, 406),
    pic('fan', 'fan', 22, 401, 360),
    pic('cliff', 'cliff', 402, 401, 330),
    pic('ferry', 'ferry', 22, 672, 220),
    box('n2', 'note', 262, 688, 310, { c: 'pink', text: 'Niente ancore, niente gabbiani, niente corde.\nSe sembra un ristorante di pesce, si rifà.' }),
    pic('golfo', 'golfo', 592, 688, 210),
    pic('moth', 'moth', 822, 693, 336),
    pic('gui', 'chitarra', 22, 66, 300, { X: 1240 }),
    pic('sir', 'sirene', 342, 66, 456, { X: 1240 }),
    box('td1', 'todo', 1582, 430, 456, { title: 'Stampa del manifesto', ids: ['k3', 'k1', 'k2', 'k4'] }),
    box('ink', 'ink', 1282, 592, 240, { h: 236, d: ['M12 8C70 4 160 6 214 10c4 70 2 150 0 218-70 4-140 2-204-2C8 150 8 70 12 8Z', 'M150 62a24 24 0 1 1-2 -1', 'M20 146c22-26 40-26 58-4s38 22 56-2 40-24 72 4', 'M22 170c20-22 40-22 56-2s40 20 58-2 38-20 70 2', 'M34 30c10-6 14 12 24 4s16 8 26 0M36 48c14-4 30 4 40-2', 'M60 204c30-4 70 2 110-2'] }),
    box('n3', 'note', 1582, 668, 456, { c: 'yellow', text: '# Idea\nLa luna del manifesto è un buco nella carta: di sera, appeso ai lampioni, si accende da solo.' }),
    box('w1', 'wall', 22, 988, 560, { h: 424, to: 'palco' }),
    pic('spi', 'spiaggia', 602, 988, 556),
    box('td2', 'todo', 22, 1430, 560, { title: 'Molo', ids: ['k5', 'k6'] }),
    box('n4', 'note', 602, 1338, 280, { c: 'blue', text: '# Pubblico\n- 400 seduti sulla spiaggia\n- 60 in barca, con la radio\n- niente transenne' }),
    pic('pon', 'pontile', 902, 1338, 256),
    box('ln1', 'link', 1262, 988, 380, { title: 'Ascoltare dall’acqua: perché il suono corre più lontano di sera', src: 'Letto in Read, 9 min', hl: 'Dopo il tramonto l’aria fresca resta sull’acqua e piega il suono verso il basso: a duecento metri si sente come a cinquanta.' }),
    box('n5', 'note', 1662, 988, 376, { text: '# Le tre sere\n- Venerdì: quartetto d’archi, luci spente\n- Sabato: chitarre, ballo sul molo\n- Domenica: coro all’alba, colazione' }),
    pic('mus', 'musica', 422, 0, 178, { X: 1240, Y: 1172 }),
    pic('nau', 'nautilo', 620, 0, 178, { X: 1240, Y: 1172 }),
    box('n6', 'note', 1262, 1330, 380, { c: 'green', text: '# Se piove\nSi suona sotto la loggia del mercato del pesce. Le stesse lanterne, appese alle travi.' }),
    box('td3', 'todo', 1262, 1196, 380, { title: 'Artisti', ids: ['k7', 'k8'] }),
  ].map(({ X = 0, Y = 0, ...i }) => ({ ...i, x: i.x + X, y: i.y + Y })), lines: [
    { id: 'l1', a: 'pal', b: 'gui', t: 'stesso blu' }, { id: 'l2', a: 'w1', b: 'td2' }, { id: 'l3', a: 'ln1', b: 'n4', t: 'ecco perché le barche' }, { id: 'l4', a: 'ink', b: 'n3' },
  ] },
  palco: { name: 'Palco sul molo', up: 'marea', items: [
    pic('bar', 'barca', 0, 0, 520),
    box('p1', 'note', 540, 0, 400, { text: '# Il palco è una barca\nOrmeggiata in fondo al molo, prua verso la spiaggia. Chi suona ha il mare alle spalle.' }),
    pic('mar', 'mare', 540, 156, 400),
    box('p2', 'todo', 0, 396, 520, { title: 'Luce', ids: ['k9', 'k10'] }),
    pic('ara', 'arai', 0, 546, 250),
    box('p3', 'pal', 270, 546, 250, { h: 118, c: '#2f1818 #583b37 #b3917d #dfbea5' }),
    box('p4', 'note', 540, 502, 400, { c: 'yellow', text: 'Quaranta lanterne sull’acqua, una ogni quattro metri. Si accendono da riva verso il palco.' }),
  ], lines: [{ id: 'pl1', a: 'p4', b: 'p2' }] },
  casa: { name: 'Casa al mare', items: [
    pic('se', 'seta', 0, 0, 300), pic('li', 'lily', 320, 0, 420),
    box('c1', 'note', 760, 0, 300, { text: '# Soggiorno\nVerde e ottone, poco altro. Le tende fino a terra.' }),
    box('c2', 'todo', 760, 170, 300, { title: 'Tende', ids: ['k11', 'k12'] }),
    pic('cr', 'croquet', 320, 423, 420),
  ], lines: [{ id: 'cl1', a: 'se', b: 'c2' }] },
}

const INBOX = [
  { type: 'note', w: 260, c: 'yellow', text: 'E se il biglietto fosse una cartolina da spedire?', from: 'Dal telefono, ieri' },
  { type: 'img', k: 'arai', w: 300, from: 'Condivisa da una pagina, lunedì' },
  { type: 'img', k: 'mare', w: 300, from: 'Foto dal telefono, domenica' },
]
const READ = [
  { title: 'Un manifesto si legge in tre secondi', src: 'Read, 6 min', hl: 'Se togli una cosa e nessuno se ne accorge, non doveva esserci.' },
  { title: 'Come si faceva una cianografia', src: 'Read, 4 min', hl: 'Bastano due sali di ferro, un foglio e un’ora di sole. L’acqua fa il resto.' },
  { title: 'Luci basse: illuminare senza accecare', src: 'Read, 11 min', hl: 'Una fonte sotto il metro d’altezza fa sembrare più grande tutto ciò che sta sopra.' },
]
// How the first wall came to be: which cards were there after each step, and when.
const PAST = [
  [-27, 'Primo appunto', ['hero']],
  [-26, '3 immagini aggiunte', ['wave', 'fan', 'spi']],
  [-24, 'Nota aggiunta', ['n5']],
  [-21, '4 immagini aggiunte', ['fern', 'cliff', 'ferry', 'golfo']],
  [-19, 'Articolo da Read', ['ln1']],
  [-16, 'Schizzo del manifesto', ['ink', 'gui']],
  [-14, 'Palette presa dalle immagini', ['pal', 'n1']],
  [-12, 'Nuovo muro: Palco sul molo', ['w1', 'pon', 'n4']],
  [-9, '3 liste di task', ['td1', 'td2', 'td3']],
  [-6, '5 immagini aggiunte', ['ril', 'moth', 'sir', 'mus', 'nau']],
  [-2, 'Riordinato in sezioni', ['z1', 'z2', 'z3', 'z4', 'n2', 'n3', 'n6']],
]
