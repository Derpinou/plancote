// SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS
import { BufferAttribute, BufferGeometry, DoubleSide, Ray } from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import type { Bounds2, Circle2, Projection, Vec2, Vec3, ViewSpec } from './types'

/** 2D segment [ax, ay, bx, by] */
type Seg = [number, number, number, number]

// ---------- small vector helpers ----------

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const len3 = (a: Vec3) => Math.hypot(a[0], a[1], a[2])
function normalize(a: Vec3): Vec3 {
  const l = len3(a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

/** Orthonormal screen frame: x = right, y = up, viewer looks along dir (right-handed, -dir toward the viewer). */
function viewFrame(view: ViewSpec) {
  const dir = normalize(view.dir)
  let right = cross(dir, view.up)
  if (len3(right) < 1e-9) right = cross(dir, Math.abs(dir[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0])
  right = normalize(right)
  return { dir, right, up: cross(right, dir) }
}

// ---------- views ----------

export const standardViews: Record<'front' | 'back' | 'top' | 'bottom' | 'left' | 'right', ViewSpec> = {
  front: { dir: [0, 1, 0], up: [0, 0, 1] },
  back: { dir: [0, -1, 0], up: [0, 0, 1] },
  top: { dir: [0, 0, -1], up: [0, 1, 0] },
  bottom: { dir: [0, 0, 1], up: [0, -1, 0] },
  left: { dir: [1, 0, 0], up: [0, 0, 1] },
  right: { dir: [-1, 0, 0], up: [0, 0, 1] },
}

/** View looking straight at a face whose outward normal is n. */
export function viewFromNormal(n: Vec3): ViewSpec {
  const nn = normalize(n)
  const dir: Vec3 = [0 - nn[0], 0 - nn[1], 0 - nn[2]] // 0 - x avoids -0 components
  const ref: Vec3 = Math.abs(nn[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0]
  const d = dot(ref, dir)
  const up = normalize([ref[0] - d * dir[0], ref[1] - d * dir[1], ref[2] - d * dir[2]])
  return { dir, up }
}

/** Rotate the screen-up around dir by 90° steps; +1 turns the drawing counter-clockwise. */
export function rotateView(v: ViewSpec, quarterTurns: number): ViewSpec {
  let { dir, up } = viewFrame(v)
  const k = ((Math.round(quarterTurns) % 4) + 4) % 4
  for (let i = 0; i < k; i++) up = cross(dir, up)
  return { dir, up }
}

// ---------- mesh welding / adjacency ----------

interface Mesh {
  pos: number[]
  tris: number[]
  normals: number[]
  diag: number
}

function weld(geometry: BufferGeometry): Mesh | null {
  const attr = geometry.getAttribute('position')
  if (!attr || attr.count < 3) return null
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < attr.count; i++) {
    const p = [attr.getX(i), attr.getY(i), attr.getZ(i)]
    for (let k = 0; k < 3; k++) {
      if (p[k]! < min[k]!) min[k] = p[k]!
      if (p[k]! > max[k]!) max[k] = p[k]!
    }
  }
  const diag = Math.hypot(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!)
  if (!(diag > 0) || !Number.isFinite(diag)) return null

  const q = 1e-6 * diag
  const ids = new Map<string, number>()
  const remap = new Int32Array(attr.count)
  const pos: number[] = []
  for (let i = 0; i < attr.count; i++) {
    const x = attr.getX(i), y = attr.getY(i), z = attr.getZ(i)
    const key = `${Math.round(x / q)},${Math.round(y / q)},${Math.round(z / q)}`
    let id = ids.get(key)
    if (id === undefined) {
      id = pos.length / 3
      ids.set(key, id)
      pos.push(x, y, z)
    }
    remap[i] = id
  }

  const index = geometry.getIndex()
  const n = index ? index.count : attr.count
  const minArea2 = 1e-10 * diag * diag
  const tris: number[] = []
  const normals: number[] = []
  for (let t = 0; t + 2 < n; t += 3) {
    const a = remap[index ? index.getX(t) : t]!
    const b = remap[index ? index.getX(t + 1) : t + 1]!
    const c = remap[index ? index.getX(t + 2) : t + 2]!
    if (a === b || b === c || a === c) continue
    const ux = pos[3 * b]! - pos[3 * a]!, uy = pos[3 * b + 1]! - pos[3 * a + 1]!, uz = pos[3 * b + 2]! - pos[3 * a + 2]!
    const vx = pos[3 * c]! - pos[3 * a]!, vy = pos[3 * c + 1]! - pos[3 * a + 1]!, vz = pos[3 * c + 2]! - pos[3 * a + 2]!
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const l = Math.hypot(nx, ny, nz)
    if (l < minArea2) continue
    tris.push(a, b, c)
    normals.push(nx / l, ny / l, nz / l)
  }
  return tris.length ? { pos, tris, normals, diag } : null
}

/** Edges worth drawing for this view: feature, boundary/non-manifold, silhouette. Returns vertex index pairs. */
function drawableEdges(m: Mesh, dir: Vec3, featureAngle: number): number[] {
  const nv = m.pos.length / 3
  const edgeOf = new Map<number, number>()
  const verts: number[] = []
  const faces: number[] = []
  const count: number[] = []
  for (let t = 0; t < m.tris.length / 3; t++) {
    for (let k = 0; k < 3; k++) {
      const a = m.tris[3 * t + k]!, b = m.tris[3 * t + ((k + 1) % 3)]!
      const lo = Math.min(a, b), hi = Math.max(a, b)
      const key = lo * nv + hi
      const e = edgeOf.get(key)
      if (e === undefined) {
        edgeOf.set(key, count.length)
        verts.push(lo, hi)
        faces.push(t, -1)
        count.push(1)
      } else {
        if (count[e] === 1) faces[2 * e + 1] = t
        count[e]!++
      }
    }
  }

  const cosFeat = Math.cos((featureAngle * Math.PI) / 180)
  const N = m.normals
  const facing = (f: number) => N[3 * f]! * dir[0] + N[3 * f + 1]! * dir[1] + N[3 * f + 2]! * dir[2]
  const out: number[] = []
  for (let e = 0; e < count.length; e++) {
    let draw = count[e] !== 2
    if (!draw) {
      const f0 = faces[2 * e]!, f1 = faces[2 * e + 1]!
      const c = N[3 * f0]! * N[3 * f1]! + N[3 * f0 + 1]! * N[3 * f1 + 1]! + N[3 * f0 + 2]! * N[3 * f1 + 2]!
      draw = c < cosFeat || (facing(f0) < -1e-6) !== (facing(f1) < -1e-6)
    }
    if (draw) out.push(verts[2 * e]!, verts[2 * e + 1]!)
  }
  return out
}

// ---------- hidden-line classification ----------

// coarse visibility samples per view; bounds the cost on meshes with many long sharp edges
const RAY_BUDGET = 100_000

/** Project every drawable edge, split into visible / hidden pieces by ray casting toward the viewer. */
function classifyEdges(m: Mesh, edges: number[], frame: ReturnType<typeof viewFrame>) {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(m.pos), 3))
  g.setIndex(new BufferAttribute(new Uint32Array(m.tris), 1))
  const bvh = new MeshBVH(g)

  const { dir, right, up } = frame
  const ray = new Ray()
  ray.direction.set(-dir[0], -dir[1], -dir[2])
  const near = 1e-4 * m.diag
  const zero = 1e-5 * m.diag
  const fine = m.diag / 1000
  const P = m.pos
  const edgeLen = (i: number) => {
    const a = 3 * edges[i]!, b = 3 * edges[i + 1]!
    return Math.hypot(P[b]! - P[a]!, P[b + 1]! - P[a + 1]!, P[b + 2]! - P[a + 2]!)
  }
  let total = 0
  for (let i = 0; i < edges.length; i += 2) total += edgeLen(i)
  // shortcut: an occluder narrower than `coarse` lying strictly between two samples of an edge is missed;
  // lower the spacing if real parts show such misses
  const coarse = Math.max(m.diag / 100, total / RAY_BUDGET)

  const visible: Seg[] = []
  const hidden: Seg[] = []
  for (let i = 0; i < edges.length; i += 2) {
    const a = 3 * edges[i]!, b = 3 * edges[i + 1]!
    const p0: Vec3 = [P[a]!, P[a + 1]!, P[a + 2]!]
    const d: Vec3 = [P[b]! - p0[0], P[b + 1]! - p0[1], P[b + 2]! - p0[2]]
    const ax = dot(p0, right), ay = dot(p0, up)
    const dx = dot(d, right), dy = dot(d, up)
    if (Math.hypot(dx, dy) < zero) continue // edge seen end-on

    // n fine sub-segments, classified by their midpoint; sampled coarsely, bisected where the class flips
    const L = edgeLen(i)
    const n = Math.max(1, Math.ceil(L / fine))
    const samples = Math.min(n, Math.max(1, Math.ceil(L / coarse)))
    const hiddenAt = (k: number) => {
      const t = (k + 0.5) / n
      ray.origin.set(p0[0] + t * d[0], p0[1] + t * d[1], p0[2] + t * d[2])
      return bvh.raycastFirst(ray, DoubleSide, near) !== null
    }
    const emit = (k0: number, k1: number, h: boolean) =>
      (h ? hidden : visible).push([ax + (k0 / n) * dx, ay + (k0 / n) * dy, ax + (k1 / n) * dx, ay + (k1 / n) * dy])

    let start = 0
    let prevK = Math.floor((0.5 * n) / samples)
    let prevH = hiddenAt(prevK)
    for (let j = 1; j < samples; j++) {
      const k = Math.floor(((j + 0.5) * n) / samples)
      const h = hiddenAt(k)
      if (h !== prevH) {
        let lo = prevK, hi = k
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1
          if (hiddenAt(mid) === prevH) lo = mid
          else hi = mid
        }
        emit(start, hi, prevH)
        start = hi
      }
      prevK = k
      prevH = h
    }
    emit(start, n, prevH)
  }
  return { visible, hidden }
}

