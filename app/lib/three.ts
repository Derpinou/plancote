// SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS
// Browser-side three.js helpers: STL parsing, scene setup, face highlight, shaded snapshot.
import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import type { ViewSpec } from './types'

export function parseStl(buf: ArrayBuffer): THREE.BufferGeometry {
  const g = new STLLoader().parse(buf)
  if (!g.getAttribute('position')?.count) throw new Error('Fichier STL vide ou illisible.')
  g.deleteAttribute('normal') // some exporters write zero normals
  g.center()
  g.computeVertexNormals()
  g.computeBoundingBox()
  g.computeBoundingSphere()
  return g
}

export function partMaterial() {
  return new THREE.MeshStandardMaterial({ color: 0xc9d1db, metalness: 0.15, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
}

export function partEdges(g: THREE.BufferGeometry) {
  return new THREE.LineSegments(new THREE.EdgesGeometry(g, 25), new THREE.LineBasicMaterial({ color: 0x1f2937 }))
}

export function addLights(scene: THREE.Scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a94a3, 1.6))
  const key = new THREE.DirectionalLight(0xffffff, 1.6)
  scene.add(key, key.target)
  return key
}

/** Triangles of `g` lying in the same plane as triangle `face` (visual feedback of a picked face). */
export function coplanarFaces(g: THREE.BufferGeometry, face: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position') as THREE.BufferAttribute
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  const tri = new THREE.Triangle()
  const n = new THREE.Vector3(), m = new THREE.Vector3()
  const get = (i: number) => {
    a.fromBufferAttribute(pos, i * 3)
    b.fromBufferAttribute(pos, i * 3 + 1)
    c.fromBufferAttribute(pos, i * 3 + 2)
    tri.set(a, b, c)
  }
  get(face)
  tri.getNormal(n)
  const d = n.dot(a)
  const eps = (g.boundingSphere?.radius ?? 1) * 1e-4
  const out: number[] = []
  for (let i = 0; i < pos.count / 3; i++) {
    get(i)
    tri.getNormal(m)
    if (m.dot(n) > 0.9995 && Math.abs(n.dot(a) - d) < eps && Math.abs(n.dot(b) - d) < eps) out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
  }
  const h = new THREE.BufferGeometry()
  h.setAttribute('position', new THREE.Float32BufferAttribute(out, 3))
  return h
}

/** Camera basis for a view: screen right and screen up in world space. */
export function viewBasis(v: ViewSpec) {
  const dir = new THREE.Vector3(...v.dir).normalize()
  const right = dir.clone().cross(new THREE.Vector3(...v.up)).normalize()
  const up = right.clone().cross(dir).normalize()
  return { dir, right, up }
}

/** Orthographic shaded render of the part, cropped to its outline, transparent background. */
export function snapshot(g: THREE.BufferGeometry, v: ViewSpec, px = 1400): { src: string; aspect: number } {
  const { dir, right, up } = viewBasis(v)
  const pos = g.getAttribute('position') as THREE.BufferAttribute
  const p = new THREE.Vector3()
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i)
    const x = p.dot(right), y = p.dot(up)
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const pad = Math.max(maxX - minX, maxY - minY) * 0.03
  const w = maxX - minX + 2 * pad, h = maxY - minY + 2 * pad
  const r = g.boundingSphere!.radius
  const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0.01, r * 10)
  const target = right.clone().multiplyScalar((minX + maxX) / 2).add(up.clone().multiplyScalar((minY + maxY) / 2))
  cam.up.copy(up)
  cam.position.copy(target).addScaledVector(dir, -r * 4)
  cam.lookAt(target)

  const scene = new THREE.Scene()
  const key = addLights(scene)
  key.position.copy(cam.position).addScaledVector(up, r * 2).addScaledVector(right, -r * 2)
  const mat = partMaterial()
  const edges = partEdges(g)
  scene.add(new THREE.Mesh(g, mat), edges)

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  const [pw, ph] = w >= h ? [px, Math.round((px * h) / w)] : [Math.round((px * w) / h), px]
  renderer.setPixelRatio(1)
  renderer.setSize(pw, ph, false)
  renderer.setClearColor(0xffffff, 0)
  renderer.render(scene, cam)
  const src = renderer.domElement.toDataURL('image/png')
  renderer.dispose()
  renderer.forceContextLoss()
  mat.dispose()
  edges.geometry.dispose()
  return { src, aspect: w / h }
}
