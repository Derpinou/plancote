<script setup lang="ts">
import { Dialog, DialogPanel, DialogTitle, TransitionChild, TransitionRoot } from '@headlessui/vue'
import { ArrowPathIcon, ArrowsRightLeftIcon, ArrowsUpDownIcon, CursorArrowRaysIcon, SparklesIcon, TrashIcon, XMarkIcon } from '@heroicons/vue/20/solid'
import type { Component } from 'vue'
import type { Dimension, Projection, Vec2, ViewSpec } from '~/lib/types'
import { projectMesh, rotateView } from '~/lib/projection'
import { autoDimensions, newId } from '~/lib/dimensions'
import { dimText, drawingBox, makeMapper, snapPoints, unmap } from '~/lib/render'
import { btnIcon, btnPrimary, btnSecondary, input, label } from '~/lib/ui'
import { SCALES, scaleLabel, type EditorRequest, type ViewItem } from '~/composables/useProject'

const props = defineProps<{ request: EditorRequest | null }>()
const emit = defineEmits<{ close: [] }>()
const { state, geometry, sheetSize, addItem } = useProject()

type Tool = 'select' | 'x' | 'y' | 'aligned' | 'circle'
const TOOLS: { id: Tool; label: string; icon?: Component; text?: string; hint: string }[] = [
  { id: 'select', label: 'Sélection', icon: CursorArrowRaysIcon, hint: 'Cliquez une cote pour la sélectionner, glissez-la pour la déplacer. Suppr pour l’effacer.' },
  { id: 'x', label: 'Horizontale', icon: ArrowsRightLeftIcon, hint: 'Cliquez deux points (aimantés), puis placez la cote.' },
  { id: 'y', label: 'Verticale', icon: ArrowsUpDownIcon, hint: 'Cliquez deux points (aimantés), puis placez la cote.' },
  { id: 'aligned', label: 'Alignée', text: '⟋', hint: 'Cliquez deux points : la cote mesure la distance réelle entre eux.' },
  { id: 'circle', label: 'Ø / R', text: 'Ø', hint: 'Cliquez un cercle (diamètre) ou un arc (rayon). La position du clic oriente la cote.' },
]

const busy = ref(false)
const error = ref('')
const mode = ref<'create' | 'edit'>('create')
const view = ref<ViewSpec | null>(null)
const projection = shallowRef<Projection | null>(null)
const dims = ref<Dimension[]>([])
const scale = ref(1)
const name = ref('')
const showHidden = ref(true)
const tool = ref<Tool>('select')
const selectedDim = ref<string | null>(null)

const open = computed(() => !!props.request)

watch(
  () => props.request,
  async (r) => {
    if (!r) return
    resetTool()
    selectedDim.value = null
    error.value = ''
    mode.value = r.mode
    if (r.mode === 'edit') {
      const it = state.items.find(i => i.id === r.id) as ViewItem
      view.value = it.view
      projection.value = it.projection
      dims.value = structuredClone(toRaw(it.dims))
      scale.value = it.scale
      name.value = it.name
      showHidden.value = it.showHidden
    } else {
      view.value = r.view
      name.value = r.name
      showHidden.value = true
      await compute()
    }
  },
  { immediate: true },
)

function suggestScale(p: Projection) {
  const w = p.bounds.maxX - p.bounds.minX
  const h = p.bounds.maxY - p.bounds.minY
  const tw = (sheetSize.value.w - 20) * 0.4
  const th = (sheetSize.value.h - 50) * 0.55
  return SCALES.find(s => w * s <= tw && h * s <= th) ?? SCALES.at(-1)!
}