// ---------- 2D cleanup ----------

const segLen = (s: Seg) => Math.hypot(s[2] - s[0], s[3] - s[1])

/** Spatial hash of segments, sampled every half cell so any near-collinear overlap is found in the 3x3 neighbourhood. */
function segGrid(cell: number, ox: number, oy: number) {
  const cells = new Map<number, number[]>()
  const segs: Seg[] = []
  const seen: number[] = []
  let stamp = 0
  const walk = (s: Seg, fn: (ix: number, iy: number) => void) => {
    const n = Math.max(1, Math.ceil(segLen(s) / (cell / 2)))
    for (let i = 0; i <= n; i++) {
      fn(Math.floor((s[0] + ((s[2] - s[0]) * i) / n - ox) / cell), Math.floor((s[1] + ((s[3] - s[1]) * i) / n - oy) / cell))
    }
  }
  return {
    add(s: Seg) {
      const id = segs.push(s) - 1
      seen.push(0)
      walk(s, (ix, iy) => {
        const k = ix * 4194304 + iy
        const list = cells.get(k)
        if (!list) cells.set(k, [id])
        else if (list[list.length - 1] !== id) list.push(id)
      })
    },
    /** Segments registered near s, each once. */
    near(s: Seg, into: Seg[]) {
      stamp++
      const visited = new Set<number>()
      walk(s, (ix, iy) => {
        for (let i = -1; i <= 1; i++) {
          for (let j = -1; j <= 1; j++) {
            const k = (ix + i) * 4194304 + iy + j
            if (visited.has(k)) continue
            visited.add(k)
            for (const id of cells.get(k) ?? []) {
              if (seen[id] !== stamp) {
                seen[id] = stamp
                into.push(segs[id]!)
              }
            }
          }
        }
      })
      return into
    },
  }
}

