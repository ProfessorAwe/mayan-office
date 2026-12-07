// Builds hooks/scene.ts: the 16-bit Mayan office as pixel-art SVG.
// v2: top-down 3/4 view, 2x detail, auto-shaded sprites.
// Run with: node art/build-scene.mjs   (from the mod folder)
// Sprites are drawn on pixel grids, shaded (light from the left), outlined,
// then emitted as one compact <path> per color to stay under the 131,072-char limit.

import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

// ---------- color helpers ----------
const hex = n => n.toString(16).padStart(2, '0')
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => hex(Math.round(v + (y[i] - v) * t))).join('') }
const lo = c => mix(c, '#0a0604', 0.3)
const hi = c => mix(c, '#fff4dc', 0.16)

const K = '#140d09' // outline
const HAIR = '#16100e', HAIR_HI = '#3b2f2d'
const WHITE = '#ece3cf', CREAM = '#ddd0b2', PAPER = '#f0e8d2', PAPER_D = '#c9bea2'
const RED = '#c0392b', PINK = '#d63a7a', ORANGE = '#e07b28', YELLOW = '#f0c23e', TEAL = '#24a89c', PURPLE = '#7b4bb0', GREEN = '#3c9a68'
const JADE = '#3c9a68', JADE_D = '#24623f', GOLD = '#d6a23c', GOLD_D = '#93691f'
const QUETZAL = '#22b36b', QUETZAL_D = '#127a44'
const WOOD = '#6b4529', WOOD_D = '#3f2718', STONE = '#b9a886', STONE_D = '#7f6f55', CARVE = '#4d4232'
const RAINBOW = [PINK, ORANGE, YELLOW, TEAL, PURPLE]

// ---------- pixel grid ----------
class Grid {
  constructor(w, h) { this.w = w; this.h = h; this.px = Array.from({ length: h }, () => Array(w).fill(null)) }
  set(x, y, c) { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y][x] = c }
  get(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.px[y][x] : null }
  rect(x, y, w, h, c) { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, c) }
  ellipse(cx, cy, rx, ry, c) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      if (((x - cx) / (rx + 0.3)) ** 2 + ((y - cy) / (ry + 0.3)) ** 2 <= 1) this.set(x, y, typeof c === 'function' ? c(x, y) : c)
    }
  }
  line(x0, y0, x1, y1, c, w = 1) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1)
    for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n; this.rect(Math.round(x - (w - 1) / 2), Math.round(y - (w - 1) / 2), w, w, typeof c === 'function' ? c(i / n) : c) }
  }
  art(x, y, rows, map = {}) {
    rows.forEach((row, dy) => [...row].forEach((ch, dx) => { if (ch !== '.' && ch !== ' ') this.set(x + dx, y + dy, map[ch] ?? ch) }))
  }
  // shade listed base colors: right edge darker, left edge lighter
  shade(colors) {
    const src = this.px.map(r => r.slice())
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const c = src[y][x]
      if (!colors.includes(c)) continue
      const r1 = src[y][x + 1], r2 = src[y][x + 2], l1 = x > 0 ? src[y][x - 1] : null
      if (r1 !== c || r2 !== c) this.px[y][x] = lo(c)
      else if (l1 !== c) this.px[y][x] = hi(c)
    }
    return this
  }
  outline(c = K) {
    const add = []
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (this.px[y][x]) continue
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const v = this.get(x + dx, y + dy); return v && v !== c })) add.push([x, y])
    }
    add.forEach(([x, y]) => this.set(x, y, c))
    return this
  }
}

// Greedy rectangles, one path per color, relative moves to stay small.
function paths(g, ox = 0, oy = 0) {
  const byColor = {}
  const used = Array.from({ length: g.h }, () => Array(g.w).fill(false))
  for (let y = 0; y < g.h; y++) {
    let x = 0
    while (x < g.w) {
      const c = g.px[y][x]
      if (!c || used[y][x]) { x++; continue }
      let e = x
      while (e + 1 < g.w && g.px[y][e + 1] === c && !used[y][e + 1]) e++
      const w = e - x + 1
      let h = 1
      grow: while (y + h < g.h) { for (let xx = x; xx <= e; xx++) if (g.px[y + h][xx] !== c || used[y + h][xx]) break grow; h++ }
      for (let yy = y; yy < y + h; yy++) for (let xx = x; xx <= e; xx++) used[yy][xx] = true
      ;(byColor[c] ??= []).push([ox + x, oy + y, w, h])
      x = e + 1
    }
  }
  const n2 = (n, lead) => (n < 0 ? `${n}` : lead ? `${n}` : ` ${n}`)
  // Each color is written whichever way is shorter: filled rectangles, or
  // one-pixel-tall strokes along each row (cheap for detailed sprites).
  const runs = {}
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w;) {
    const c = g.px[y][x]
    if (!c) { x++; continue }
    let e = x
    while (e + 1 < g.w && g.px[y][e + 1] === c) e++
    ;(runs[c] ??= []).push([ox + x, oy + y, e - x + 1]); x = e + 1
  }
  let filled = '', stroked = ''
  for (const [c, rs] of Object.entries(byColor)) {
    let px = 0, py = 0, d = ''
    for (const [x, y, w, h] of rs) { d += `m${n2(x - px, true)}${n2(y - py)}h${w}v${h}h-${w}`; px = x; py = y + h }
    let qx = 0, qy = 0, s = ''
    for (const [x, y, w] of runs[c]) { s += `m${n2(x - qx, true)}${n2(y - qy)}h${w}`; qx = x + w; qy = y }
    if (s.length + 10 < d.length) stroked += `<path stroke="${c}" d="${s}"/>`
    else filled += `<path fill="${c}" d="${d}"/>`
  }
  return filled + (stroked ? `<g fill="none" transform="translate(0 .5)">${stroked}</g>` : '')
}
const layer = (cls, g, ox, oy) => `<g class="${cls}">${paths(g, ox, oy)}</g>`

// ---------- Maya glyph blocks, carved in relief ----------
// Each sign is a mask of raised stone ('R') on a 24x24 block. Light comes
// from the top left, so raised edges facing it are lit and the far edges
// fall into shadow, like the carved panels at Palenque.
const G_FIELD = '#8c7e63', G_STONE = '#b8a98a', G_HI = '#dbcfae', G_SH = '#6e6049', G_DEEP = '#5a4e3b'
const R = 'R'
function roundRing(m, x, y, w, h, t) {
  m.rect(x + 1, y, w - 2, h, R); m.rect(x, y + 1, w, h - 2, R)
  m.rect(x + t + 1, y + t, w - 2 * t - 2, h - 2 * t, null); m.rect(x + t, y + t + 1, w - 2 * t, h - 2 * t - 2, null)
}
const pedestal = m => { m.rect(4, 20, 16, 3, R); m.set(8, 21, null); m.set(15, 21, null) } // day-sign stand
const SIGNS = [
  m => { // Ajaw: the lord's day sign, a face in a cartouche
    roundRing(m, 2, 1, 20, 18, 2); pedestal(m)
    m.rect(7, 5, 10, 1, R)
    m.ellipse(9, 8.5, 1.6, 1.6, R); m.ellipse(15, 8.5, 1.6, 1.6, R)
    m.ellipse(12, 13.5, 3.2, 2.6, R); m.ellipse(12, 13.5, 1.6, 1.1, null)
  },
  m => { // K'in: the sun, a four-petaled flower
    roundRing(m, 2, 1, 20, 18, 2); pedestal(m)
    m.ellipse(12, 5.5, 1.8, 2.2, R); m.ellipse(12, 14.5, 1.8, 2.2, R); m.ellipse(7, 10, 2.2, 1.8, R); m.ellipse(17, 10, 2.2, 1.8, R)
    m.ellipse(12, 10, 1.2, 1.2, R)
  },
  m => { // Ik': wind and breath, a T-shaped opening
    roundRing(m, 2, 1, 20, 18, 2); pedestal(m)
    m.rect(5, 4, 14, 12, R); m.rect(7, 6, 10, 3, null); m.rect(11, 9, 3, 6, null)
  },
  m => { // Kaan: the sky, crossed bands in a frame
    roundRing(m, 1, 3, 22, 18, 2)
    m.line(4, 6, 19, 17, R, 2); m.line(19, 6, 4, 17, R, 2)
    m.ellipse(12, 1.5, 3, 1.3, R)
  },
  m => { // Pop: the woven mat of rulership
    roundRing(m, 1, 1, 22, 22, 2)
    const bands = [5, 10, 15]
    bands.forEach(y => m.rect(4, y, 16, 3, R))
    bands.forEach((x, j) => bands.forEach((y, i) => {
      if ((i + j) % 2 === 0) { m.rect(x, 4, 3, 16, R); m.rect(x - 1, y, 1, 3, null); m.rect(x + 3, y, 1, 3, null) }
      else { m.rect(x, y - 1, 3, 1, null); m.rect(x, y + 3, 3, 1, null) }
    }))
  },
  m => { // a lord's head in profile, headband, ear spool and topknot
    m.ellipse(13, 13, 7, 8, R); m.rect(4, 11, 4, 5, R)
    m.rect(9, 10, 3, 1, null); m.rect(5, 16, 3, 1, null)
    m.ellipse(17, 15, 2.6, 2.6, null); m.ellipse(17, 15, 1.3, 1.3, R)
    m.rect(5, 5, 15, 2, R); m.rect(6, 7, 13, 1, null)
    m.ellipse(20, 6, 3, 3, R); m.ellipse(10, 2, 2.2, 1.3, R); m.ellipse(15, 2, 2.2, 1.3, R)
  },
  m => { // a hand sign, fingers up over a beaded cuff
    m.rect(8, 9, 10, 9, R); m.rect(8, 3, 2, 6, R); m.rect(11, 2, 2, 7, R); m.rect(14, 3, 2, 6, R); m.rect(17, 5, 2, 4, R)
    m.rect(4, 11, 4, 3, R); m.rect(7, 19, 12, 3, R); m.set(10, 20, null); m.set(13, 20, null); m.set(16, 20, null)
  },
]
function cartouche(i) {
  const S = 26, g = new Grid(S, S)
  g.rect(1, 0, S - 2, S, G_FIELD); g.rect(0, 1, S, S - 2, G_FIELD)
  g.rect(1, S - 1, S - 2, 1, G_DEEP); g.rect(S - 1, 1, 1, S - 2, G_DEEP); g.rect(1, 0, S - 2, 1, G_STONE)
  const m = new Grid(24, 24)
  SIGNS[i % SIGNS.length](m)
  const up = (x, y) => m.get(x, y) === R
  for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) {
    if (up(x, y)) g.set(x + 1, y + 1, !up(x, y - 1) ? G_HI : !up(x, y + 1) ? G_SH : G_STONE)
  }
  return g
}