async function compute() {
  if (!geometry.value || !view.value) return
  busy.value = true
  projection.value = null
  await new Promise(r => setTimeout(r, 30)) // let the spinner paint before the heavy sync work
  try {
    const p = markRaw(projectMesh(geometry.value, view.value))
    if (!p.visible.length) throw new Error('Aucune arête visible pour cette vue.')
    projection.value = p
    dims.value = autoDimensions(p)
    // same scale as the views already on the sheet keeps the drawing consistent
    scale.value = (state.items.find(i => i.type === 'view') as ViewItem | undefined)?.scale ?? suggestScale(p)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}

async function rotate() {
  view.value = rotateView(view.value!, 1)
  await compute()
}

// ---- preview geometry -------------------------------------------------------
const map = computed(() => projection.value && makeMapper(projection.value, scale.value))
// Frozen per projection/scale so the preview does not jump while dimensions move.
const viewBox = computed(() => {
  const p = projection.value
  if (!p) return '0 0 100 100'
  const b = drawingBox(p, autoDimensions(p), scale.value)
  const m = Math.max(15, Math.max(b.w, b.h) * 0.25)
  return `${b.x - m} ${b.y - m} ${b.w + 2 * m} ${b.h + 2 * m}`
})
const guideEnds = computed(() => {
  if (!guide.value || !map.value) return {}
  const { p, u } = guide.value
  const L = 1e4 / scale.value // far past the viewBox; the svg clips it
  const [x1, y1] = map.value([p[0] - u[0] * L, p[1] - u[1] * L])
  const [x2, y2] = map.value([p[0] + u[0] * L, p[1] + u[1] * L])
  return { x1, y1, x2, y2 }
})
const snaps = computed(() => (projection.value ? snapPoints(projection.value, showHidden.value) : []))

// ---- interaction ------------------------------------------------------------
const svg = ref<SVGSVGElement>()
const mouse = ref<Vec2>([0, 0])
const hover = ref<Vec2 | null>(null)
const hoverCircle = ref<{ c: Vec2; r: number; full: boolean } | null>(null)
const pickA = ref<Vec2 | null>(null)
const pickB = ref<Vec2 | null>(null)
const draftOffset = ref(0)
/** Dimension line another dimension is snapped onto (shown as a dashed guide). */
const guide = ref<{ p: Vec2; u: Vec2 } | null>(null)
let dragging: string | null = null

function resetTool() {
  pickA.value = pickB.value = null
  hover.value = null
  hoverCircle.value = null
  guide.value = null
}
watch(tool, resetTool)

function toModel(e: PointerEvent): { m: Vec2; tol: number } {
  const ctm = svg.value!.getScreenCTM()!
  const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse())
  // 10 screen px expressed in model mm
  return { m: unmap(projection.value!, scale.value, [pt.x, pt.y]), tol: 10 / ctm.a / scale.value }
}

function offsetFor(axis: 'x' | 'y' | 'aligned', a: Vec2, b: Vec2, m: Vec2) {
  if (axis === 'x') return m[1]
  if (axis === 'y') return m[0]
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  return ((m[0] - a[0]) * -(b[1] - a[1]) + (m[1] - a[1]) * (b[0] - a[0])) / l
}

type Linear = Extract<Dimension, { kind: 'linear' }>

/** Dimension line of a linear dimension: a point on it and its unit direction (model coords). */
function lineOf(d: Pick<Linear, 'axis' | 'a' | 'b' | 'offset'>): { p: Vec2; u: Vec2 } {
  if (d.axis === 'x') return { p: [0, d.offset], u: [1, 0] }
  if (d.axis === 'y') return { p: [d.offset, 0], u: [0, 1] }
  const l = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) || 1
  const u: Vec2 = [(d.b[0] - d.a[0]) / l, (d.b[1] - d.a[1]) / l]
  return { p: [d.a[0] - u[1] * d.offset, d.a[1] + u[0] * d.offset], u }
}

/** Snap a dimension line onto the line of a parallel dimension within `tol` (chained dimensions). */
function snapOffset(d: Pick<Linear, 'axis' | 'a' | 'b' | 'offset'>, tol: number, skip?: string) {
  const { u } = lineOf(d)
  let best = { offset: d.offset, guide: null as { p: Vec2; u: Vec2 } | null }
  let bd = tol
  for (const o of dims.value) {
    if (o.kind !== 'linear' || o.id === skip) continue
    const L = lineOf(o)
    if (Math.abs(u[0] * L.u[1] - u[1] * L.u[0]) > 1e-3) continue // not parallel
    const off = offsetFor(d.axis, d.a, d.b, L.p)
    if (Math.abs(off - d.offset) < bd) [best, bd] = [{ offset: off, guide: L }, Math.abs(off - d.offset)]
  }
  return best
}

const draft = computed<Dimension | null>(() => {
  const t = tool.value
  if ((t === 'x' || t === 'y' || t === 'aligned') && pickA.value && pickB.value) {
    return { id: 'draft', kind: 'linear', a: pickA.value, b: pickB.value, axis: t, offset: draftOffset.value }
  }
  if (t === 'circle' && hoverCircle.value) {
    const { c, r, full } = hoverCircle.value
    return { id: 'draft', kind: full ? 'diameter' : 'radius', c, r, angle: Math.atan2(mouse.value[1] - c[1], mouse.value[0] - c[0]) }
  }
  return null
})

