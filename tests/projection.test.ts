// SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS
import { describe, expect, it } from 'vitest'
import { BoxGeometry, BufferGeometry, CylinderGeometry, ExtrudeGeometry, Mesh, Path, Shape, SphereGeometry } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { projectMesh, rotateView, scaleProjection, standardViews, viewFromNormal } from '../app/lib/projection'
import { autoDimensions, dimensionValue, formatValue, scaleDimension } from '../app/lib/dimensions'
import { dimText } from '../app/lib/render'
import type { Projection, Vec2 } from '../app/lib/types'

const box = (w: number, d: number, h: number) => new BoxGeometry(w, d, h).toNonIndexed()
/** Cylinder with its axis along Z. */
const cylinder = (r: number, h: number, seg = 64) => new CylinderGeometry(r, r, h, seg).rotateX(Math.PI / 2).toNonIndexed()

/** 40×20×10 plate (z 0..10) with through holes, default one Ø10 at the origin. */
function plateWithHole(holes: [number, number, number][] = [[0, 0, 5]]) {
  const shape = new Shape().moveTo(-20, -10).lineTo(20, -10).lineTo(20, 10).lineTo(-20, 10).lineTo(-20, -10)
  for (const [x, y, r] of holes) shape.holes.push(new Path().absarc(x, y, r, 0, Math.PI * 2, false))
  return new ExtrudeGeometry(shape, { depth: 10, bevelEnabled: false, curveSegments: 32 })
}

function stlRoundTrip(g: BufferGeometry) {
  const data = new STLExporter().parse(new Mesh(g), { binary: true }) as DataView
  return new STLLoader().parse(data.buffer as ArrayBuffer)
}

const size = (p: Projection) => [p.bounds.maxX - p.bounds.minX, p.bounds.maxY - p.bounds.minY]
const closed = (l: Vec2[]) => l.length > 3 && Math.hypot(l[0]![0] - l.at(-1)![0], l[0]![1] - l.at(-1)![1]) < 1e-6
const sortedCorners = (l: Vec2[]) => l.slice(0, -1).map(([x, y]) => [Math.round(x * 1e3) / 1e3, Math.round(y * 1e3) / 1e3]).sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!)

describe('views', () => {
  it('front view maps +X to screen right and +Z to screen up', () => {
    const p = projectMesh(new BoxGeometry(1, 1, 1).translate(10, 0, 3).toNonIndexed(), standardViews.front)
    expect(p.bounds.minX).toBeCloseTo(9.5)
    expect(p.bounds.minY).toBeCloseTo(2.5)
  })

  it('right view puts the part front (-Y) on the left', () => {
    const p = projectMesh(new BoxGeometry(1, 1, 1).translate(0, -10, 0).toNonIndexed(), standardViews.right)
    expect(p.bounds.maxX).toBeCloseTo(-9.5)
  })

  it('viewFromNormal and rotateView produce orthonormal frames', () => {
    const v = viewFromNormal([0, -2, 0])
    expect(v.dir).toEqual([0, 1, 0])
    expect(v.up).toEqual([0, 0, 1])
    const top = viewFromNormal([0, 0, 1])
    expect(top.up).toEqual([0, 1, 0])
    const r = rotateView(standardViews.front, 1)
    expect(r.up[0]).toBeCloseTo(1)
    const back = rotateView(standardViews.front, 4)
    expect(back.up[2]).toBeCloseTo(1)
  })
})