// ---------- people: front-facing, about 130 pixels tall ----------
const BODIES = {
  thin: { sh: 30, bw: 29, waist: 22, hip: 27, hem: 30, torso: 28, skirt: 40, arm: 7, rx: 11 },
  petite: { sh: 25, bw: 24, waist: 19, hip: 23, hem: 26, torso: 24, skirt: 31, arm: 6, rx: 11 },
  busty: { sh: 32, bw: 32, waist: 24, hip: 34, hem: 36, torso: 28, skirt: 40, arm: 7, rx: 11, bust: 1 },
  curvy: { sh: 35, bw: 37, waist: 25, hip: 46, hem: 42, torso: 28, skirt: 40, arm: 8, rx: 11, bust: 0.9, hips: true },
}
const GW = 100, GCX = 50
const IRIS = '#5a3420'

// eyes with lashes and irises, arched brows, a shaded nose, two-tone lips
function face(g, cx, cy, o) {
  const sk = o.skin, look = o.look ?? 0
  for (const [x0, flick] of [[cx - 8, -1], [cx + 3, 5]]) {
    g.rect(x0, cy - 4, 5, 1, HAIR); g.rect(x0 + 1, cy - 5, 3, 1, HAIR) // brow
    g.rect(x0, cy - 2, 5, 1, K); g.set(x0 + flick, cy - 2, K) // lash line
    g.rect(x0, cy - 1, 5, 1, WHITE)
    const ix = x0 + 1 + (look < 0 ? -1 : look > 0 ? 1 : 0) + 1
    g.set(ix, cy - 1, K); g.set(ix + (look < 0 ? -1 : 1), cy - 1, IRIS)
    g.rect(x0 + 1, cy, 3, 1, lo(sk)) // lower lid
  }
  const n = o.nose ?? 0
  if (!n) { g.rect(cx + 1, cy + 1, 1, 3, lo(sk)); g.set(cx, cy + 4, hi(sk)); g.set(cx - 1, cy + 5, lo(lo(sk))); g.set(cx + 2, cy + 5, lo(lo(sk))) }
  else { // a strong Maya nose: a high bridge from between the brows down to broad nostrils
    g.rect(cx + 1, cy - 2, n, 7, lo(sk)); g.rect(cx, cy, 1, 4, hi(sk))
    g.rect(cx - 1 - n, cy + 5, 4 + 2 * n, 1, lo(sk)); g.set(cx, cy + 5, hi(sk))
    g.set(cx - 1 - n, cy + 6, lo(lo(sk))); g.set(cx + 2 + n, cy + 6, lo(lo(sk)))
  }
  const lip = o.lip ?? mix(sk, RED, 0.45)
  g.rect(cx - 3, cy + 8, 6, 1, lo(lip)); g.rect(cx - 3, cy + 9, 6, 1, lip); g.set(cx - 1, cy + 9, hi(lip))
  g.set(cx - 4, cy + 8, lo(sk)); g.set(cx + 3, cy + 8, lo(sk))
  g.rect(cx - 9, cy + 3, 3, 1, mix(sk, RED, 0.22)); g.rect(cx + 6, cy + 3, 3, 1, mix(sk, RED, 0.22))
  g.rect(cx - 3, cy + 12, 6, 1, lo(sk))
}

function corte(g, x0, y0, w, h, o) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    if (!g.get(x, y)) continue
    const rx = x - x0, ry = y - y0
    let c = o.skirt
    if (o.pattern === 'ikat' && rx % 6 === 2 && ry % 8 < 5) c = o.skirt2
    if (o.pattern === 'plaid') { if (rx % 9 < 2) c = o.skirt2; if (ry % 9 < 2) c = o.skirt3 }
    if (o.pattern === 'motif' && rx % 8 === 3 && ry % 10 < 5) c = RAINBOW[(Math.floor(rx / 8) + Math.floor(ry / 10)) % 5]
    g.set(x, y, c)
  }
  const by = y0 + Math.floor(h * 0.62)
  for (let r = 0; r < 3; r++) for (let x = x0; x < x0 + w; x++) if (g.get(x, by + r)) g.set(x, by + r, r === 1 ? RAINBOW[Math.floor(x / 3) % 5] : o.skirt2 ?? GOLD)
  for (let x = x0; x < x0 + w; x++) if (g.get(x, y0 + h - 2)) g.set(x, y0 + h - 2, o.skirt2 ?? GOLD)
}

// a chevron band of embroidery across the chest
function yoke(g, x0, y0, w, h, base, colors) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    if (g.get(x, y) !== base) continue
    const rx = x - x0, r = y - y0
    if ((rx + (r % 4)) % 8 < 2 || ((rx - (r % 4)) % 8 + 8) % 8 === 5) g.set(x, y, colors[Math.floor(r / 2) % colors.length])
  }
}

