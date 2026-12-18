// SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS
// Paper-space geometry for drawings: everything returned here is in paper mm,
// origin at the drawing's bbox center, y DOWN (SVG convention).
import type { Dimension, Projection, Unit, Vec2 } from './types'
import { dimensionValue, formatValue } from './dimensions'

export const STYLE = {
  text: 3,
  arrow: 2.5,
  arrowHalfWidth: 0.45,
  extGap: 1,
  extOver: 1.5,
  leader: 5,
  visible: 0.35,
  hidden: 0.25,
  thin: 0.18,
  dash: '2 1',
  center: '5 1 1 1',
  font: 'Helvetica, Arial, sans-serif',
}

export type Mapper = (p: Vec2) => Vec2

export function center(p: Projection): Vec2 {
  return [(p.bounds.minX + p.bounds.maxX) / 2, (p.bounds.minY + p.bounds.maxY) / 2]
}

export function makeMapper(p: Projection, s: number): Mapper {
  const [cx, cy] = center(p)
  return ([x, y]) => [(x - cx) * s, -(y - cy) * s]
}

export function unmap(p: Projection, s: number, [px, py]: Vec2): Vec2 {
  const [cx, cy] = center(p)
  return [px / s + cx, -py / s + cy]
}

export function textWidth(t: string, size = STYLE.text) {
  return t.length * size * 0.56
}

export interface DimText {
  x: number
  y: number
  rot: number
  anchor: 'start' | 'middle' | 'end'
  value: string
}

export interface DimGraphic {
  lines: [Vec2, Vec2][]
  arrows: [Vec2, Vec2, Vec2][]
  text: DimText
  extent: Vec2[]
}

const add = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]]
const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]]
const mul = (a: Vec2, k: number): Vec2 => [a[0] * k, a[1] * k]
const len = (a: Vec2) => Math.hypot(a[0], a[1])
const unit = (a: Vec2): Vec2 => {
  const l = len(a) || 1
  return [a[0] / l, a[1] / l]
}

function arrow(tip: Vec2, dir: Vec2): [Vec2, Vec2, Vec2] {
  const u = unit(dir)
  const n: Vec2 = [-u[1], u[0]]
  const base = sub(tip, mul(u, STYLE.arrow))
  return [tip, add(base, mul(n, STYLE.arrowHalfWidth)), sub(base, mul(n, STYLE.arrowHalfWidth))]
}

export interface NumberFormat {
  sep: string
  unit: Unit
  /** mm per STL file unit (rounding happens in file units) */
  fileK?: number
}
const MM: NumberFormat = { sep: ',', unit: 'mm' }

export function dimText(d: Dimension, fmt: NumberFormat = MM): string {
  if (d.label) return d.label
  const v = formatValue(dimensionValue(d), fmt.sep, fmt.unit, fmt.fileK)
  if (d.kind === 'linear') return v
  const txt = d.kind === 'diameter' ? `Ø${v}` : `R${v}`
  return d.count && d.count > 1 ? `${d.count}× ${txt}` : txt
}

/** Extension line from a measured point toward the dimension line, with ISO gap and overshoot. */
function extLine(from: Vec2, to: Vec2): [Vec2, Vec2] | null {
  const v = sub(to, from)
  if (len(v) <= STYLE.extGap) return null
  const u = unit(v)
  return [add(from, mul(u, STYLE.extGap)), add(to, mul(u, STYLE.extOver))]
}

/** Dimension line between p1 and p2 with arrows inside, or outside when there is no room. */
function dimLine(p1: Vec2, p2: Vec2, g: DimGraphic) {
  const u = unit(sub(p2, p1))
  if (len(sub(p2, p1)) >= 2 * STYLE.arrow + 1) {
    g.lines.push([p1, p2])
    g.arrows.push(arrow(p1, mul(u, -1)), arrow(p2, u))
  } else {
    const ext = STYLE.arrow + 2
    g.lines.push([sub(p1, mul(u, ext)), add(p2, mul(u, ext))])
    g.arrows.push(arrow(p1, u), arrow(p2, mul(u, -1)))
  }
}