function onMove(e: PointerEvent) {
  if (!projection.value) return
  const { m, tol } = toModel(e)
  mouse.value = m
  guide.value = null
  if (dragging) {
    const d = dims.value.find(x => x.id === dragging)!
    if (d.kind === 'linear') {
      const s = snapOffset({ ...d, offset: offsetFor(d.axis, d.a, d.b, m) }, tol, d.id)
      d.offset = s.offset
      guide.value = s.guide
    } else d.angle = Math.atan2(m[1] - d.c[1], m[0] - d.c[0])
    return
  }
  const t = tool.value
  if ((t === 'x' || t === 'y' || t === 'aligned') && pickA.value && pickB.value) {
    const s = snapOffset({ axis: t, a: pickA.value, b: pickB.value, offset: offsetFor(t, pickA.value, pickB.value, m) }, tol)
    draftOffset.value = s.offset
    guide.value = s.guide
  }
  if (t === 'x' || t === 'y' || t === 'aligned') {
    let best: Vec2 | null = null
    let bd = tol
    for (const c of projection.value.circles) {
      const dd = Math.hypot(c.c[0] - m[0], c.c[1] - m[1])
      if (dd < Math.min(c.r * 0.6, tol * 2) && dd < bd * 2) [best, bd] = [c.c, dd / 2]
    }
    for (const q of snaps.value) {
      const dd = Math.hypot(q[0] - m[0], q[1] - m[1])
      if (dd < bd) [best, bd] = [q, dd]
    }
    hover.value = best
  } else if (tool.value === 'circle') {
    let best = null
    let bd = tol
    for (const c of projection.value.circles) {
      const dd = Math.abs(Math.hypot(c.c[0] - m[0], c.c[1] - m[1]) - c.r)
      if (dd < bd || (c.r < tol * 2 && Math.hypot(c.c[0] - m[0], c.c[1] - m[1]) < c.r + tol)) [best, bd] = [c, dd]
    }
    hoverCircle.value = best
  }
}

function onDown(e: PointerEvent) {
  if (!projection.value || e.button !== 0) return
  const t = tool.value
  if (t === 'select') {
    selectedDim.value = null
    return
  }
  if (t === 'circle') {
    if (draft.value) commit(draft.value)
    return
  }
  if (!pickA.value) pickA.value = hover.value
  else if (!pickB.value) {
    if (hover.value && hover.value !== pickA.value) {
      pickB.value = hover.value
      draftOffset.value = offsetFor(t, pickA.value, hover.value, mouse.value)
    }
  } else if (draft.value) {
    commit(draft.value)
    resetTool()
  }
}

function commit(d: Dimension) {
  const nd = { ...d, id: newId() } as Dimension
  dims.value.push(nd)
  selectedDim.value = nd.id
}

function startDrag(id: string, e: PointerEvent) {
  if (tool.value !== 'select') return
  e.stopPropagation()
  selectedDim.value = id
  dragging = id
  svg.value!.setPointerCapture(e.pointerId)
}
function onUp() {
  dragging = null
  guide.value = null
}

function removeDim(id: string) {
  dims.value = dims.value.filter(d => d.id !== id)
  if (selectedDim.value === id) selectedDim.value = null
}

function toggleRadial(d: Dimension) {
  if (d.kind !== 'linear') d.kind = d.kind === 'diameter' ? 'radius' : 'diameter'
}