function woman(o) {
  const b = BODIES[o.body], cx = GCX, top = 24
  const cy = top + 14, ty = top + 32, fj = ty + b.torso, sy = fj + 5, fy = sy + b.skirt, H = fy + 7
  const g = new Grid(GW, H), sk = o.skin, rx = b.rx
  if (o.hair === 'long') g.rect(cx - rx - 4, top + 6, 2 * rx + 8, 74, HAIR)
  if (o.hair === 'horns' || o.hair === 'bob') g.rect(cx - rx - 3, top + 8, 2 * rx + 6, o.hair === 'horns' ? 24 : 20, HAIR)
  if (o.hair === 'braids') g.rect(cx - rx - 3, top + 8, 2 * rx + 6, 20, HAIR)
  g.rect(cx - 5, top + 25, 10, 8, lo(sk))
  // huipil
  const torsoW = t => t < 4 ? Math.round(b.sh - 6 + t * 1.5) : t < 14 ? b.bw : Math.round(b.bw + (b.waist - b.bw) * (t - 14) / (b.torso - 14))
  for (let t = 0; t < b.torso; t++) g.rect(cx - Math.floor(torsoW(t) / 2), ty + t, torsoW(t), 1, o.huipil)
  if (b.bust) { g.ellipse(cx - 8, ty + 12, 11.5 * b.bust, 8.5 * b.bust, o.huipil); g.ellipse(cx + 7, ty + 12, 11.5 * b.bust, 8.5 * b.bust, o.huipil) }
  yoke(g, cx - Math.floor((b.sh - 12) / 2), ty + 3, b.sh - 12, b.bust ? 6 : 9, o.huipil, o.yoke)
  if (b.bust) {
    for (let x = cx - 20; x <= cx + 19; x++) if (g.get(x, ty + 20) === o.huipil) g.set(x, ty + 20, lo(o.huipil))
    g.rect(cx - 1, ty + 9, 1, 10, lo(o.huipil))
    g.rect(cx - 13, ty + 8, 5, 1, hi(hi(o.huipil))); g.rect(cx + 3, ty + 8, 5, 1, hi(hi(o.huipil)))
  }
  // a cropped huipil: an embroidered hem, then a strip of bare waist above the belt
  if (o.crop) {
    const c0 = b.torso - o.crop
    for (let t = c0; t < b.torso; t++) g.rect(cx - Math.floor(torsoW(t) / 2), ty + t, torsoW(t), 1, sk)
    for (let x = 0; x < torsoW(c0 - 1); x++) g.set(cx - Math.floor(torsoW(c0 - 1) / 2) + x, ty + c0 - 1, o.yoke[x % 4 < 2 ? 0 : 1])
    g.set(cx, fj - 3, lo(sk))
  }
  // neckline and necklaces
  g.rect(cx - 6, ty, 12, 3, lo(sk)); g.rect(cx - 4, ty + 3, 8, 2, lo(sk))
  for (let x = cx - 7; x <= cx + 6; x++) g.set(x, ty + 3 + (Math.abs(x - cx + 0.5) > 5 ? -1 : 0), x % 4 < 2 ? (o.beads ?? JADE) : GOLD)
  for (let x = cx - 4; x <= cx + 3; x++) g.set(x, ty + 5, x % 2 ? RED : GOLD)
  g.rect(cx - 1, ty + 6, 3, 4, JADE); g.set(cx - 1, ty + 6, hi(JADE))
  // faja (woven belt)
  const fw = b.waist + 3
  for (let r = 0; r < 5; r++) for (let x = 0; x < fw; x++) g.set(cx - Math.floor(fw / 2) + x, fj + r, r === 0 || r === 4 ? (o.faja ?? RED) : (x + r) % 6 < 3 ? RAINBOW[(Math.floor(x / 6) + r) % 5] : lo(o.faja ?? RED))
  // corte
  // a curvy figure's corte swells out from the belt to round hips, then falls to the hem
  const skirtW = i => !b.hips ? b.hip + (b.hem - b.hip) * (i / b.skirt) : i < 10 ? b.waist + 4 + (b.hip - b.waist - 4) * Math.sin(i / 10 * Math.PI / 2) : b.hip + (b.hem - b.hip) * (i - 10) / (b.skirt - 10)
  for (let i = 0; i < b.skirt; i++) { const w = Math.round(skirtW(i)); g.rect(cx - Math.floor(w / 2), sy + i, w, 1, o.skirt) }
  corte(g, cx - 26, sy, 52, b.skirt, o)
  g.rect(cx - 2, sy, 1, b.skirt - 3, lo(o.skirt))
  // feet and sandals
  g.rect(cx - 9, fy, 7, 3, lo(sk)); g.rect(cx + 2, fy, 7, 3, lo(sk))
  g.rect(cx - 10, fy + 3, 9, 3, WOOD); g.rect(cx + 1, fy + 3, 9, 3, WOOD); g.rect(cx - 8, fy + 1, 5, 1, WOOD_D); g.rect(cx + 3, fy + 1, 5, 1, WOOD_D)
  // head and ears
  g.ellipse(cx, cy, rx, 14, sk)
  g.rect(cx - rx - 2, cy - 1, 3, 6, sk); g.rect(cx + rx, cy - 1, 3, 6, sk)
  g.set(cx - rx - 1, cy + 1, lo(sk)); g.set(cx + rx + 1, cy + 1, lo(sk))
  // hair cap with strand highlights
  for (let y = top - 2; y < cy + 3; y++) for (let x = cx - rx - 2; x <= cx + rx + 2; x++) {
    if (((x - cx) / (rx + 1.6)) ** 2 + ((y - cy + 1) / 15.6) ** 2 > 1) continue
    const cap = o.hair === 'bob' ? cy - 4 : cy - 5
    if (y < cap || (Math.abs(x - cx) >= rx - 1 && y < cy + 3)) g.set(x, y, (x * 2 + y) % 9 === 0 && y < cy - 6 ? HAIR_HI : HAIR)
  }
  g.rect(cx, top - 1, 1, 7, HAIR_HI)
  face(g, cx, cy, o)
  if (o.hair === 'braids') { // long woven braids over the shoulders
    for (const bx of [cx - rx - 5, cx + rx - 1]) {
      for (let i = 0; i < 72; i++) { const y = cy + 1 + i, s = i % 6 < 3 ? 1 : 3; g.rect(bx, y, 6, 1, HAIR); g.rect(bx + s, y, 2, 1, HAIR_HI) }
      g.rect(bx, cy + 73, 6, 3, RED); g.rect(bx + 1, cy + 76, 4, 5, HAIR)
    }
  }
  if (o.hair === 'horns') { // axtlacuilli: two twisted tufts rising from the crown, wrapped in white
    for (const side of [-1, 1]) {
      const bx = cx + side * 7
      for (let i = 0; i < 20; i++) { const w = i < 12 ? 7 : i < 16 ? 5 : 3; g.rect(bx - Math.floor(w / 2) + side * Math.floor(i / 6), top - i, w, 1, i % 4 === 0 ? HAIR_HI : HAIR) }
      g.rect(bx - 3, top - 5, 7, 2, WHITE); g.rect(bx - 3 + side, top - 11, 7, 2, WHITE)
    }
    g.rect(cx - rx - 2, cy - 4, 3, 14, HAIR); g.rect(cx + rx, cy - 4, 3, 14, HAIR)
  }
  if (o.hair === 'long') { g.rect(cx - rx - 4, cy - 4, 4, 18, HAIR); g.rect(cx + rx, cy - 4, 4, 18, HAIR); g.rect(cx - rx - 3, cy, 1, 12, HAIR_HI) }
  if (o.hair === 'bob') { // Maya fringe, woven headband, a quetzal feather
    g.rect(cx - rx, cy - 7, 2 * rx + 1, 3, HAIR); for (let x = cx - rx; x <= cx + rx; x += 3) g.set(x, cy - 4, HAIR)
    g.rect(cx - rx - 2, cy - 5, 3, 14, HAIR); g.rect(cx + rx, cy - 5, 3, 14, HAIR)
    g.rect(cx - rx, cy - 9, 2 * rx + 1, 2, WHITE); for (let x = cx - rx; x <= cx + rx; x += 3) g.set(x, cy - 9, RED)
    g.line(cx + rx + 1, cy - 9, cx + rx + 8, top - 12, QUETZAL, 2); g.rect(cx + rx + 7, top - 14, 2, 2, RED)
  }
  for (const ex of [cx - rx - 2, cx + rx]) {
    if (o.ear === 'flare') { g.rect(ex - 2, cy, 6, 6, JADE); g.rect(ex, cy + 2, 2, 2, JADE_D) }
    else { g.ellipse(ex + 1, cy + 6, 2, 2, o.ear === 'jade' ? JADE : GOLD); g.rect(ex, cy + 8, 2, 4, o.ear === 'jade' ? JADE_D : GOLD_D) }
  }
  g.shade([sk, o.huipil, o.skirt])
  g.outline()
  const armL = cx - Math.floor(b.sh / 2) - b.arm + 2, armR = cx + Math.ceil(b.sh / 2) - 2
  return { g, H, ty, cy, fy, b, o, cx, armL, armR }
}

// ---------- arms (separate layers so they can change pose) ----------
function sleeve(g, p, x, rows = 13) {
  g.rect(x, p.ty + 1, p.b.arm + 2, rows, p.o.huipil); g.rect(x, p.ty + 4, p.b.arm + 2, 1, p.o.yoke[0]); g.rect(x, p.ty + rows - 1, p.b.arm + 2, 1, p.o.yoke[1])
}
function hand(g, x, y, w, sk, up) { g.rect(x, y, w, 6, sk); for (let i = 2; i < w; i += 2) g.rect(x + i, up ? y : y + 3, 1, 3, lo(sk)) }
function armDown(p, side) {
  const g = new Grid(GW, p.H), sk = p.o.skin, x = side < 0 ? p.armL : p.armR, fx = side < 0 ? x : x + 2
  sleeve(g, p, x)
  g.rect(fx, p.ty + 14, p.b.arm, 16, sk); g.rect(fx, p.ty + 26, p.b.arm, 2, p.o.bangle ?? GOLD)
  hand(g, fx, p.ty + 30, p.b.arm, sk)
  g.shade([sk, p.o.huipil]); return g.outline()
}
// a little pink heart for flirting
function heart() {
  const g = new Grid(9, 8)
  g.art(1, 1, ['PP.PP', 'PWPPPP'.slice(0, 5), 'PPPPP', '.PPP.', '..P..'].map(r => r), { P: PINK, W: '#ffd6e6' })
  g.rect(0, 2, 1, 2, PINK); g.rect(6, 2, 1, 2, PINK)
  return g.outline()
}
// a folded note sealed with a heart
function note() { const g = new Grid(11, 9); g.rect(1, 1, 9, 7, PAPER); g.rect(1, 4, 9, 1, PAPER_D); g.rect(4, 2, 3, 2, PINK); return g.outline() }
function cup(g, x, y) { g.rect(x, y, 7, 8, '#9a5a36'); g.rect(x, y, 7, 2, '#7fb6c9'); g.rect(x + 1, y + 5, 5, 1, GOLD_D) }
function armReach(p, side, item) {
  const ox = 20, g = new Grid(GW + 40, p.H), sk = p.o.skin, x = (side < 0 ? p.armL : p.armR) + ox
  sleeve(g, p, x, 11)
  const fx = side < 0 ? x - 16 : x + p.b.arm + 2
  g.rect(fx, p.ty + 8, 16, 6, sk); g.rect(side < 0 ? fx + 2 : fx + 12, p.ty + 8, 2, 6, p.o.bangle ?? GOLD)
  const hx = side < 0 ? fx - 5 : fx + 16
  g.rect(hx, p.ty + 7, 5, 8, sk); g.rect(hx + (side < 0 ? 0 : 4), p.ty + 9, 1, 4, lo(sk))
  if (item === 'paper') { const px = side < 0 ? hx - 10 : hx + 5; g.rect(px, p.ty + 2, 10, 14, PAPER); for (let i = 0; i < 5; i++) g.rect(px + 2, p.ty + 4 + i * 2, 6, 1, PAPER_D) }
  if (item === 'cup') cup(g, side < 0 ? hx - 7 : hx + 4, p.ty + 4)
  g.shade([sk, p.o.huipil]); g.outline()
  return { g, ox }
}
function armRaise(p, side, marker) {
  const g = new Grid(GW, p.H), sk = p.o.skin, x = side < 0 ? p.armL : p.armR, fx = side < 0 ? x : x + 2
  sleeve(g, p, x, 11)
  g.rect(fx, p.ty - 10, p.b.arm, 12, sk); g.rect(fx, p.ty - 6, p.b.arm, 2, p.o.bangle ?? GOLD)
  hand(g, fx, p.ty - 16, p.b.arm, sk, true)
  if (marker) g.rect(fx + 2, p.ty - 22, 2, 7, '#1d2a3a')
  g.shade([sk, p.o.huipil]); return g.outline()
}
// one = carry in the right hand only, for women whose left arm already hangs at her side
function armsHold(p, item, one) {
  const g = new Grid(GW, p.H), sk = p.o.skin
  if (!one) { sleeve(g, p, p.armL); g.rect(p.armL + 2, p.ty + 14, p.cx - p.armL - 4, 6, sk) }
  sleeve(g, p, p.armR); g.rect(p.cx + 2, p.ty + 14, p.armR + p.b.arm - p.cx - 2, 6, sk)
  if (item === 'cup') cup(g, p.cx - 3, p.ty + 10)
  else { g.rect(p.cx - 9, p.ty + 10, 18, 13, PAPER); for (let i = 0; i < 5; i++) g.rect(p.cx - 7, p.ty + 12 + i * 2, 14, 1, PAPER_D) }
  g.shade([sk, p.o.huipil]); return g.outline()
}

