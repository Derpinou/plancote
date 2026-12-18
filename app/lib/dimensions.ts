import type { Circle2, Dimension, Projection, Vec2 } from './types'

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

  // equal radii (±0.5 %) of the same kind share one dimension on their first occurrence: "2× Ø8", "4× R6"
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
  for (const { c, count } of groups) {
    const kind = c.full ? 'diameter' : 'radius'
    const text = c.full ? `Ø${formatValue(2 * c.r)}` : `R${formatValue(c.r)}`
    dims.push({ id: newId(), kind, c: [...c.c], r: c.r, angle: Math.PI / 4, ...(count > 1 ? { label: `${count}× ${text}` } : {}) })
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

/** French style: max 2 decimals, no trailing zeros, comma separator ("12,5", "40", "6,35"). */
export function formatValue(v: number): string {
  return String(Number(v.toFixed(2))).replace('.', ',')
}