/** Parameter interval of s covered by t, if t lies on s's line (within tol). */
function coverOf(s: Seg, t: Seg, tol: number): [number, number] | null {
  const dx = s[2] - s[0], dy = s[3] - s[1]
  const l2 = dx * dx + dy * dy
  const l = Math.sqrt(l2)
  const d1 = ((t[0] - s[0]) * dy - (t[1] - s[1]) * dx) / l
  const d2 = ((t[2] - s[0]) * dy - (t[3] - s[1]) * dx) / l
  if (Math.abs(d1) > tol || Math.abs(d2) > tol) return null
  const u1 = ((t[0] - s[0]) * dx + (t[1] - s[1]) * dy) / l2
  const u2 = ((t[2] - s[0]) * dx + (t[3] - s[1]) * dy) / l2
  return u1 < u2 ? [u1, u2] : [u2, u1]
}

/** Parts of s not covered by any blocker; remainders shorter than tol are dropped. */
function subtract(s: Seg, blockers: Iterable<Seg>, tol: number): Seg[] {
  const iv: [number, number][] = []
  for (const t of blockers) {
    const c = coverOf(s, t, tol)
    if (c && c[1] > 0 && c[0] < 1) iv.push(c)
  }
  if (!iv.length) return [s]
  iv.sort((a, b) => a[0] - b[0])
  const out: Seg[] = []
  const l = segLen(s)
  const piece = (u0: number, u1: number) => {
    if ((u1 - u0) * l < tol) return
    const dx = s[2] - s[0], dy = s[3] - s[1]
    out.push([s[0] + u0 * dx, s[1] + u0 * dy, s[0] + u1 * dx, s[1] + u1 * dy])
  }
  let cur = 0
  for (const [a, b] of iv) {
    if (a > cur) piece(cur, Math.min(a, 1))
    cur = Math.max(cur, b)
    if (cur >= 1) break
  }
  if (cur < 1) piece(cur, 1)
  return out
}