describe('projectMesh', () => {
  it('box 40×20×10 front view: 40×10 rectangle, no hidden lines', () => {
    const p = projectMesh(box(40, 20, 10), standardViews.front)
    expect(size(p)[0]).toBeCloseTo(40)
    expect(size(p)[1]).toBeCloseTo(10)
    expect(p.hidden).toHaveLength(0)
    expect(p.visible).toHaveLength(1)
    expect(p.visible[0]).toHaveLength(5)
    expect(closed(p.visible[0]!)).toBe(true)
    expect(sortedCorners(p.visible[0]!)).toEqual([[-20, -5], [-20, 5], [20, -5], [20, 5]])
    expect(p.circles).toHaveLength(0)
  })

  it('cylinder: top view is one Ø20 circle, side view a 20-wide rectangle', () => {
    const g = cylinder(10, 30)
    const top = projectMesh(g, standardViews.top)
    expect(top.circles).toHaveLength(1)
    expect(top.circles[0]!.full).toBe(true)
    expect(top.circles[0]!.r).toBeCloseTo(10, 2)
    expect(top.hidden).toHaveLength(0)
    expect(top.visible[0]!.length).toBeGreaterThan(32) // still round

    const side = projectMesh(g, standardViews.front)
    expect(size(side)[0]).toBeCloseTo(20)
    expect(size(side)[1]).toBeCloseTo(30)
    expect(side.circles).toHaveLength(0)
    expect(side.hidden).toHaveLength(0)
    expect(side.visible).toHaveLength(1)
    expect(sortedCorners(side.visible[0]!)).toEqual([[-10, -15], [-10, 15], [10, -15], [10, 15]])
  })

  it('a box behind a bigger one is hidden from the front, visible from the back', () => {
    const g = mergeGeometries([box(40, 20, 10), new BoxGeometry(10, 4, 4).translate(0, 15, 0).toNonIndexed()])
    const front = projectMesh(g, standardViews.front)
    expect(front.hidden.length).toBeGreaterThan(0)
    const hidPts = front.hidden.flat()
    expect(Math.max(...hidPts.map(p => Math.abs(p[0])))).toBeCloseTo(5)
    expect(Math.max(...hidPts.map(p => Math.abs(p[1])))).toBeCloseTo(2)

    const back = projectMesh(g, standardViews.back)
    expect(back.hidden).toHaveLength(0)
    expect(back.visible.length).toBe(2)
  })

  it('plate with a through hole: circle from the top, two hidden lines from the front', () => {
    const g = plateWithHole()
    const top = projectMesh(g, standardViews.top)
    expect(top.circles).toHaveLength(1)
    expect(top.circles[0]!.r).toBeCloseTo(5, 2)
    expect(top.circles[0]!.c[0]).toBeCloseTo(0, 3)
    expect(top.hidden).toHaveLength(0)

    const front = projectMesh(g, standardViews.front)
    expect(front.hidden).toHaveLength(2)
    for (const l of front.hidden) {
      expect(Math.abs(l[0]![0])).toBeCloseTo(5)
      expect(Math.abs(l.at(-1)![0])).toBeCloseTo(5)
      expect(Math.abs(l[0]![1] - l.at(-1)![1])).toBeCloseTo(10)
    }
    expect(front.circles).toHaveLength(0)
  })

  it('binary STL round trip: box with a cylinder on top', () => {
    const g = mergeGeometries([box(40, 20, 10), cylinder(6, 8).translate(0, 0, 9)])
    const parsed = stlRoundTrip(g)
    expect(parsed.getAttribute('position').count).toBe(g.getAttribute('position').count)

    const front = projectMesh(parsed, standardViews.front)
    expect(size(front)[0]).toBeCloseTo(40, 3)
    expect(size(front)[1]).toBeCloseTo(18, 3)

    const top = projectMesh(parsed, standardViews.top)
    expect(top.circles.filter(c => c.full)).toHaveLength(1)
    expect(top.circles[0]!.r).toBeCloseTo(6, 2)
  })

  it('projects a ~50k-triangle mesh quickly', () => {
    const g = mergeGeometries([
      new SphereGeometry(10, 180, 140).toNonIndexed(),
      cylinder(4, 30, 128).translate(15, 0, 0),
    ])
    const tris = g.getAttribute('position').count / 3
    expect(tris).toBeGreaterThan(50_000)
    const t0 = performance.now()
    const p = projectMesh(g, standardViews.front)
    const ms = performance.now() - t0
    console.log(`projectMesh: ${tris} triangles in ${ms.toFixed(0)} ms`)
    expect(p.visible.length).toBeGreaterThan(0)
    expect(ms).toBeLessThan(3000)
  })
})