// ---------- the warrior, seated: towering quetzal headdress, jaguar pelt ----------
function warrior() {
  const W = 170, cx = 85, g = new Grid(W, 160)
  const sk = '#94603a', top = 82, cy = top + 14
  const ox = cx, oy = top + 8
  for (let a = 188; a <= 352; a += 10) {
    const r = (a * Math.PI) / 180, L = 76
    const ex = ox + Math.cos(r) * L * 0.95, ey = oy + Math.sin(r) * L
    g.line(ox, oy, ex, ey, t => (t > 0.88 ? CREAM : QUETZAL), 5)
    g.line(ox + Math.cos(r) * 26, oy + Math.sin(r) * 26, ox + Math.cos(r) * 66, oy + Math.sin(r) * 66, QUETZAL_D, 1)
  }
  for (let a = 192; a <= 348; a += 13) { const r = (a * Math.PI) / 180; g.line(ox, oy, ox + Math.cos(r) * 50, oy + Math.sin(r) * 50, WHITE, 5); g.line(ox, oy, ox + Math.cos(r) * 38, oy + Math.sin(r) * 38, RED, 5) }
  // headdress mask block
  g.rect(cx - 17, top - 24, 34, 26, GOLD_D); g.rect(cx - 15, top - 22, 30, 22, GOLD)
  g.rect(cx - 12, top - 19, 24, 16, JADE)
  g.rect(cx - 9, top - 15, 5, 3, K); g.rect(cx + 4, top - 15, 5, 3, K); g.rect(cx - 2, top - 12, 4, 4, JADE_D)
  g.rect(cx - 6, top - 7, 12, 2, JADE_D); for (let x = cx - 5; x < cx + 6; x += 2) g.set(x, top - 7, CREAM)
  g.ellipse(cx - 20, top - 10, 4, 4, JADE); g.ellipse(cx + 20, top - 10, 4, 4, JADE); g.set(cx - 20, top - 10, JADE_D); g.set(cx + 20, top - 10, JADE_D)
  g.rect(cx - 20, top - 2, 40, 5, GOLD); for (let x = cx - 19; x < cx + 20; x += 4) g.rect(x, top - 1, 2, 2, x % 8 < 4 ? RED : JADE)
  g.rect(cx - 14, top + 8, 28, 34, HAIR)
  g.ellipse(cx, cy, 11, 14, sk)
  face(g, cx, cy, { skin: sk, look: 1, lip: lo(mix(sk, RED, 0.2)) })
  g.rect(cx - 11, cy + 2, 23, 2, RED)
  for (const ex of [cx - 15, cx + 10]) { g.rect(ex, cy - 1, 6, 6, JADE); g.rect(ex + 2, cy + 1, 2, 2, JADE_D); g.rect(ex + 1, cy + 5, 3, 6, GOLD) }
  g.rect(cx - 5, cy + 12, 10, 6, lo(sk))
  const ty = cy + 16
  g.rect(cx - 22, ty, 44, 46, GOLD); g.rect(cx - 24, ty + 4, 48, 42, GOLD)
  ;[[4, 8], [14, 5], [26, 9], [38, 6], [44, 16], [8, 20], [20, 18], [32, 21], [3, 32], [15, 31], [28, 33], [40, 30]].forEach(([x, y]) => { g.ellipse(cx - 24 + x, ty + y, 3, 2.5, '#3a2414'); g.ellipse(cx - 24 + x, ty + y, 1.2, 1, GOLD_D) })
  for (let r = 0; r < 3; r++) for (let x = cx - 15 + r * 2; x <= cx + 13 - r * 2; x += 3) g.rect(x, ty + r * 3 + (Math.abs(x - cx) < 6 ? 1 : 0), 3, 3, r === 1 ? GOLD : JADE)
  g.shade([sk, GOLD])
  g.outline()
  return { g, sk, ty, cx, cy, top }
}

// ---------- the scribe, seated: shaved sides, topknot tied in white ----------
function scribe() {
  const W = 110, cx = 55, g = new Grid(W, 120)
  const sk = '#a2683f', top = 34, cy = top + 14
  g.ellipse(cx, cy, 11, 14, sk)
  for (let y = top - 1; y < cy - 3; y++) for (let x = cx - 12; x <= cx + 12; x++) if (g.get(x, y) === sk && Math.abs(x - cx) > 4) g.set(x, y, mix(sk, HAIR, 0.35))
  g.rect(cx - 5, top - 2, 11, 6, HAIR)
  g.rect(cx - 3, top - 13, 7, 12, HAIR); g.rect(cx - 1, top - 13, 1, 10, HAIR_HI)
  g.rect(cx - 6, top - 7, 13, 3, WHITE); g.art(cx + 6, top - 10, ['ww...', 'www..', 'wwww.', '.www.', '..ww.'], { w: WHITE }); g.art(cx - 11, top - 10, ['...ww', '..www', '.wwww', '.www.', '.ww..'], { w: WHITE })
  for (let i = 0; i < 42; i++) { const x = cx + 3 + Math.round(Math.sin(i / 10) * 4 + i / 2.5); g.rect(x, top - 14 + i, 5, 1, i % 5 ? HAIR : HAIR_HI) }
  face(g, cx, cy, { skin: sk, look: 0, lip: lo(mix(sk, RED, 0.25)) })
  g.rect(cx - 13, cy - 1, 3, 6, sk); g.rect(cx + 11, cy - 1, 3, 6, sk)
  for (const ex of [cx - 15, cx + 11]) { g.rect(ex, cy, 5, 5, WHITE); g.rect(ex + 2, cy + 2, 1, 1, CREAM) }
  g.rect(cx - 5, cy + 12, 10, 6, lo(sk))
  const ty = cy + 16
  g.rect(cx - 22, ty, 44, 40, WHITE); g.rect(cx - 24, ty + 4, 48, 36, WHITE)
  g.rect(cx - 8, ty, 16, 14, sk); g.rect(cx - 6, ty + 14, 12, 4, sk)
  for (let y = ty + 4; y < ty + 40; y++) { g.rect(cx - 24, y, 2, 1, RED); g.rect(cx + 22, y, 2, 1, RED); if (y % 4 === 0) { g.set(cx - 22, y, K); g.set(cx + 21, y, K) } }
  g.rect(cx + 10, ty, 8, 6, GOLD); g.rect(cx + 12, ty + 2, 4, 2, GOLD_D)
  for (let x = cx - 7; x <= cx + 6; x++) g.set(x, ty + 3 + (Math.abs(x - cx + 0.5) < 4 ? 1 : 0), x % 3 ? JADE : WHITE)
  g.shade([sk, WHITE])
  g.outline()
  return { g, sk, ty, cx }
}

// arms resting on a desk, drawn from the shoulder across the desk top to the hand
function deskArm(sk, sx, sy, hx, hy, sleeveC) {
  const g = new Grid(240, 520)
  g.line(sx, sy, hx, hy, sk, 7)
  if (sleeveC) g.line(sx, sy, sx + (hx - sx) * 0.3, sy + (hy - sy) * 0.3, sleeveC, 7)
  g.rect(hx - 4, hy - 2, 9, 7, sk); for (let i = -2; i < 4; i += 2) g.rect(hx + i, hy + 3, 1, 2, lo(sk))
  g.shade([sk]); return g.outline()
}

