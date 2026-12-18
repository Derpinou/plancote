<!-- SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS -->
<script setup lang="ts">
import * as THREE from 'three'
import { TrackballControls } from 'three/examples/jsm/controls/TrackballControls.js'
import type { Vec3, ViewSpec } from '~/lib/types'
import { addLights, coplanarFaces, partEdges, partMaterial, viewBasis } from '~/lib/three'

const props = defineProps<{ geometry: THREE.BufferGeometry; pickMode: boolean }>()
const emit = defineEmits<{ pick: [normal: Vec3] }>()

const el = ref<HTMLDivElement>()
let renderer: THREE.WebGLRenderer
let camera: THREE.OrthographicCamera
let controls: TrackballControls
let key: THREE.DirectionalLight
let frame = 0
let tween: ((t: number) => boolean) | null = null
const scene = new THREE.Scene()
const part = new THREE.Group()
const material = partMaterial()
const highlight = new THREE.Mesh(
  new THREE.BufferGeometry(),
  new THREE.MeshBasicMaterial({ color: 0x6366f1, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthTest: true }),
)
scene.add(part, highlight)

function radius() {
  return props.geometry.boundingSphere?.radius ?? 1
}

function resize() {
  const { clientWidth: w, clientHeight: h } = el.value!
  if (!w || !h) return
  renderer.setSize(w, h)
  const half = radius() * 1.15
  const aspect = w / h
  camera.left = -half * aspect
  camera.right = half * aspect
  camera.top = half
  camera.bottom = -half
  camera.updateProjectionMatrix()
  controls.handleResize()
}

function loadPart() {
  part.clear()
  part.add(new THREE.Mesh(props.geometry, material), partEdges(props.geometry))
  highlight.geometry = new THREE.BufferGeometry()
  camera.near = 0.01
  camera.far = radius() * 20
  camera.zoom = 1
  resize()
  setView({ dir: [-1, 1, -1], up: [0, 0, 1] }, false)
}

/** Point the camera along a view; animated unless `animate` is false. */
function setView(v: ViewSpec, animate = true) {
  const { dir, up } = viewBasis(v)
  const dist = radius() * 5
  const fromDir = camera.getWorldDirection(new THREE.Vector3())
  const fromUp = camera.up.clone()
  const apply = (d: THREE.Vector3, u: THREE.Vector3) => {
    controls.target.set(0, 0, 0)
    camera.position.copy(d).multiplyScalar(-dist)
    camera.up.copy(u)
    camera.lookAt(0, 0, 0)
  }
  if (!animate) return apply(dir, up)
  const start = performance.now()
  tween = (now) => {
    const t = Math.min(1, (now - start) / 350)
    const e = t * (2 - t)
    apply(fromDir.clone().lerp(dir, e).normalize(), fromUp.clone().lerp(up, e).normalize())
    return t < 1
  }
}

function currentView(): ViewSpec {
  const d = camera.getWorldDirection(new THREE.Vector3())
  return { dir: [d.x, d.y, d.z], up: [camera.up.x, camera.up.y, camera.up.z] }
}

function clearHighlight() {
  highlight.geometry = new THREE.BufferGeometry()
}

let down: [number, number] | null = null
function onPointerDown(e: PointerEvent) {
  down = [e.clientX, e.clientY]
}
function onPointerUp(e: PointerEvent) {
  if (!props.pickMode || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return
  const rect = renderer.domElement.getBoundingClientRect()
  const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
  const ray = new THREE.Raycaster()
  ray.setFromCamera(ndc, camera)
  const hit = ray.intersectObject(part.children[0]!, false)[0]
  if (!hit?.face || hit.faceIndex == null) return
  highlight.geometry = coplanarFaces(props.geometry, hit.faceIndex)
  const n = hit.face.normal
  emit('pick', [n.x, n.y, n.z])
}

function loop(now: number) {
  frame = requestAnimationFrame(loop)
  if (tween && !tween(now)) tween = null
  if (!tween) controls.update()
  key.position.copy(camera.position).add(camera.up.clone().multiplyScalar(radius() * 2))
  renderer.render(scene, camera)
}

let observer: ResizeObserver
onMounted(() => {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(window.devicePixelRatio)
  el.value!.appendChild(renderer.domElement)
  camera = new THREE.OrthographicCamera()
  controls = new TrackballControls(camera, renderer.domElement)
  controls.rotateSpeed = 4
  controls.zoomSpeed = 1.2
  controls.staticMoving = true
  key = addLights(scene)
  renderer.domElement.addEventListener('pointerdown', onPointerDown)
  renderer.domElement.addEventListener('pointerup', onPointerUp)
  observer = new ResizeObserver(resize)
  observer.observe(el.value!)
  loadPart()
  frame = requestAnimationFrame(loop)
})

watch(() => props.geometry, loadPart)

onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  observer.disconnect()
  controls.dispose()
  renderer.dispose()
})

defineExpose({ setView, currentView, clearHighlight })
</script>

<template>
  <div ref="el" class="h-full w-full touch-none" :class="pickMode ? 'cursor-crosshair' : 'cursor-grab'" />
</template>