/** Dedupe overlapping visible lines, then remove hidden pieces lying on visible (or already kept hidden) lines. */
function cleanup(vis: Seg[], hid: Seg[], diag: number) {
  const tol = 1e-3 * diag
  const zero = 1e-5 * diag
  let ox = Infinity, oy = Infinity
  for (const s of [...vis, ...hid]) {
    ox = Math.min(ox, s[0], s[2])
    oy = Math.min(oy, s[1], s[3])
  }
  const cell = diag / 100
  ox -= 2 * cell
  oy -= 2 * cell
  const byLength = (a: Seg, b: Seg) => segLen(b) - segLen(a)

  const vg = segGrid(cell, ox, oy)
  const keptVis: Seg[] = []
  for (const s of vis.filter(s => segLen(s) >= zero).sort(byLength)) {
    for (const p of subtract(s, vg.near(s, []), tol)) {
      keptVis.push(p)
      vg.add(p)
    }
  }

  const hg = segGrid(cell, ox, oy)
  const keptHid: Seg[] = []
  for (const s of hid.filter(s => segLen(s) >= zero).sort(byLength)) {
    for (const p of subtract(s, hg.near(s, vg.near(s, [])), tol)) {
      keptHid.push(p)
      hg.add(p)
    }
  }
  return { visible: keptVis, hidden: keptHid }
}

// ---------- chaining ----------

