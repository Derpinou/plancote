// SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS
import type { Circle2, Dimension, Projection, Unit, Vec2 } from './types'

let counter = 0
export function newId(): string {
  return `d${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

/** Extreme drawing vertex along an axis; ties go to the point nearest the dimension line (lowest y / lowest x). */
function extreme(points: Vec2[], axis: 0 | 1, sign: 1 | -1): Vec2 {
  const other = axis === 0 ? 1 : 0
  const eps = 1e-9
  let best = points[0]!
  for (const p of points) {
    const d = sign * (p[axis] - best[axis])
    if (d > eps || (d > -eps && p[other] < best[other])) best = p
  }
  return best
}

/** Overall width/height plus one Ø per full circle and one R per arc. */
export function autoDimensions(p: Projection): Dimension[] {
  const points = p.visible.length ? p.visible.flat() : p.hidden.flat()
  if (!points.length) return []

  const { minX, minY, maxX, maxY } = p.bounds
  const size = Math.max(maxX - minX, maxY - minY)
  const gap = Math.max(0.08 * size, 5)
  const tiny = 1e-6 * (size || 1)
  const dims: Dimension[] = []

  if (maxX - minX > tiny) {
    dims.push({ id: newId(), kind: 'linear', axis: 'x', a: extreme(points, 0, -1), b: extreme(points, 0, 1), offset: minY - gap })
  }
  if (maxY - minY > tiny) {
    dims.push({ id: newId(), kind: 'linear', axis: 'y', a: extreme(points, 1, -1), b: extreme(points, 1, 1), offset: minX - gap })
  }

  // equal radii (±0.5 %) of the same kind share one dimension on their first occurrence ("2× Ø8", "4× R6")
  const tol = 1e-3 * size
  const groups: { c: Circle2, count: number, centers: Vec2[] }[] = []
  for (const c of [...p.circles].sort((a, b) => Number(b.full) - Number(a.full))) {
    if (c.r < 0.005 * size) continue
    const g = groups.find(g => g.c.full === c.full && Math.abs(g.c.r - c.r) <= 0.005 * g.c.r)
    if (g?.centers.some(o => Math.hypot(o[0] - c.c[0], o[1] - c.c[1]) <= tol)) continue // same circle twice
    if (g) {
      g.count++
      g.centers.push(c.c)
    } else {
      groups.push({ c, count: 1, centers: [c.c] })
    }
  }
  // concentric circles (chamfers, shoulders) get fanned-out leaders so their texts don't stack
  const ANGLES = [1, 3, -1, -3, 2, -2, 0, 4].map(k => (k * Math.PI) / 4)
  const used: Vec2[] = []
  for (const { c, count } of groups) {
    const kind = c.full ? 'diameter' : 'radius'
    const n = used.filter(o => Math.hypot(o[0] - c.c[0], o[1] - c.c[1]) <= tol).length
    used.push(c.c)
    dims.push({ id: newId(), kind, c: [...c.c], r: c.r, angle: ANGLES[n % ANGLES.length]!, ...(count > 1 ? { count } : {}) })
  }
  return dims
}

/** Value shown on the drawing, in model units (mm). */
export function dimensionValue(d: Dimension): number {
  if (d.kind !== 'linear') return d.kind === 'diameter' ? 2 * d.r : d.r
  const dx = d.b[0] - d.a[0], dy = d.b[1] - d.a[1]
  if (d.axis === 'x') return Math.abs(dx)
  if (d.axis === 'y') return Math.abs(dy)
  return Math.hypot(dx, dy)
}

/**
 * A length given in mm, shown in `unit`: mm with max 2 decimals, inches with max 3; no trailing zeros, locale separator.
 * `fileK` = mm per STL file unit: round numbers are round in the unit the part was designed in.
 */
export function formatValue(v: number, sep = ',', unit: Unit = 'mm', fileK = 1): string {
  // STL facets never quite reach a cylinder's true extent (39,99 for Ø40): snap within 0.02 to the 0.1 grid, in file units.
  // shortcut: a true 12.49 also shows "12,5"; upgrade to a per-drawing precision setting if that bites.
  const f = v / fileK
  const r = Math.round(f * 10) / 10
  if (Math.abs(f - r) < 0.02) v = r * fileK
  if (unit === 'in') v /= 25.4
  return String(Number(v.toFixed(unit === 'in' ? 3 : 2))).replace('.', sep)
}

/** Dimension of the part scaled by k (user text overrides are kept as typed). */
export function scaleDimension(d: Dimension, k: number): Dimension {
  const s = (q: Vec2): Vec2 => [q[0] * k, q[1] * k]
  return d.kind === 'linear' ? { ...d, a: s(d.a), b: s(d.b), offset: d.offset * k } : { ...d, c: s(d.c), r: d.r * k }
}