function onKey(e: KeyboardEvent) {
  if (!open.value || (e.target as HTMLElement).closest('input, textarea, select')) return
  if ((e.key === 'Delete' || e.key === 'Backspace') && selectedDim.value) removeDim(selectedDim.value)
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

// Escape / outside click: cancel the current tool instead of throwing away the work.
function onDialogClose() {
  if (pickA.value || tool.value !== 'select') {
    tool.value = 'select'
    resetTool()
  }
}

function save() {
  const p = projection.value!
  if (mode.value === 'edit' && props.request?.mode === 'edit') {
    const it = state.items.find(i => i.id === (props.request as { id: string }).id) as ViewItem
    Object.assign(it, { dims: dims.value, scale: scale.value, name: name.value, showHidden: showHidden.value })
  } else {
    const n = state.items.length
    addItem({
      id: newId(),
      type: 'view',
      name: name.value,
      x: sheetSize.value.w * 0.3 + (n % 4) * 12,
      y: sheetSize.value.h * 0.4 + (n % 4) * 12,
      scale: scale.value,
      view: view.value!,
      projection: p,
      dims: dims.value,
      showHidden: showHidden.value,
      showLabel: true,
    })
  }
  emit('close')
}

const scaleOptions = SCALES.map(s => ({ value: s, label: scaleLabel(s) }))
const hint = computed(() => TOOLS.find(t => t.id === tool.value)!.hint)
</script>

<template>
  <TransitionRoot as="template" :show="open">
    <Dialog class="relative z-20" @close="onDialogClose">
      <TransitionChild as="template" enter="ease-out duration-200" enter-from="opacity-0" enter-to="opacity-100" leave="ease-in duration-150" leave-from="opacity-100" leave-to="opacity-0">
        <div class="fixed inset-0 bg-gray-500/75 transition-opacity" />
      </TransitionChild>

      <div class="fixed inset-0 z-20 w-screen overflow-y-auto">
        <div class="flex min-h-full items-center justify-center p-4">
          <TransitionChild as="template" enter="ease-out duration-200" enter-from="opacity-0 scale-95" enter-to="opacity-100 scale-100" leave="ease-in duration-150" leave-from="opacity-100 scale-100" leave-to="opacity-0 scale-95">
            <DialogPanel class="relative flex h-[90vh] w-full max-w-7xl flex-col overflow-hidden rounded-lg bg-white shadow-xl">
              <div class="flex items-center justify-between border-b border-gray-200 px-6 py-4">
                <DialogTitle class="text-base font-semibold text-gray-900">
                  {{ mode === 'create' ? 'Nouvelle vue cotée' : 'Modifier la vue' }}
                </DialogTitle>
                <button type="button" :class="btnIcon" @click="emit('close')">
                  <span class="sr-only">Fermer</span>
                  <XMarkIcon class="size-5" />
                </button>
              </div>

              <div class="flex min-h-0 flex-1">
                <!-- Preview + tools -->
                <div class="flex min-w-0 flex-1 flex-col bg-gray-50">
                  <div class="space-y-1.5 border-b border-gray-200 bg-white px-4 py-2">
                    <span class="isolate inline-flex rounded-md shadow-xs">
                      <button
                        v-for="(t, i) in TOOLS"
                        :key="t.id"
                        type="button"
                        :title="t.hint"
                        :class="[
                          i === 0 ? 'rounded-l-md' : '-ml-px',
                          i === TOOLS.length - 1 ? 'rounded-r-md' : '',
                          tool === t.id ? 'z-10 bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-gray-900 ring-gray-300 hover:bg-gray-50',
                          'relative inline-flex items-center gap-x-1.5 px-3 py-2 text-sm font-semibold ring-1 ring-inset focus:z-10',
                        ]"
                        @click="tool = t.id"
                      >
                        <component :is="t.icon" v-if="t.icon" class="size-4" />
                        <span v-else class="w-4 text-center font-bold">{{ t.text }}</span>
                        {{ t.label }}
                      </button>
                    </span>
                    <p class="truncate text-sm text-gray-500">{{ hint }}</p>
                  </div>

                  <div class="relative min-h-0 flex-1 p-4">
                    <div v-if="busy" class="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-gray-500">
                      <ArrowPathIcon class="size-8 animate-spin text-indigo-600" />
                      Calcul de la projection et des arêtes cachées…
                    </div>
                    <div v-else-if="error" class="m-auto max-w-md rounded-md bg-red-50 p-4 text-sm text-red-700">{{ error }}</div>
                    <svg
                      v-else-if="projection && map"
                      ref="svg"
                      :viewBox="viewBox"
                      class="h-full w-full rounded-md bg-white shadow-sm ring-1 ring-gray-200 select-none"
                      :class="tool === 'select' ? '' : 'cursor-crosshair'"
                      @pointermove="onMove"
                      @pointerdown="onDown"
                      @pointerup="onUp"
                    >
                      <DrawingView
                        :projection="projection"
                        :dims="draft ? [...dims, draft] : dims"
                        :scale="scale"
                        :show-hidden="showHidden"
                        :selected-dim="draft ? 'draft' : selectedDim"
                        editable
                        @dim-down="startDrag"
                      />
                      <line
                        v-if="guide"
                        v-bind="guideEnds"
                        stroke="#6366f1"
                        stroke-width="0.3"
                        stroke-dasharray="2 1.5"
                        pointer-events="none"
                      />
                      <circle v-if="hoverCircle" :cx="map(hoverCircle.c)[0]" :cy="map(hoverCircle.c)[1]" :r="hoverCircle.r * scale" fill="none" stroke="#6366f1" stroke-width="0.6" />
                      <circle v-for="(p, i) in [pickA, pickB, hover].filter(Boolean)" :key="i" :cx="map(p!)[0]" :cy="map(p!)[1]" r="1.1" fill="#6366f1" fill-opacity="0.25" stroke="#4f46e5" stroke-width="0.35" />
                    </svg>
                  </div>
                </div>

                <!-- Settings + list -->
                <aside class="flex w-80 shrink-0 flex-col border-l border-gray-200">
                  <div class="space-y-4 border-b border-gray-200 p-4">
                    <div>
                      <label for="view-name" :class="label">Nom de la vue</label>
                      <input id="view-name" v-model="name" type="text" :class="[input, 'mt-2 w-full']" />
                    </div>
                    <div>
                      <label for="view-scale" :class="label">Échelle</label>
                      <UiSelect id="view-scale" v-model="scale" :options="scaleOptions" class="mt-2" />
                    </div>
                    <UiSwitch v-model="showHidden" label="Arêtes cachées (pointillés)" />
                    <div class="flex gap-2">
                      <button v-if="mode === 'create'" type="button" :class="[btnSecondary, 'flex-1']" :disabled="busy" @click="rotate">
                        <ArrowPathIcon class="size-4" /> Pivoter 90°
                      </button>
                      <button type="button" :class="[btnSecondary, 'flex-1']" :disabled="!projection" @click="dims = autoDimensions(projection!)">
                        <SparklesIcon class="size-4" /> Cotes auto
                      </button>
                    </div>
                  </div>

                  <div class="flex items-center justify-between px-4 pt-4">
                    <h3 class="text-sm font-semibold text-gray-900">Cotes ({{ dims.length }})</h3>
                    <button v-if="dims.length" type="button" class="text-sm font-medium text-red-600 hover:text-red-500" @click="dims = []">Tout effacer</button>
                  </div>
                  <ul role="list" class="min-h-0 flex-1 divide-y divide-gray-100 overflow-y-auto px-4">
                    <li v-if="!dims.length" class="py-6 text-center text-sm text-gray-500">Aucune cote. Utilisez les outils au-dessus du dessin.</li>
                    <li
                      v-for="d in dims"
                      :key="d.id"
                      class="flex items-center gap-2 py-2"
                      :class="selectedDim === d.id ? 'bg-indigo-50 -mx-4 px-4' : ''"
                      @click="selectedDim = d.id"
                    >
                      <button
                        v-if="d.kind !== 'linear'"
                        type="button"
                        title="Basculer diamètre / rayon"
                        class="w-7 shrink-0 rounded bg-gray-100 py-1 text-xs font-bold text-gray-700 hover:bg-gray-200"
                        @click.stop="toggleRadial(d)"
                      >{{ d.kind === 'diameter' ? 'Ø' : 'R' }}</button>
                      <span v-else class="w-7 shrink-0 text-center text-xs font-semibold text-gray-400">{{ d.axis === 'x' ? '↔' : d.axis === 'y' ? '↕' : '⟋' }}</span>
                      <input
                        v-model="d.label"
                        type="text"
                        :placeholder="dimText({ ...d, label: undefined })"
                        class="block min-w-0 flex-1 rounded-md bg-white px-2 py-1 text-sm text-gray-900 outline-1 -outline-offset-1 outline-gray-300 placeholder:text-gray-700 focus:outline-2 focus:-outline-offset-2 focus:outline-indigo-600"
                      />
                      <button type="button" :class="btnIcon" title="Supprimer" @click.stop="removeDim(d.id)">
                        <TrashIcon class="size-4" />
                      </button>
                    </li>
                  </ul>
                  <p class="px-4 pb-2 text-xs text-gray-500">Astuce : tapez un texte dans une cote pour le remplacer (ex. « 40 ±0,1 »). Laissez vide pour la valeur mesurée.</p>

                  <div class="flex justify-end gap-3 border-t border-gray-200 px-4 py-3">
                    <button type="button" :class="btnSecondary" @click="emit('close')">Annuler</button>
                    <button type="button" :class="btnPrimary" :disabled="!projection || busy" @click="save">
                      {{ mode === 'create' ? 'Ajouter au plan' : 'Enregistrer' }}
                    </button>
                  </div>
                </aside>
              </div>
            </DialogPanel>
          </TransitionChild>
        </div>
      </div>
    </Dialog>
  </TransitionRoot>
</template>