// ---------- Kukulkan: a stone column with the feathered serpent ----------
const SERP = '#7d8f6e', SERP_D = '#56664c', SERP_R = '#9b4a3c'
function pillar(x0, y0, H) {
  const W = 20, ox = 8, g = new Grid(W + 16, H)
  g.rect(ox - 4, 0, W + 8, 8, STONE); g.rect(ox - 4, 6, W + 8, 2, STONE_D)
  for (let x = ox - 2; x < ox + W + 2; x += 6) g.rect(x, 2, 3, 3, CARVE)
  const hy = H - 26
  g.rect(ox, 8, W, hy - 4, STONE); g.rect(ox, 8, 2, hy - 4, hi(STONE)); g.rect(ox + W - 3, 8, 3, hy - 4, lo(STONE))
  // the serpent's head at the base: plumed brow, eyes, fanged open jaws, tongue
  for (let i = 0; i < 5; i++) { g.rect(2 + i * 7, hy - 2 - (i % 2) * 2, 4, 6 + (i % 2) * 2, i % 2 ? SERP_R : '#3c9a68') }
  g.rect(1, hy + 4, W + 14, 10, SERP); g.rect(1, hy + 4, W + 14, 2, SERP_D)
  g.rect(4, hy + 6, 5, 4, CREAM); g.rect(6, hy + 7, 2, 2, K); g.rect(W + 7, hy + 6, 5, 4, CREAM); g.rect(W + 8, hy + 7, 2, 2, K)
  g.set(ox + 6, hy + 12, K); g.set(ox + W - 7, hy + 12, K)
  g.rect(2, hy + 14, W + 12, 7, '#2a0f0b')
  for (let x = 4; x < W + 12; x += 3) g.rect(x, hy + 14, 2, 2, CREAM)
  g.rect(3, hy + 14, 2, 6, CREAM); g.rect(W + 11, hy + 14, 2, 6, CREAM)
  g.rect(ox + W / 2 - 1, hy + 16, 2, 7, SERP_R); g.set(ox + W / 2 - 2, hy + 23, SERP_R); g.set(ox + W / 2 + 1, hy + 23, SERP_R)
  g.rect(2, hy + 21, W + 12, 5, SERP); g.rect(2, hy + 24, W + 12, 2, SERP_D)
  g.outline()
  // the body winds down the shaft as a carved band (vector, to stay light)
  let d = ''
  for (let y = 10; y <= hy; y += 4) { const x = ox + W / 2 + Math.sin((y - 10) / 11) * (W / 2 - 4); d += (y === 10 ? 'M' : 'L') + x.toFixed(1) + ' ' + y }
  const body = `<g transform="translate(${x0} ${y0})" shape-rendering="auto"><path d="${d}" fill="none" stroke="${SERP_D}" stroke-width="8" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${SERP}" stroke-width="6" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${SERP_D}" stroke-width="6" stroke-dasharray="1 3"/><path d="${d}" fill="none" stroke="${SERP_R}" stroke-width="1" stroke-dasharray="6 2"/></g>`
  // shaft first, the carved serpent over it, then the head over the body's end
  const shaft = new Grid(W + 16, H), head = new Grid(W + 16, H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W + 16; x++) (y < hy - 4 ? shaft : head).px[y][x] = g.px[y][x]
  return paths(shaft, x0, y0) + body + paths(head, x0, y0)
}

// ---------- a carved stone figure with a tall headdress ----------
function statue() {
  const S = '#7e8576', g = new Grid(32, 94)
  g.rect(3, 84, 26, 10, STONE_D); g.rect(3, 86, 26, 1, CARVE)
  g.rect(10, 62, 5, 22, S); g.rect(17, 62, 5, 22, S)
  g.rect(9, 54, 14, 9, S); g.rect(13, 62, 6, 10, S)
  g.rect(9, 32, 14, 22, S); g.rect(9, 52, 14, 2, lo(S))
  g.rect(5, 33, 4, 12, S); g.rect(23, 33, 4, 12, S)
  g.rect(7, 44, 8, 4, S); g.rect(17, 44, 8, 4, S)
  for (let x = 10; x <= 21; x += 2) g.set(x, 34 + (x > 12 && x < 19 ? 2 : 0), lo(lo(S)))
  g.ellipse(16, 40, 3.5, 3.5, lo(S)); g.ellipse(16, 40, 2, 2, S)
  g.ellipse(16, 24, 6, 7, S)
  g.rect(13, 23, 3, 1, lo(lo(S))); g.rect(17, 23, 3, 1, lo(lo(S))); g.rect(14, 28, 4, 1, lo(lo(S)))
  g.ellipse(9, 25, 2.2, 2.8, S); g.ellipse(23, 25, 2.2, 2.8, S); g.set(9, 25, lo(S)); g.set(23, 25, lo(S))
  g.rect(9, 15, 14, 4, S); g.ellipse(16, 11, 6, 4, S); g.ellipse(16, 5, 4, 4, S); g.ellipse(16, 1.5, 2, 2, S)
  g.rect(9, 17, 14, 1, lo(S)); g.rect(11, 9, 10, 1, lo(S))
  g.shade([S]); return g.outline()
}

// ---------- props in 3/4 view ----------
function cabinet() {
  const g = new Grid(48, 96)
  g.rect(0, 0, 48, 12, mix(WOOD, '#ffffff', 0.12)); g.rect(0, 12, 48, 84, WOOD)
  for (let i = 0; i < 3; i++) { g.rect(3, 15 + i * 27, 42, 24, mix(WOOD, '#000000', 0.14)); g.rect(17, 24 + i * 27, 14, 4, JADE); g.rect(18, 25 + i * 27, 12, 1, JADE_D) }
  g.rect(5, 2, 14, 7, PAPER); g.rect(7, 4, 10, 1, PAPER_D); g.rect(7, 6, 8, 1, PAPER_D)
  g.shade([WOOD]); return g.outline()
}
function drawerOpen() {
  const g = new Grid(54, 34)
  g.rect(2, 0, 50, 10, WOOD_D); for (let i = 0; i < 8; i++) g.rect(4 + i * 6, 1, 4, 8, i % 2 ? PAPER : PAPER_D)
  g.rect(0, 10, 54, 22, WOOD); g.rect(20, 19, 14, 4, JADE)
  g.shade([WOOD]); return g.outline()
}
function desk(w) {
  const g = new Grid(w, 82)
  g.rect(0, 0, w, 38, mix(WOOD, '#ffffff', 0.08)); for (let y = 6; y < 36; y += 8) g.rect(3, y, w - 6, 1, WOOD)
  g.rect(0, 36, w, 2, JADE); g.rect(0, 38, w, 44, WOOD_D); g.rect(0, 74, w, 2, GOLD_D)
  return g.outline()
}
const deskGlyph = (x, y, w, i) => paths(cartouche(i), Math.round(x + w / 2 - 13), y + 44)
function monitor() {
  const g = new Grid(44, 42)
  g.rect(0, 0, 44, 30, '#1d1b1f'); g.rect(3, 3, 38, 24, '#0c1814')
  g.rect(18, 30, 8, 7, '#2a2a2e'); g.rect(10, 37, 24, 3, '#2a2a2e')
  return g.outline()
}
function screen(mode) {
  const g = new Grid(38, 24)
  if (mode === 'idle') { for (const [x, y, a, b] of [[19, 6, 2.5, 3], [19, 18, 2.5, 3], [13, 12, 3, 2.5], [25, 12, 3, 2.5], [19, 12, 1.5, 1.5]]) g.ellipse(x, y, a, b, '#1f4a3a'); return g }
  g.rect(0, 0, 38, 24, '#103a2c'); g.rect(0, 0, 38, 4, '#1c5a44'); g.rect(2, 1, 3, 2, ORANGE); g.rect(6, 1, 3, 2, YELLOW)
  const rows = mode === 'a' ? [[3, 7, 18], [7, 10, 22], [7, 13, 12], [3, 16, 26], [7, 19, 15]] : [[3, 7, 26], [3, 10, 9], [7, 13, 20], [7, 16, 14], [3, 19, 19]]
  rows.forEach(([x, y, l], i) => g.rect(x, y, l, 1, i === 2 ? YELLOW : '#5fe0a8'))
  return g
}
function phoneBase() { const g = new Grid(28, 14); g.rect(0, 3, 26, 9, JADE_D); for (let i = 0; i < 5; i++) g.rect(2 + i * 5, 6, 3, 2, GOLD); return g.outline() }
function handset() { const g = new Grid(26, 8); g.rect(0, 0, 24, 5, JADE); g.rect(0, 0, 5, 5, JADE_D); g.rect(19, 0, 5, 5, JADE_D); return g.outline() }
function scrollGlyph(c2) { // speech scroll, as painted on Maya vases
  const g = new Grid(18, 14)
  g.art(1, 1, ['...cccccc...', '..c......c..', '.c..dddd..c.', 'c..d....d..c', 'c..d..dd.d.c', 'c..d...d.d..', '.c..ddd..d..', '..c.....d...', '...cc..d....', '.....dd.....'], { c: PAPER, d: c2 })
  return g.outline()
}
function keyboard() { const g = new Grid(38, 10); g.rect(0, 0, 38, 9, '#2a2a2e'); for (let y = 2; y < 8; y += 2) for (let x = 2; x < 36; x += 3) g.rect(x, y, 2, 1, '#5a5a62'); return g.outline() }
function paperStack(n) { const g = new Grid(24, n * 2 + 2); for (let i = 0; i < n; i++) g.rect(i % 2, i * 2, 22, 2, i % 2 ? PAPER_D : PAPER); return g.outline() }
function plant() {
  const g = new Grid(40, 64)
  ;[[19, 0, 0], [17, 4, -0.6], [21, 4, 0.6], [15, 10, -1.1], [23, 10, 1.1], [13, 18, -1.6], [25, 18, 1.6]].forEach(([x, y, d]) => { for (let i = 0; i < 36 - y; i++) { const xx = x + Math.round(d * i * 0.45); g.rect(xx, y + i, 3, 1, i % 5 ? GREEN : JADE_D); g.set(xx + 2, y + i, JADE_D) } })
  g.ellipse(20, 38, 14, 4, '#4f4436'); g.rect(6, 38, 28, 24, '#6a5c4a'); g.rect(6, 50, 28, 2, JADE); g.rect(6, 46, 28, 1, GOLD_D)
  g.shade(['#6a5c4a']); return g.outline()
}
function cooler() {
  const g = new Grid(44, 84)
  g.ellipse(22, 9, 10, 3, '#7fb6c9'); g.rect(12, 0, 20, 9, '#9cc8d6')
  g.ellipse(22, 32, 17, 18, '#8b5a3c'); g.rect(8, 25, 28, 2, GOLD_D); g.rect(8, 39, 28, 2, GOLD_D)
  g.rect(20, 46, 4, 4, '#2a2a2e'); g.rect(21, 50, 2, 2, TEAL)
  g.rect(8, 54, 28, 5, STONE_D); g.rect(11, 59, 5, 23, STONE_D); g.rect(28, 59, 5, 23, STONE_D); g.rect(8, 80, 28, 4, CARVE)
  g.shade(['#8b5a3c', STONE_D]); return g.outline()
}
function sunClock() {
  const g = new Grid(44, 44)
  for (let y = 0; y < 44; y++) for (let x = 0; x < 44; x++) {
    const d = Math.hypot(x - 21.5, y - 21.5)
    if (d > 21.5) continue
    let c = d > 19 ? GOLD_D : d > 15.5 ? STONE_D : d > 13.5 ? GOLD : d > 8 ? STONE_D : STONE
    if (d > 15.5 && d <= 19 && Math.floor(Math.atan2(y - 21.5, x - 21.5) * 12 / Math.PI) % 2 === 0) c = STONE
    if (d > 19 && Math.floor(Math.atan2(y - 21.5, x - 21.5) * 8 / Math.PI) % 2 === 0) c = GOLD
    g.set(x, y, c)
  }
  return g.outline()
}
function whiteboard() {
  const g = new Grid(110, 66)
  g.rect(0, 0, 110, 66, '#8a8f96'); g.rect(3, 3, 104, 58, '#d9d4c4'); g.rect(3, 61, 104, 5, '#6c7076')
  ;[9, 15, 12, 22, 28].forEach((h, i) => g.rect(12 + i * 14, 50 - h, 9, h, TEAL))
  g.rect(9, 50, 92, 1, '#3a3a40'); g.rect(9, 12, 1, 39, '#3a3a40')
  g.rect(14, 7, 44, 2, '#1d2a3a'); for (let i = 0; i < 3; i++) g.rect(84, 16 + i * 5, 16 - i * 3, 1, '#6c7076')
  return g.outline()
}
function lampTop(cx, cy) { let s = ''; for (let i = 0; i < 6; i++) { const r = 90 - i * 12; s += `<ellipse cx="${cx}" cy="${cy}" rx="${r}" ry="${(r * 0.62).toFixed(1)}" fill="#f2c14e" opacity="0.03"/>` } return s }