/** Join segments sharing endpoints into polylines; chains stop at junctions. Closed loops repeat their first point. */
function chain(segs: Seg[], tol: number): Vec2[][] {
  const grid = new Map<string, number[]>()
  const pts: Vec2[] = []
  const nodeOf = (x: number, y: number) => {
    const ix = Math.floor(x / tol), iy = Math.floor(y / tol)
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const id of grid.get(`${ix + i},${iy + j}`) ?? []) {
          if (Math.hypot(pts[id]![0] - x, pts[id]![1] - y) <= tol) return id
        }
      }
    }
    const id = pts.length
    pts.push([x, y])
    const k = `${ix},${iy}`
    const list = grid.get(k)
    if (list) list.push(id)
    else grid.set(k, [id])
    return id
  }

  const ends: number[] = []
  const adj: number[][] = []
  segs.forEach((s, i) => {
    const a = nodeOf(s[0], s[1]), b = nodeOf(s[2], s[3])
    ends.push(a, b)
    if (a === b) return
    ;(adj[a] ??= []).push(i)
    ;(adj[b] ??= []).push(i)
  })
  const used = new Uint8Array(segs.length)
  const deg = (n: number) => adj[n]?.length ?? 0

  const walk = (node: number, s: number) => {
    const line: Vec2[] = [pts[node]!]
    let cur = node
    for (;;) {
      used[s] = 1
      cur = ends[2 * s] === cur ? ends[2 * s + 1]! : ends[2 * s]!
      line.push(pts[cur]!)
      if (deg(cur) !== 2) break
      const next = adj[cur]!.find(i => !used[i])
      if (next === undefined) break
      s = next
    }
    return line
  }

  const lines: Vec2[][] = []
  for (let n = 0; n < pts.length; n++) {
    if (deg(n) === 2) continue
    for (const s of adj[n] ?? []) if (!used[s]) lines.push(walk(n, s))
  }
  for (let s = 0; s < segs.length; s++) {
    if (!used[s] && ends[2 * s] !== ends[2 * s + 1]) lines.push(walk(ends[2 * s]!, s))
  }
  return lines
}

// ---------- simplification ----------

function distToSeg(p: Vec2, a: Vec2, b: Vec2) {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const l2 = dx * dx + dy * dy
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}

function douglasPeucker(pts: Vec2[], tol: number): Vec2[] {
  if (pts.length < 3) return pts
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack: [number, number][] = [[0, pts.length - 1]]
  while (stack.length) {
    const [i, j] = stack.pop()!
    let best = -1, bestD = tol
    for (let k = i + 1; k < j; k++) {
      const d = distToSeg(pts[k]!, pts[i]!, pts[j]!)
      if (d > bestD) { bestD = d; best = k }
    }
    if (best >= 0) {
      keep[best] = 1
      stack.push([i, best], [best, j])
    }
  }
  return pts.filter((_, i) => keep[i])
}

const isClosed = (line: Vec2[], tol: number) =>
  line.length > 3 && Math.hypot(line[0]![0] - line.at(-1)![0], line[0]![1] - line.at(-1)![1]) <= tol

function simplify(line: Vec2[], tol: number): Vec2[] {
  if (!isClosed(line, tol)) return douglasPeucker(line, tol)
  // split the loop at its farthest point so both halves have distinct ends
  let far = 0, farD = -1
  line.forEach((p, i) => {
    const d = Math.hypot(p[0] - line[0]![0], p[1] - line[0]![1])
    if (d > farD) { farD = d; far = i }
  })
  let out = [...douglasPeucker(line.slice(0, far + 1), tol), ...douglasPeucker(line.slice(far), tol).slice(1)]
  if (out.length > 4 && distToSeg(out[0]!, out.at(-2)!, out[1]!) < tol) {
    out = out.slice(1, -1)
    out.push(out[0]!)
  }
  return out
}

// ---------- circle detection ----------