describe('dimensions', () => {
  it('auto-dimensions the box front view with 40 and 10', () => {
    const p = projectMesh(box(40, 20, 10), standardViews.front)
    const dims = autoDimensions(p)
    expect(dims.map(dimensionValue).sort((a, b) => a - b)).toEqual([10, 40])
    const w = dims.find(d => d.kind === 'linear' && d.axis === 'x')!
    expect(w.kind === 'linear' && w.offset).toBeLessThan(p.bounds.minY)
  })

  it('adds a diameter for a full circle', () => {
    const dims = autoDimensions(projectMesh(plateWithHole(), standardViews.top))
    const dia = dims.filter(d => d.kind === 'diameter')
    expect(dia).toHaveLength(1)
    expect(dimensionValue(dia[0]!)).toBeCloseTo(10, 2)
    expect(dia[0]!.label).toBeUndefined()
  })

  it('groups equal diameters into one labelled dimension', () => {
    const dims = autoDimensions(projectMesh(plateWithHole([[-10, 0, 4], [10, 0, 4], [0, 0, 2]]), standardViews.top))
    const dia = dims.filter(d => d.kind === 'diameter')
    expect(dia).toHaveLength(2)
    expect(dia.map(d => dimText(d)).sort()).toEqual(['2× Ø8', 'Ø4'])
    expect(dimText(dia.find(d => d.kind === 'diameter' && d.count === 2)!, { sep: '.', unit: 'in' })).toBe('2× Ø0.315')
  })

  it('formats values French style', () => {
    expect(formatValue(6.35)).toBe('6,35')
    expect(formatValue(40)).toBe('40')
    expect(formatValue(12.5)).toBe('12,5')
    expect(formatValue(12.499)).toBe('12,5')
    expect(formatValue(-0.001)).toBe('0')
    // tessellation noise snaps, real 2-decimal values stay
    expect(formatValue(39.99)).toBe('40')
    expect(formatValue(34.987)).toBe('35')
    expect(formatValue(12.47)).toBe('12,47')
    expect(formatValue(6.35, '.')).toBe('6.35')
    // inches: 3 decimals, tessellation snap applied in mm first (39,99 mm → 40 mm → 1.575 in)
    expect(formatValue(25.4, '.', 'in')).toBe('1')
    expect(formatValue(39.99, '.', 'in')).toBe('1.575')
    // inch file (fileK 25.4): 79.997 in of facets → 80 in = 2032 mm
    expect(formatValue(79.997 * 25.4, ',', 'mm', 25.4)).toBe('2032')
    expect(formatValue(79.997 * 25.4, '.', 'in', 25.4)).toBe('80')
  })

  it('fans out leaders of concentric circles', () => {
    const p = {
      visible: [[[-10, -10], [10, 10]]] as [number, number][][],
      hidden: [],
      circles: [{ c: [0, 0] as [number, number], r: 10, full: true }, { c: [0, 0] as [number, number], r: 9.5, full: true }],
      bounds: { minX: -10, minY: -10, maxX: 10, maxY: 10 },
    }
    const angles = autoDimensions(p).filter(d => d.kind === 'diameter').map(d => (d.kind === 'diameter' ? d.angle : 0))
    expect(angles).toHaveLength(2)
    expect(angles[0]).not.toBeCloseTo(angles[1]!, 3)
  })
})

describe('file unit change', () => {
  it('scales a projection and its dimensions like re-projecting the scaled part', () => {
    const k = 25.4 // mm → inch file unit
    const p = projectMesh(plateWithHole([[-10, 0, 4]]), standardViews.top)
    const ref = projectMesh(plateWithHole([[-10, 0, 4]]).scale(k, k, k), standardViews.top)
    const sp = scaleProjection(p, k)
    expect(size(sp)[0]).toBeCloseTo(size(ref)[0]!, 3)
    expect(sp.circles[0]!.r).toBeCloseTo(ref.circles[0]!.r, 3)
    for (const d of autoDimensions(p)) expect(dimensionValue(scaleDimension(d, k))).toBeCloseTo(dimensionValue(d) * k, 6)
  })
})
