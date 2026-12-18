// SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS
// Generates public/exemple.stl: a drilled plate with a domed bushing (demo + manual tests).
// Usage: node scripts/make-example.mjs
import { writeFileSync } from 'node:fs'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// Plate 80 x 50 x 10 with rounded corners (R6) and two Ø8 through holes.
const plate = new THREE.Shape()
const W = 80, H = 50, R = 6
plate.moveTo(-W / 2 + R, -H / 2)
plate.lineTo(W / 2 - R, -H / 2)
plate.absarc(W / 2 - R, -H / 2 + R, R, -Math.PI / 2, 0)
plate.lineTo(W / 2, H / 2 - R)
plate.absarc(W / 2 - R, H / 2 - R, R, 0, Math.PI / 2)
plate.lineTo(-W / 2 + R, H / 2)
plate.absarc(-W / 2 + R, H / 2 - R, R, Math.PI / 2, Math.PI)
plate.lineTo(-W / 2, -H / 2 + R)
plate.absarc(-W / 2 + R, -H / 2 + R, R, Math.PI, Math.PI * 1.5)
for (const x of [-28, 28]) {
  const hole = new THREE.Path()
  hole.absarc(x, 0, 4, 0, Math.PI * 2, true)
  plate.holes.push(hole)
}
const base = new THREE.ExtrudeGeometry(plate, { depth: 10, bevelEnabled: false, curveSegments: 24 })

// Bushing Ø30 x 25 standing on the plate, with a hemispherical dome R15 on top.
const body = new THREE.CylinderGeometry(15, 15, 25, 64, 1, true).rotateX(Math.PI / 2).translate(0, 0, 10 + 12.5)
const dome = new THREE.SphereGeometry(15, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).translate(0, 0, 35)

const parts = [base, body, dome].map(g => {
  g.deleteAttribute('uv')
  g.deleteAttribute('normal')
  return g.index ? g.toNonIndexed() : g
})
const g = mergeGeometries(parts)
const pos = g.getAttribute('position')
const tris = pos.count / 3
const buf = Buffer.alloc(84 + tris * 50)
buf.write('Plancote example', 0)
buf.writeUInt32LE(tris, 80)
const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3()
for (let i = 0; i < tris; i++) {
  a.fromBufferAttribute(pos, i * 3); b.fromBufferAttribute(pos, i * 3 + 1); c.fromBufferAttribute(pos, i * 3 + 2)
  n.subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b)).normalize()
  const o = 84 + i * 50
  ;[n, a, b, c].forEach((v, k) => { buf.writeFloatLE(v.x, o + k * 12); buf.writeFloatLE(v.y, o + k * 12 + 4); buf.writeFloatLE(v.z, o + k * 12 + 8) })
}
writeFileSync(new URL('../public/exemple.stl', import.meta.url), buf)
console.log(`public/exemple.stl: ${tris} triangles`)