/** Kasa least-squares circle fit (on centred coordinates for stability). */
function fitCircle(pts: Vec2[]): Circle2 | null {
  const n = pts.length
  let mx = 0, my = 0
  for (const p of pts) { mx += p[0]; my += p[1] }
  mx /= n
  my /= n
  let sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0, sz = 0
  for (const p of pts) {
    const x = p[0] - mx, y = p[1] - my, z = x * x + y * y
    sxx += x * x; syy += y * y; sxy += x * y; sxz += x * z; syz += y * z; sz += z
  }
  const det = sxx * syy - sxy * sxy
  if (Math.abs(det) < 1e-12 * (sxx + syy) ** 2) return null
  const D = (-sxz * syy + syz * sxy) / det
  const E = (-syz * sxx + sxz * sxy) / det
  const F = -sz / n
  const r = Math.sqrt((D * D + E * E) / 4 - F)
  return Number.isFinite(r) ? { c: [mx - D / 2, my - E / 2], r, full: false } : null
}

const fits = (c: Circle2, p: Vec2, rel = 0.01) => Math.abs(Math.hypot(p[0] - c.c[0], p[1] - c.c[1]) - c.r) <= rel * c.r
// tessellation vertices sit exactly on true arcs; a looser fit also accepts pieces of ellipses (oblique views)
const ARC_TOL = 0.002

function sweep(c: Circle2, pts: Vec2[]) {
  let total = 0
  for (let i = 1; i < pts.length; i++) {
    let a = Math.atan2(pts[i]![1] - c.c[1], pts[i]![0] - c.c[0]) - Math.atan2(pts[i - 1]![1] - c.c[1], pts[i - 1]![0] - c.c[0])
    if (a > Math.PI) a -= 2 * Math.PI
    if (a < -Math.PI) a += 2 * Math.PI
    total += a
  }
  return Math.abs(total)
}

function turn(a: Vec2, b: Vec2, c: Vec2) {
  const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1]
  return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
}

const MIN_TURN = 0.1 * (Math.PI / 180)
const MAX_TURN = 46 * (Math.PI / 180) // allows octagons (8 vertices) and finer tessellations

function circlesOf(line: Vec2[], tol: number, maxR: number): Circle2[] {
  const closed = isClosed(line, tol)
  // drop collinear vertices (visibility splits etc.) so turns reflect the tessellation
  let pts = douglasPeucker(line, 1e-3 * tol)
  if (closed) pts = pts.slice(0, -1)
  const n = pts.length
  if (n < (closed ? 8 : 5)) return []

  // signed turn where the vertex looks like part of a tessellated curve, else 0
  // (sharp corner, straight, or a chord-length jump such as a tangent line meeting an arc)
  const bend = (i: number) => {
    if (!closed && (i === 0 || i === n - 1)) return 0
    const a = pts[(i - 1 + n) % n]!, b = pts[i]!, c = pts[(i + 1) % n]!
    const t = turn(a, b, c)
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1])
    const curved = Math.abs(t) >= MIN_TURN && Math.abs(t) <= MAX_TURN
    return curved && Math.max(l1, l2) <= 2 * Math.min(l1, l2) ? t : 0
  }
  let bends = pts.map((_, i) => bend(i))

  if (closed) {
    if (bends.every(t => t !== 0 && Math.sign(t) === Math.sign(bends[0]!))) {
      const c = fitCircle(pts)
      return c && c.r < maxR && pts.every(p => fits(c, p)) ? [{ ...c, full: true }] : []
    }
    // reopen the loop at a run break (always exists here)
    const k = bends.findIndex((t, i) => t === 0 || Math.sign(t) !== Math.sign(bends[(i - 1 + n) % n]!))
    pts = [...pts.slice(k), ...pts.slice(0, k), pts[k]!]
    bends = [0, ...bends.slice(k + 1), ...bends.slice(0, k), 0]
  }

  const out: Circle2[] = []
  const tryArc = (i: number, j: number) => {
    // run of curved vertices i..j; its neighbours join if they lie on the fitted circle
    let seq = pts.slice(i, j + 1)
    const c0 = seq.length >= 3 ? fitCircle(seq) : null
    if (c0 && i > 0 && fits(c0, pts[i - 1]!, ARC_TOL)) seq = [pts[i - 1]!, ...seq]
    if (c0 && j < pts.length - 1 && fits(c0, pts[j + 1]!, ARC_TOL)) seq = [...seq, pts[j + 1]!]
    if (seq.length < 5) return
    // true arcs are tessellated with equal chords, projected ellipses are not (end chords may be clipped)
    const chords = seq.slice(2, -1).map((p, k) => Math.hypot(p[0] - seq[k + 1]![0], p[1] - seq[k + 1]![1]))
    if (Math.max(...chords) > 1.05 * Math.min(...chords)) return
    const c = fitCircle(seq)
    if (c && c.r < maxR && seq.every(p => fits(c, p, ARC_TOL)) && sweep(c, seq) >= Math.PI / 6) out.push(c)
  }
  for (let i = 0; i < pts.length; ) {
    if (!bends[i]) { i++; continue }
    let j = i
    while (j + 1 < pts.length && bends[j + 1] && Math.sign(bends[j + 1]!) === Math.sign(bends[i]!)) j++
    tryArc(i, j)
    i = j + 1
  }
  return out
}