export function dimGraphic(d: Dimension, map: Mapper, s: number, fmt: NumberFormat = MM): DimGraphic {
  const value = dimText(d, fmt)
  const g: DimGraphic = { lines: [], arrows: [], text: { x: 0, y: 0, rot: 0, anchor: 'middle', value }, extent: [] }

  if (d.kind === 'linear') {
    const A = map(d.a)
    const B = map(d.b)
    let P1: Vec2, P2: Vec2
    if (d.axis === 'x') {
      const ly = map([0, d.offset])[1]
      P1 = [A[0], ly]
      P2 = [B[0], ly]
    } else if (d.axis === 'y') {
      const lx = map([d.offset, 0])[0]
      P1 = [lx, A[1]]
      P2 = [lx, B[1]]
    } else {
      const u = unit(sub(d.b, d.a))
      const n: Vec2 = [-u[1], u[0]]
      P1 = map(add(d.a, mul(n, d.offset)))
      P2 = map(add(d.b, mul(n, d.offset)))
    }
    for (const e of [extLine(A, P1), extLine(B, P2)]) if (e) g.lines.push(e)
    dimLine(P1, P2, g)

    // Text above the line, kept readable (never upside down).
    let rot = (Math.atan2(P2[1] - P1[1], P2[0] - P1[0]) * 180) / Math.PI
    if (rot > 90) rot -= 180
    if (rot <= -90) rot += 180
    if (d.axis === 'y') rot = -90
    const r = (rot * Math.PI) / 180
    const up: Vec2 = [Math.sin(r), -Math.cos(r)]
    const mid = mul(add(P1, P2), 0.5)
    const pos = add(mid, mul(up, 1))
    g.text = { x: pos[0], y: pos[1], rot, anchor: 'middle', value }
    const half = mul([Math.cos(r), Math.sin(r)], textWidth(value) / 2)
    g.extent.push(...g.lines.flat(), add(pos, half), sub(pos, half), add(add(pos, half), mul(up, STYLE.text)))
    return g
  }

  // diameter / radius: leader along `angle`, horizontal shoulder carrying the text.
  const C = map(d.c)
  const rp = d.r * s
  const u: Vec2 = [Math.cos(d.angle), -Math.sin(d.angle)]
  const P2 = add(C, mul(u, rp))
  const P3 = add(C, mul(u, rp + STYLE.leader))
  const h = u[0] >= 0 ? 1 : -1
  const P4: Vec2 = [P3[0] + h * (textWidth(value) + 1), P3[1]]

  if (d.kind === 'diameter' && rp >= 2 * STYLE.arrow + 1) {
    const P1 = sub(C, mul(u, rp))
    g.lines.push([P1, P3])
    g.arrows.push(arrow(P1, mul(u, -1)), arrow(P2, u))
  } else if (d.kind === 'radius' && rp >= STYLE.arrow + 1) {
    g.lines.push([C, P3])
    g.arrows.push(arrow(P2, u))
  } else {
    // too small: arrow comes from outside
    g.lines.push([P2, P3])
    g.arrows.push(arrow(P2, mul(u, -1)))
  }
  g.lines.push([P3, P4])
  g.text = { x: P3[0] + h * 0.5, y: P3[1] - 0.8, rot: 0, anchor: h > 0 ? 'start' : 'end', value }
  g.extent.push(...g.lines.flat(), [P4[0], P4[1] - STYLE.text - 1])
  return g
}

/** Dash-dot center lines for full circles. */
export function centerLines(p: Projection, map: Mapper, s: number): [Vec2, Vec2][] {
  const out: [Vec2, Vec2][] = []
  for (const c of p.circles) {
    if (!c.full) continue
    const C = map(c.c)
    const e = c.r * s + 2
    out.push([[C[0] - e, C[1]], [C[0] + e, C[1]]], [[C[0], C[1] - e], [C[0], C[1] + e]])
  }
  return out
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** Paper-space bbox of a drawing and its dimensions. */
export function drawingBox(p: Projection, dims: Dimension[], s: number): Box {
  const map = makeMapper(p, s)
  const pts: Vec2[] = [map([p.bounds.minX, p.bounds.minY]), map([p.bounds.maxX, p.bounds.maxY])]
  for (const d of dims) pts.push(...dimGraphic(d, map, s).extent)
  const xs = pts.map(q => q[0])
  const ys = pts.map(q => q[1])
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

/** Points a manual dimension can snap to (model coords): polyline vertices and circle centers. */
export function snapPoints(p: Projection, withHidden: boolean): Vec2[] {
  const seen = new Map<string, Vec2>()
  const eps = Math.max(p.bounds.maxX - p.bounds.minX, p.bounds.maxY - p.bounds.minY) * 1e-5
  const push = (q: Vec2) => seen.set(`${Math.round(q[0] / eps)},${Math.round(q[1] / eps)}`, q)
  for (const line of withHidden ? [...p.visible, ...p.hidden] : p.visible) line.forEach(push)
  for (const c of p.circles) push(c.c)
  return [...seen.values()]
}

export function polylinePath(lines: Vec2[][], map: Mapper): string {
  let d = ''
  for (const line of lines) {
    line.forEach((q, i) => {
      const [x, y] = map(q)
      d += `${i ? 'L' : 'M'}${x.toFixed(3)} ${y.toFixed(3)}`
    })
  }
  return d
}