// ---------- background room (640 x 360), mostly vector lines to stay light ----------
const WALL_B = 96
function background() {
  let s = `<rect width="640" height="360" fill="#3a2216"/><rect width="640" height="12" fill="#100c09"/><rect y="12" width="640" height="22" fill="#2b2017"/><rect y="34" width="640" height="${WALL_B - 42}" fill="#241a13"/>`
  const ln = (y, w, col, dash, off = 0) => `<path d="M0 ${y}H640" stroke="${col}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}" stroke-dashoffset="${off}"` : ''}/>`
  s += ln(13, 2, GOLD_D) + ln(33, 2, GOLD_D)
  ;[4, 8, 12, 16].forEach((w, i) => { s += ln(25 + i * 2, 2, GOLD_D, `${w} ${16 - w}`, -(16 - w) / 2) }) // stepped pyramids
  ;[16, 12, 8, 4].forEach((w, i) => { s += ln(16 + i * 2, 2, JADE_D, `${w} ${16 - w}`, -(16 - w) / 2 + 8) })
  for (let y = 34, r = 0; y < WALL_B - 8; y += 14, r++) { s += ln(y, 2, '#1c140e') + ln(y + 7, 14, '#1c140e', '2 38', r % 2 ? 20 : 0) } // masonry
  s += ln(WALL_B - 6, 4, GOLD_D) + ln(WALL_B - 2, 4, '#1d3a2c') + ln(WALL_B + 3, 6, '#26160e')
  for (let ty = WALL_B, th = 18, r = 0; ty < 360; ty += th, th += 2, r++) s += ln(ty, 2, '#2d1a11') + ln(ty + th / 2, th, '#2d1a11', '2 38', r % 2 ? 20 : 0) // floor tiles
  return s
}
function windowArt() {
  const g = new Grid(108, 50)
  for (const [inset, c] of [[0, '#4a3a2a'], [3, '#33281d'], [5, '#0d1426']]) {
    for (let y = inset; y < 50; y++) { const cut = y < 24 ? Math.floor((24 - y) / 4) * 4 : 0; g.rect(inset + cut, y, 108 - inset * 2 - cut * 2, 1, c) }
  }
  const bands = ['#0d1426', '#111a30', '#16213a', '#1c2a40']
  for (let y = 5; y < 50; y++) for (let x = 5; x < 103; x++) if (g.get(x, y) === '#0d1426') g.set(x, y, bands[Math.min(3, Math.floor(y / 13))])
  g.ellipse(88, 14, 4, 4, '#e8dfc0')
  for (let t = 0; t < 5; t++) { const half = 36 - t * 6, y0 = 50 - (t + 1) * 6; g.rect(54 - half, y0, half * 2, 6, t % 2 ? '#0e1813' : '#0b1310'); g.rect(54 - half, y0, half * 2, 1, '#16241c') }
  g.rect(47, 11, 14, 9, '#0b1310'); g.rect(51, 14, 6, 6, '#e08a3a')
  for (let x = 5; x < 103; x += 2) { const h = 4 + Math.round(3 * Math.sin(x * 0.35) + Math.sin(x * 0.11) * 3); g.rect(x, 50 - h, 2, h, (x % 10) ? '#0c1a12' : '#10241a') }
  return g
}

// ---------- compose ----------
const bg = [], left = [], right = []
bg.push(background())
{ // sun-stone calendar rug
  const cx = 320, cy = 238, rx = 150, ry = 90
  const ring = (k, fill) => `<ellipse cx="${cx}" cy="${cy}" rx="${(rx * k).toFixed(1)}" ry="${(ry * k).toFixed(1)}" fill="${fill}"/>`
  const dash = (k, w, col, n) => { const c = Math.PI * (3 * (rx + ry) * k - Math.sqrt((3 * rx * k + ry * k) * (rx * k + 3 * ry * k))); const seg = (c / n / 2).toFixed(2); return `<ellipse cx="${cx}" cy="${cy}" rx="${(rx * k).toFixed(1)}" ry="${(ry * k).toFixed(1)}" fill="none" stroke="${col}" stroke-width="${w}" stroke-dasharray="${seg} ${seg}"/>` }
  bg.push(`<g shape-rendering="auto">${ring(1, '#5e2a1c')}${dash(0.9, ry * 0.16, '#8a6424', 32)}${ring(0.82, '#24402f')}${dash(0.72, ry * 0.24, '#2f5a44', 20)}${ring(0.59, '#8a6424')}${ring(0.55, '#3a2016')}${dash(0.42, ry * 0.24, '#4a2a1c', 8)}${ring(0.28, '#5a3a22')}${ring(0.12, '#8a6424')}${ring(0.08, '#3a2016')}</g>`)
}
bg.push(paths(windowArt(), 266, 40))
const lintel = new Grid(96, 30); lintel.rect(0, 0, 96, 30, STONE_D); lintel.outline()
bg.push(paths(lintel, 272, 6))
for (let i = 0; i < 3; i++) bg.push(paths(cartouche([0, 5, 1][i]), 276 + i * 30, 8))
bg.push(pillar(222, 30, 76), pillar(382, 30, 76))
const stars = [[282, 52], [300, 48], [336, 56], [362, 66], [288, 70], [366, 50], [274, 80], [326, 62]]
bg.push(`<g class="tw">${stars.map(([x, y], i) => `<rect class="s${i % 3}" x="${x}" y="${y}" width="2" height="2" fill="#f2ead2"/>`).join('')}</g>`)
bg.push(`<rect class="fl" x="317" y="54" width="6" height="6" fill="#ffb45a"/>`)

// ---- LEFT CORNER (viewBox 0 0 240 520): filing, the warrior's desk, the runner ----
{
  const L = left
  L.push(lampTop(150, 330))
  L.push(paths(statue(), 4, 40))
  L.push(pillar(44, 14, 128))
  L.push(paths(sunClock(), 96, 6))
  L.push(`<rect class="sec" x="117" y="12" width="2" height="16" fill="#f0c23e"/><rect x="118" y="27" width="11" height="2" fill="#f0c23e"/>`)
  L.push(paths(whiteboard(), 94, 54))
  L.push(`<rect class="wb-new" x="180" y="76" width="9" height="28" fill="#c0392b"/>`)
  L.push(paths(cabinet(), 4, 120))
  L.push(layer('drawer', drawerOpen(), 1, 148))
  // braids woman (thin): files at the cabinet, writes on the whiteboard
  const bw = woman({ body: 'thin', hair: 'braids', skin: '#a66b43', nose: 1, look: -1, huipil: '#e6dcc6', yoke: [RED, PURPLE, TEAL, PINK], skirt: '#8e2a22', skirt2: '#d9a23a', pattern: 'ikat', faja: PURPLE, ear: 'gold' })
  const bwX = 76 - GCX, bwY = 238 - bw.H
  const bwR = armReach(bw, -1, 'paper')
  L.push(`<g class="wk-b">`
    + layer('b-rest', armDown(bw, -1), bwX, bwY)
    + paths(bw.g, bwX, bwY)
    + layer('b-rest2', armDown(bw, 1), bwX, bwY)
    + layer('b-reach', bwR.g, bwX - bwR.ox, bwY)
    + layer('b-raise', armRaise(bw, 1, true), bwX, bwY)
    + `</g>`)
  // the warrior: phone calls, then writing
  const wr = warrior()
  const wrX = 160 - wr.cx, wrY = 276 - wr.ty
  L.push(paths(wr.g, wrX, wrY))
  const armUp = new Grid(170, 160)
  armUp.rect(wr.cx - 30, wr.ty + 4, 8, 12, wr.sk); armUp.rect(wr.cx - 28, wr.cy + 2, 8, wr.ty - wr.cy + 4, wr.sk); armUp.rect(wr.cx - 30, wr.ty + 8, 8, 2, GOLD)
  armUp.rect(wr.cx - 20, wr.cy - 6, 6, 18, JADE); armUp.rect(wr.cx - 20, wr.cy - 6, 6, 3, JADE_D); armUp.rect(wr.cx - 20, wr.cy + 9, 6, 3, JADE_D)
  armUp.shade([wr.sk]); armUp.outline()
  L.push(layer('w-up', armUp, wrX, wrY))
  L.push(layer('talk w-talk', scrollGlyph(RED), wrX + wr.cx - 50, wrY + wr.cy - 18))
  L.push(paths(desk(140), 90, 302))
  L.push(deskGlyph(90, 302, 140, 2))
  L.push(paths(phoneBase(), 96, 308))
  L.push(layer('w-hs', handset(), 97, 306))
  L.push(paths(monitor(), 190, 270))
  L.push(`<g class="scr-idle">${paths(screen('idle'), 193, 273)}</g><g class="scr-work a">${paths(screen('a'), 193, 273)}</g><g class="scr-work b">${paths(screen('b'), 193, 273)}</g>`)
  L.push(paths(paperStack(2), 126, 320))
  L.push(`<g class="tray">${paths(paperStack(1), 126, 316)}</g>`)
  L.push(layer('w-write', deskArm(wr.sk, wrX + wr.cx - 22, wrY + wr.ty + 8, 140, 326, GOLD), 0, 0))
  L.push(`<rect class="w-write pen" x="143" y="316" width="2" height="10" fill="#1d2a3a"/>`)
  L.push(paths(deskArm(wr.sk, wrX + wr.cx + 22, wrY + wr.ty + 8, 176, 322, GOLD), 0, 0))
  // the runner: petite woman walking papers from the cabinet to the desk
  const pw = woman({ body: 'petite', hair: 'bob', skin: '#8c5634', nose: 2, crop: 6, look: 0, huipil: '#b3232c', yoke: ['#1d1a2a', YELLOW, TEAL, '#1d1a2a'], skirt: '#26305c', skirt2: '#d8d0bc', pattern: 'ikat', faja: GOLD, ear: 'flare', beads: RED })
  const pwX = 30 - GCX, pwY = 300 - pw.H
  L.push(`<g class="wk-p">`
    + layer('p-rest', armDown(pw, -1), pwX, pwY) + layer('p-rest', armDown(pw, 1), pwX, pwY)
    + paths(pw.g, pwX, pwY)
    + layer('p-carry', armsHold(pw, 'paper'), pwX, pwY)
    + `</g>`)
  L.push(paths(plant(), 196, 440))
}

// ---- RIGHT CORNER (viewBox 0 0 240 520): the scribe, the water-cooler errands ----
{
  const R = right
  R.push(lampTop(110, 300))
  const slab = new Grid(64, 34); slab.rect(0, 0, 64, 34, STONE_D); slab.outline()
  R.push(paths(slab, 12, 56))
  R.push(paths(cartouche(6), 16, 60), paths(cartouche(3), 46, 60))
  R.push(pillar(88, 14, 128))
  R.push(paths(statue(), 140, 40))
  // the scribe, typing
  const sc = scribe()
  const scX = 94 - sc.cx, scY = 250 - sc.ty
  R.push(paths(sc.g, scX, scY))
  R.push(paths(desk(140), 24, 254))
  R.push(deskGlyph(24, 254, 140, 4))
  R.push(paths(monitor(), 28, 222))
  R.push(`<g class="scr-idle">${paths(screen('idle'), 31, 225)}</g><g class="scr-work a">${paths(screen('b'), 31, 225)}</g><g class="scr-work b">${paths(screen('a'), 31, 225)}</g>`)
  R.push(paths(keyboard(), 76, 272))
  R.push(layer('m-hl', deskArm(sc.sk, scX + sc.cx - 20, scY + sc.ty + 8, 84, 276, WHITE), 0, 0))
  R.push(layer('m-hr', deskArm(sc.sk, scX + sc.cx + 20, scY + sc.ty + 8, 106, 276, WHITE), 0, 0))
  R.push(paths(paperStack(3), 134, 266))
  R.push(`<g class="tray2">${paths(paperStack(1), 36, 280)}</g>`)
  const deskCup = new Grid(10, 11); cup(deskCup, 1, 1); deskCup.outline(); R.push(layer('desk-cup', deskCup, 150, 270))
  R.push(paths(cooler(), 194, 336))
  // curvy woman with horn buns: chats, carries papers up to the scribe
  const tw = woman({ body: 'curvy', hair: 'horns', skin: '#6e4329', nose: 2, crop: 7, look: 1, huipil: '#c2367a', yoke: [YELLOW, TEAL, '#ffffff', ORANGE], skirt: '#2a6a7a', skirt2: PURPLE, skirt3: '#e6dcc6', pattern: 'plaid', faja: RED, ear: 'gold', lip: '#b3302a' })
  const twX = 92 - GCX, twY = 474 - tw.H
  R.push(`<g class="wk-k">`
    + paths(armDown(tw, -1), twX, twY)
    + layer('k-rest', armDown(tw, 1), twX, twY)
    + paths(tw.g, twX, twY)
    + layer('k-up', armRaise(tw, 1), twX, twY)
    + layer('k-carry', armsHold(tw, 'paper', 1), twX, twY)
    + layer('talk t1', scrollGlyph(TEAL), twX + GCX + 12, twY + 4)
    + layer('hk', heart(), twX + GCX - 5, twY - 10)
    + `</g>`)
  // full-figured woman with long hair: fills a cup at the cooler, brings it to the scribe
  const lw = woman({ body: 'busty', hair: 'long', skin: '#b67c52', nose: 1, look: -1, huipil: '#4a2350', yoke: [PINK, ORANGE, YELLOW, TEAL, '#1a1420'], skirt: '#16131a', skirt2: PINK, pattern: 'motif', faja: TEAL, ear: 'jade' })
  const lwX = 164 - GCX, lwY = 478 - lw.H
  const lwReach = armReach(lw, 1, 'cup')
  R.push(`<g class="wk-l">`
    + paths(armDown(lw, -1), lwX, lwY)
    + layer('l-rest', armDown(lw, 1), lwX, lwY)
    + paths(lw.g, lwX, lwY)
    + layer('l-fill', lwReach.g, lwX - lwReach.ox, lwY)
    + layer('l-carry', armsHold(lw, 'cup', 1), lwX, lwY)
    + layer('talk t2', scrollGlyph(PINK), lwX + GCX - 34, lwY + 8)
    + layer('l-note', note(), lwX + GCX - 5, lwY + lw.ty + 9)
    + layer('hl', heart(), lwX + GCX - 5, lwY + 6)
    + `</g>`)
  R.push(paths(plant(), 2, 456))
}

// ---------- styles ----------
// Every move is stepped, a few times a second, like 16-bit sprites, and no
// spot changes more than three times a second: the desktop app holds still
// any scene that flashes or is too heavy.
const COMMON = `
.tw .s0{animation:tw 6s steps(1) infinite}.tw .s1{animation:tw 8s steps(1) 2s infinite}.tw .s2{animation:tw 10s steps(1) 4s infinite}
@keyframes tw{0%,80%{opacity:1}85%{opacity:.35}90%,100%{opacity:1}}
.fl{animation:fl 3s steps(1) infinite}@keyframes fl{0%,49%{opacity:1}50%,100%{opacity:.75}}
.sec{transform-origin:118px 28px;animation:spin 60s steps(60) infinite}@keyframes spin{to{transform:rotate(360deg)}}
.drawer,.b-reach,.b-raise,.w-up,.w-write,.talk,.hk,.hl,.l-note,.k-up,.k-carry,.l-fill,.l-carry,.p-carry,.scr-work,.tray,.tray2,.desk-cup,.wb-new{opacity:0}
`
const loop = (name, frames) => `@keyframes ${name}{${frames}}`

// ---------- the long walks: a walker's day, timed in seconds ----------
// Walking is stepped like a sprite: a hop of about 16 pixels every quarter second.
const PACE = 64, STEP = 0.25
class Route {
  constructor() { this.t = 0; this.x = 0; this.y = 0; this.k = [[0, 0, 0, 1]] }
  hold(s) { this.t += s; this.k.push([this.t, this.x, this.y, 1]); return this }
  go(x, y) {
    const d = Math.hypot(x - this.x, y - this.y) / PACE
    this.k.at(-1)[3] = Math.max(1, Math.round(d / STEP))
    this.t += d; this.x = x; this.y = y; this.k.push([this.t, x, y, 1]); return this
  }
  until(t) { return t > this.t ? this.hold(t - this.t) : this }
}
const pct = (t, T) => +(t / T * 100).toFixed(1)
const moves = (cls, r) => `.${cls}{animation:${cls} ${r.t.toFixed(2)}s infinite}` + loop(cls, r.k.map(([t, x, y, n]) => `${pct(t, r.t)}%{translate:${Math.round(x)}px ${Math.round(y)}px${n > 1 ? `;animation-timing-function:steps(${n})` : ''}}`).join(''))
// shown during the given [from, to] windows, hidden otherwise (or the reverse)
function shows(cls, T, wins, invert = false) {
  const on = invert ? 0 : 1, off = 1 - on
  const f = [`0%{opacity:${wins.some(([a]) => a <= 0) ? on : off}}`]
  for (const [a, b] of wins) { if (a > 0) f.push(`${pct(a, T)}%{opacity:${on}}`); f.push(`${pct(b, T)}%{opacity:${off}}`) }
  f.push(`100%{opacity:${off}}`)
  return `.${cls}{animation:${cls}x ${T.toFixed(2)}s steps(1) infinite}` + loop(cls + 'x', f.join(''))
}

// The runner: two paper runs to the warrior's desk, then a long walk across the
// office to the right-hand desks and back.
const runner = new Route(), pCarry = [], pTray = []
for (let i = 0; i < 2; i++) {
  const e0 = runner.t
  runner.hold(0.9); const a = runner.t
  runner.go(0, 122).go(96, 122).hold(0.5); pCarry.push([a, runner.t]); const b = runner.t
  runner.hold(0.7).go(0, 122).go(0, 0).until(e0 + 12); pTray.push([b, runner.t - 0.4])
}
// her long walk keeps to a lane in front of the right-hand desks, not behind them
runner.hold(0.9); { const a = runner.t; runner.go(0, 156).go(600, 156).hold(0.6); pCarry.push([a, runner.t]) }
runner.hold(2.4).go(0, 156).go(0, 0).hold(1)
// Long hair: fills a cup, carries it all the way over to the warrior's side and
// back, then two cup runs to the scribe.
const longhair = new Route(), lFill = [], lCarry = [], lCup = [], lTalk = []
longhair.hold(1.6); lFill.push([0, longhair.t]); { const a = longhair.t; longhair.go(-600, 0).hold(0.6); lCarry.push([a, longhair.t]) }
longhair.hold(2.4).go(0, 0).hold(0.6)
for (let i = 0; i < 2; i++) {
  const e0 = longhair.t
  longhair.hold(1.6); lFill.push([e0, longhair.t]); const a = longhair.t
  longhair.go(-22, -108).hold(0.4); lCarry.push([a, longhair.t]); const b = longhair.t
  longhair.hold(1).go(0, 0).until(e0 + 12)
  lCup.push([b, longhair.t - 0.4]); lTalk.push([longhair.t - 2.6, longhair.t - 1])
}
longhair.until(48)
// Once a cycle, while both are home, the curvy woman passes her a note: a heart
// pops over each of them and she holds the note to her chest. 32.4 s is when the
// curvy woman is home and waving in her own loop.
const FLIRT = 32.4, lNote = [[FLIRT + 0.2, FLIRT + 3.2]]
if (longhair.t !== 48) throw new Error('long hair must keep a 48 s cycle to meet the curvy woman')
const lHands = [...lFill, ...lCarry].sort((p, q) => p[0] - q[0])
const ROUTES = moves('wk-p', runner) + shows('p-carry', runner.t, pCarry) + shows('p-rest', runner.t, pCarry, true) + shows('tray', runner.t, pTray)
  + moves('wk-l', longhair) + shows('l-fill', longhair.t, lFill) + shows('l-carry', longhair.t, lCarry) + shows('l-rest', longhair.t, lHands, true)
  + shows('desk-cup', longhair.t, lCup) + shows('t2', longhair.t, lTalk)
  + shows('l-note', 48, lNote) + shows('hk', 48, [[FLIRT, FLIRT + 1.8]]) + shows('hl', 48, [[FLIRT + 1, FLIRT + 3]])
const WORK = `
.scr-idle{opacity:0}.scr-work.a{opacity:1;animation:sa 2.4s steps(1) infinite}.scr-work.b{animation:sb 2.4s steps(1) infinite}
@keyframes sa{0%,49%{opacity:1}50%,100%{opacity:0}}@keyframes sb{0%,49%{opacity:0}50%,100%{opacity:1}}
.wk-b,.wk-k{animation-duration:12s;animation-iteration-count:infinite;animation-timing-function:steps(7)}
.wk-b{animation-name:mb}${loop('mb', '0%,30%{transform:translate(0,0)}45%,70%{transform:translate(88px,0)}85%,100%{transform:translate(0,0)}')}
.wk-k{animation-name:mk}${loop('mk', '0%,25%{transform:translate(0,0)}40%,50%{transform:translate(-28px,-104px)}65%,100%{transform:translate(0,0)}')}
.b-reach,.drawer{animation:breach 12s steps(1) infinite}${loop('breach', '0%,2%{opacity:0}3%,10%{opacity:1}11%,14%{opacity:0}15%,22%{opacity:1}23%,87%{opacity:0}88%,96%{opacity:1}97%,100%{opacity:0}')}
.b-rest{animation:brest 12s steps(1) infinite}${loop('brest', '0%,2%{opacity:1}3%,10%{opacity:0}11%,14%{opacity:1}15%,22%{opacity:0}23%,87%{opacity:1}88%,96%{opacity:0}97%,100%{opacity:1}')}
.b-raise{animation:braise 12s steps(1) infinite}${loop('braise', '0%,46%{opacity:0}47%,55%{opacity:1}56%,57%{opacity:0}58%,66%{opacity:1}67%,100%{opacity:0}')}
.b-rest2{animation:brest2 12s steps(1) infinite}${loop('brest2', '0%,46%{opacity:1}47%,55%{opacity:0}56%,57%{opacity:1}58%,66%{opacity:0}67%,100%{opacity:1}')}
.wb-new{animation:wbnew 12s steps(1) infinite}${loop('wbnew', '0%,59%{opacity:0}60%,96%{opacity:1}97%,100%{opacity:0}')}
.w-up{animation:wup 12s steps(1) infinite}${loop('wup', '0%,49%{opacity:1}50%,100%{opacity:0}')}
.w-hs{animation:whs 12s steps(1) infinite}${loop('whs', '0%,49%{opacity:0}50%,100%{opacity:1}')}
.w-talk{animation:wtalk 12s steps(1) infinite}${loop('wtalk', '0%,10%{opacity:1}11%,18%{opacity:0}19%,32%{opacity:1}33%,38%{opacity:0}39%,49%{opacity:1}50%,100%{opacity:0}')}
.w-write{animation:wwrite 12s steps(1) infinite}${loop('wwrite', '0%,49%{opacity:0}50%,100%{opacity:1}')}
.pen{animation:wwrite 12s steps(1) infinite,pen 1.2s steps(1) infinite}${loop('pen', '0%,49%{transform:translate(0,0)}50%,100%{transform:translate(4px,1px)}')}
.m-hl{animation:tap 1s steps(1) infinite}.m-hr{animation:tap 1s steps(1) .5s infinite}
@keyframes tap{0%,49%{transform:translate(0,0)}50%,100%{transform:translate(0,-2px)}}
.k-carry{animation:kcarry 12s steps(1) infinite}${loop('kcarry', '0%,24%{opacity:0}25%,45%{opacity:1}46%,100%{opacity:0}')}
.k-up{animation:kup 12s steps(1) infinite}${loop('kup', '0%,7%{opacity:0}8%,16%{opacity:1}17%,75%{opacity:0}76%,84%{opacity:1}85%,100%{opacity:0}')}
.k-rest{animation:krest 12s steps(1) infinite}${loop('krest', '0%,7%{opacity:1}8%,16%{opacity:0}17%,24%{opacity:1}25%,45%{opacity:0}46%,75%{opacity:1}76%,84%{opacity:0}85%,100%{opacity:1}')}
.t1{animation:t1 12s steps(1) infinite}${loop('t1', '0%,3%{opacity:0}4%,20%{opacity:1}21%,69%{opacity:0}70%,82%{opacity:1}83%,100%{opacity:0}')}
.tray2{animation:tray2 12s steps(1) infinite}${loop('tray2', '0%,45%{opacity:0}46%,96%{opacity:1}97%,100%{opacity:0}')}
${ROUTES}`
const IDLE = ``

const svgOpen = (vb, par, cls = '') => `<svg ${cls ? `class="${cls}" ` : ''}x="0" y="0" width="100%" height="100%" viewBox="${vb}" preserveAspectRatio="${par}" overflow="visible">`
const BODY = [
  svgOpen('0 0 640 360', 'xMidYMin slice'), ...bg, '</svg>',
  svgOpen('0 0 240 520', 'xMinYMin meet', 'leftg'), ...left, '</svg>',
  svgOpen('0 0 240 520', 'xMaxYMin meet', 'rightg'), ...right, '</svg>',
].join('')

const css = s => s.replace(/\n/g, '')
const ts = `// Generated by art/build-scene.mjs. Edit that file and re-run it; do not edit this one by hand.
const BODY = ${JSON.stringify(BODY)}
const COMMON = ${JSON.stringify(css(COMMON))}
const WORK = ${JSON.stringify(css(WORK))}
const IDLE = ${JSON.stringify(IDLE)}

/** The office scene; \`working\` sets everyone to their tasks. */
export function sceneSvg(working: boolean): string {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" shape-rendering="crispEdges" style="background:#14100c"><style>' + COMMON + (working ? WORK : IDLE) + '</style>' + BODY + '</svg>'
}
`
const here = dirname(fileURLToPath(import.meta.url))
writeFileSync(join(here, '..', 'hooks', 'scene.ts'), ts)
const full = BODY.length + css(COMMON).length + css(WORK).length + 200
console.log('scene chars ~', full, full < 131072 ? 'OK' : 'TOO BIG')
const page = (w, W, H) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" shape-rendering="crispEdges" style="background:#14100c"><style>${css(COMMON)}${w ? css(WORK) : IDLE}</style>${BODY}</svg>`
writeFileSync(join(here, 'preview-working.svg'), page(true, 1600, 900))
writeFileSync(join(here, 'preview-idle.svg'), page(false, 1600, 900))
if (process.env.SIZES) for (const [n, arr] of Object.entries({ bg, left, right })) console.log(n, arr.map(s => s.length).join(' '))