function dedupeCircles(circles: Circle2[], tol: number): Circle2[] {
  const out: Circle2[] = []
  for (const c of [...circles].sort((a, b) => Number(b.full) - Number(a.full))) {
    const same = out.some(o => Math.hypot(o.c[0] - c.c[0], o.c[1] - c.c[1]) <= tol && Math.abs(o.r - c.r) <= tol)
    if (!same) out.push(c)
  }
  return out
}

// ---------- main ----------

function boundsOf(lines: Vec2[][]): Bounds2 {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const l of lines) {
    for (const [x, y] of l) {
      b.minX = Math.min(b.minX, x); b.maxX = Math.max(b.maxX, x)
      b.minY = Math.min(b.minY, y); b.maxY = Math.max(b.maxY, y)
    }
  }
  return Number.isFinite(b.minX) ? b : { minX: 0, minY: 0, maxX: 0, maxY: 0 }
}

/** Orthographic projection of a mesh with hidden-line removal. 2D coords are in model units, y up. */
export function projectMesh(
  geometry: BufferGeometry,
  view: ViewSpec,
  opts: { featureAngle?: number } = {},
): Projection {
  const mesh = weld(geometry)
  if (!mesh) return { visible: [], hidden: [], circles: [], bounds: boundsOf([]) }

  const frame = viewFrame(view)
  const edges = drawableEdges(mesh, frame.dir, opts.featureAngle ?? 25)
  const raw = classifyEdges(mesh, edges, frame)
  const clean = cleanup(raw.visible, raw.hidden, mesh.diag)

  const joinTol = 1e-5 * mesh.diag
  const simpTol = 1e-4 * mesh.diag
  const visLines = chain(clean.visible, joinTol)
  const hidLines = chain(clean.hidden, joinTol)
  const circles = dedupeCircles(
    visLines.flatMap(l => circlesOf(l, joinTol, 10 * mesh.diag)),
    1e-3 * mesh.diag,
  )
  const visible = visLines.map(l => simplify(l, simpTol))
  const hidden = hidLines.map(l => simplify(l, simpTol))
  return { visible, hidden, circles, bounds: boundsOf([...visible, ...hidden]) }
}

/** Same projection for the part scaled by k about the origin (projection is linear): used when the file unit changes. */
export function scaleProjection(p: Projection, k: number): Projection {
  const s = (q: Vec2): Vec2 => [q[0] * k, q[1] * k]
  return {
    visible: p.visible.map(l => l.map(s)),
    hidden: p.hidden.map(l => l.map(s)),
    circles: p.circles.map(c => ({ ...c, c: s(c.c), r: c.r * k })),
    bounds: { minX: p.bounds.minX * k, minY: p.bounds.minY * k, maxX: p.bounds.maxX * k, maxY: p.bounds.maxY * k },
  }
}
