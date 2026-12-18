<script setup lang="ts">
import type { BufferGeometry } from 'three'
import { Dialog, DialogPanel, DialogTitle, TransitionChild, TransitionRoot } from '@headlessui/vue'
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  CubeIcon,
  CursorArrowRaysIcon,
  DocumentTextIcon,
  MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon,
  PencilSquareIcon,
  PhotoIcon,
  PlusIcon,
  TrashIcon,
  XMarkIcon,
} from '@heroicons/vue/20/solid'
import { ArrowUpTrayIcon } from '@heroicons/vue/24/outline'
import type { Vec3, ViewSpec } from '~/lib/types'
import { standardViews, viewFromNormal } from '~/lib/projection'
import { newId } from '~/lib/dimensions'
import { parseStl, snapshot } from '~/lib/three'
import { exportPdf, exportPng } from '~/lib/export'
import { btnIcon, btnPrimary, btnSecondary, input, label } from '~/lib/ui'
import { FORMATS, SCALES, scaleLabel, type EditorRequest, type Format } from '~/composables/useProject'

const { state, geometry, sheetSize, selected, autoScale, addItem, removeItem } = useProject()

// ---- 1. STL import -----------------------------------------------------------
let rawGeometry: BufferGeometry | null = null
const upAxis = ref<'Z' | 'Y'>('Z')
const loadError = ref('')
const loading = ref(false)
const dragOver = ref(false)
const fileInput = ref<HTMLInputElement>()

async function loadFile(file?: File | null) {
  if (!file) return
  loadError.value = ''
  if (!/\.stl$/i.test(file.name)) {
    loadError.value = 'Seuls les fichiers .stl sont acceptés.'
    return
  }
  loading.value = true
  try {
    rawGeometry = parseStl(await file.arrayBuffer())
    state.fileName = file.name
    applyUpAxis()
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : 'Lecture du fichier impossible.'
  } finally {
    loading.value = false
  }
}

async function loadExample() {
  const res = await fetch('/exemple.stl')
  await loadFile(new File([await res.blob()], 'exemple.stl'))
}

function applyUpAxis() {
  if (!rawGeometry) return
  const g = rawGeometry.clone()
  if (upAxis.value === 'Y') g.rotateX(Math.PI / 2) // Y-up exporters (Fusion, Blender…) → Z-up
  g.computeBoundingBox()
  g.computeBoundingSphere()
  geometry.value = g
  pending.value = null
  pickMode.value = false
}
watch(upAxis, applyUpAxis)

function onDrop(e: DragEvent) {
  dragOver.value = false
  loadFile(e.dataTransfer?.files[0])
}

const sizeText = computed(() => {
  const b = geometry.value?.boundingBox
  if (!b) return ''
  const f = (v: number) => (Math.round(v * 100) / 100).toLocaleString('fr-FR')
  return `${f(b.max.x - b.min.x)} × ${f(b.max.y - b.min.y)} × ${f(b.max.z - b.min.z)} mm`
})

// ---- 2. View choice ------------------------------------------------------------
const viewer = ref<{ setView: (v: ViewSpec) => void; currentView: () => ViewSpec; clearHighlight: () => void }>()
const pickMode = ref(false)
const pending = ref<{ key: string; view: ViewSpec; name: string } | null>(null)
const VIEWS = [
  { key: 'top', label: 'Dessus', name: 'Vue de dessus' },
  { key: 'front', label: 'Face', name: 'Vue de face' },
  { key: 'back', label: 'Arrière', name: 'Vue arrière' },
  { key: 'left', label: 'Gauche', name: 'Vue de gauche' },
  { key: 'right', label: 'Droite', name: 'Vue de droite' },
  { key: 'bottom', label: 'Dessous', name: 'Vue de dessous' },
] as const

function chooseView(v: (typeof VIEWS)[number]) {
  pickMode.value = false
  viewer.value?.clearHighlight()
  pending.value = { key: v.key, view: standardViews[v.key], name: v.name }
  viewer.value?.setView(pending.value.view)
}

function onPick(n: Vec3) {
  const view = viewFromNormal(n)
  pending.value = { key: 'face', view, name: 'Vue normale à la face' }
  viewer.value?.setView(view)
}

function togglePick() {
  pickMode.value = !pickMode.value
  if (pickMode.value && pending.value?.key !== 'face') pending.value = null
}

const editorRequest = ref<EditorRequest | null>(null)
function createView() {
  if (pending.value) editorRequest.value = { mode: 'create', view: pending.value.view, name: pending.value.name }
}

function add3d() {
  if (!geometry.value || !viewer.value) return
  const { src, aspect } = snapshot(geometry.value, viewer.value.currentView())
  const width = Math.min(80, sheetSize.value.w * 0.28)
  addItem({ id: newId(), type: 'image', name: 'Rendu 3D', x: sheetSize.value.w * 0.75, y: sheetSize.value.h * 0.4, width, aspect, src })
}

// ---- 3. Sheet ----------------------------------------------------------------------
const sheet = ref<{ svg: SVGSVGElement }>()
const zoom = ref(1)
const titleOpen = ref(false)
const exporting = ref<'' | 'png' | 'pdf'>('')
const exportError = ref('')

const formatOptions = (Object.keys(FORMATS) as Format[]).map(f => ({ value: f, label: f }))
const orientation = computed({
  get: () => (state.portrait ? 'portrait' : 'landscape'),
  set: v => (state.portrait = v === 'portrait'),
})
const scaleOptions = SCALES.map(s => ({ value: s, label: scaleLabel(s) }))
const textSizes = [2.5, 3.5, 5, 7].map(s => ({ value: s, label: `${String(s).replace('.', ',')} mm` }))

function addText() {
  addItem({ id: newId(), type: 'text', name: 'Texte', x: 16, y: sheetSize.value.h - 16, text: 'Tolérances générales : ±0,1', size: 3.5 }, false)
}

const exportName = computed(() => (state.titleBlock.title || state.fileName.replace(/\.stl$/i, '') || 'plan').replace(/[\\/:*?"<>|]+/g, '-'))

async function doExport(kind: 'png' | 'pdf') {
  if (!sheet.value) return
  exporting.value = kind
  exportError.value = ''
  const prev = state.selectedId
  state.selectedId = null
  await nextTick()
  try {
    const { w, h } = sheetSize.value
    await (kind === 'pdf' ? exportPdf : exportPng)(sheet.value.svg, w, h, exportName.value)
  } catch (e) {
    exportError.value = e instanceof Error ? e.message : String(e)
  } finally {
    state.selectedId = prev
    exporting.value = ''
  }
}

function onKey(e: KeyboardEvent) {
  if (editorRequest.value || titleOpen.value || !selected.value) return
  if ((e.target as HTMLElement).closest('input, textarea, select')) return
  const it = selected.value
  const step = e.shiftKey ? 10 : 1
  const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
  if (e.key === 'Delete' || e.key === 'Backspace') removeItem(it.id)
  else if (moves[e.key]) {
    it.x += moves[e.key]![0]
    it.y += moves[e.key]![1]
  } else return
  e.preventDefault()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="flex h-dvh">
    <!-- Sidebar: part + view choice -->
    <aside class="flex w-96 shrink-0 flex-col border-r border-gray-200 bg-white">
      <div class="flex items-center gap-3 border-b border-gray-200 px-6 py-4">
        <div class="flex size-9 items-center justify-center rounded-lg bg-indigo-600">
          <CubeIcon class="size-5 text-white" />
        </div>
        <div>
          <h1 class="text-base font-semibold text-gray-900">Plancote</h1>
          <p class="text-xs text-gray-500">Du fichier STL au plan coté</p>
        </div>
      </div>

      <div class="flex-1 space-y-6 overflow-y-auto px-6 py-5">
        <!-- Step 1 -->
        <section>
          <h2 class="flex items-center gap-2 text-sm font-semibold text-gray-900">
            <span class="flex size-6 items-center justify-center rounded-full bg-indigo-600 text-xs text-white">1</span>
            Importer la pièce
          </h2>
          <input ref="fileInput" type="file" accept=".stl" class="sr-only" @change="loadFile(($event.target as HTMLInputElement).files?.[0]); ($event.target as HTMLInputElement).value = ''" />

          <div
            v-if="!geometry"
            class="mt-3 flex cursor-pointer justify-center rounded-lg border border-dashed px-6 py-10 transition-colors"
            :class="dragOver ? 'border-indigo-600 bg-indigo-50' : 'border-gray-900/25 hover:border-indigo-400'"
            @click="fileInput?.click()"
            @dragover.prevent="dragOver = true"
            @dragleave="dragOver = false"
            @drop.prevent="onDrop"
          >
            <div class="text-center">
              <ArrowPathIcon v-if="loading" class="mx-auto size-12 animate-spin text-indigo-600" />
              <ArrowUpTrayIcon v-else class="mx-auto size-12 text-gray-300" aria-hidden="true" />
              <div class="mt-4 text-sm/6 text-gray-600">
                <span class="font-semibold text-indigo-600">Choisir un fichier</span> ou glissez-le ici
              </div>
              <p class="text-xs/5 text-gray-600">STL binaire ou ASCII, unités en mm</p>
            </div>
          </div>

          <div v-else class="mt-3" @dragover.prevent @drop.prevent="onDrop">
            <div class="relative h-72 overflow-hidden rounded-lg bg-gradient-to-b from-gray-50 to-gray-200 ring-1 ring-gray-200">
              <StlViewer ref="viewer" :geometry="geometry" :pick-mode="pickMode" @pick="onPick" />
              <button type="button" class="absolute top-2 right-2 rounded-md bg-white/90 px-2 py-1 text-xs font-semibold text-gray-700 shadow-xs ring-1 ring-gray-300 hover:bg-white" @click="viewer?.setView({ dir: [-1, 1, -1], up: [0, 0, 1] })">Vue iso</button>
              <p class="pointer-events-none absolute bottom-2 left-2 rounded bg-white/80 px-2 py-0.5 text-xs text-gray-600">
                Clic-glisser : tourner · Molette : zoom · Clic droit : déplacer
              </p>
            </div>
            <div class="mt-2 flex items-center justify-between gap-2 text-sm">
              <div class="min-w-0">
                <p class="truncate font-medium text-gray-900" :title="state.fileName">{{ state.fileName }}</p>
                <p class="text-xs text-gray-500">{{ sizeText }}</p>
              </div>
              <button type="button" :class="btnSecondary" @click="fileInput?.click()">Changer</button>
            </div>
            <div class="mt-3 flex items-center justify-between gap-3">
              <label for="up-axis" class="text-sm text-gray-700">Haut de la pièce</label>
              <UiSelect id="up-axis" v-model="upAxis" :options="[{ value: 'Z', label: 'Axe Z (Z-up)' }, { value: 'Y', label: 'Axe Y (Y-up)' }]" class="w-40" />
            </div>
          </div>
          <button v-if="!geometry" type="button" class="mt-2 text-sm font-medium text-indigo-600 hover:text-indigo-500" @click="loadExample">
            Pas de fichier sous la main ? Essayer avec une pièce d’exemple
          </button>
          <p v-if="loadError" class="mt-2 text-sm text-red-600">{{ loadError }}</p>
        </section>

        <!-- Step 2 -->
        <section :class="geometry ? '' : 'pointer-events-none opacity-40'">
          <h2 class="flex items-center gap-2 text-sm font-semibold text-gray-900">
            <span class="flex size-6 items-center justify-center rounded-full bg-indigo-600 text-xs text-white">2</span>
            Choisir la face à coter
          </h2>
          <div class="mt-3 grid grid-cols-3 gap-2">
            <button
              v-for="v in VIEWS"
              :key="v.key"
              type="button"
              :class="[
                pending?.key === v.key ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-gray-900 ring-gray-300 hover:bg-gray-50',
                'rounded-md px-2 py-2 text-sm font-semibold shadow-xs ring-1 ring-inset',
              ]"
              @click="chooseView(v)"
            >
              {{ v.label }}
            </button>
          </div>
          <button
            type="button"
            :class="[
              pickMode ? 'bg-indigo-50 text-indigo-700 ring-indigo-600' : 'bg-white text-gray-900 ring-gray-300 hover:bg-gray-50',
              'mt-2 inline-flex w-full items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-semibold shadow-xs ring-1 ring-inset',
            ]"
            @click="togglePick"
          >
            <CursorArrowRaysIcon class="size-4" />
            {{ pickMode ? 'Cliquez une face sur la pièce 3D…' : 'Choisir une face en cliquant sur la pièce' }}
          </button>
          <p v-if="pending" class="mt-3 text-sm text-gray-600">
            Sélection : <span class="font-medium text-gray-900">{{ pending.name }}</span>
          </p>
          <button type="button" :class="[btnPrimary, 'mt-3 w-full']" :disabled="!pending" @click="createView">
            <PencilSquareIcon class="size-4" /> Créer la vue cotée
          </button>
          <button type="button" :class="[btnSecondary, 'mt-2 w-full']" :disabled="!geometry" @click="add3d">
            <PhotoIcon class="size-4" /> Ajouter le rendu 3D (angle actuel)
          </button>
        </section>

        <!-- Step 3 -->
        <section class="rounded-lg bg-gray-50 p-4 text-sm text-gray-600">
          <h2 class="flex items-center gap-2 font-semibold text-gray-900">
            <span class="flex size-6 items-center justify-center rounded-full bg-indigo-600 text-xs text-white">3</span>
            Disposer et exporter
          </h2>
          <p class="mt-2">Glissez les vues sur la feuille (flèches du clavier pour ajuster, Maj = 10 mm). Double-cliquez une vue pour modifier ses cotes, une case du cartouche pour la remplir, puis exportez en PNG ou PDF.</p>
        </section>
      </div>
    </aside>

    <!-- Main: sheet -->
    <main class="flex min-w-0 flex-1 flex-col">
      <div class="flex flex-wrap items-center gap-3 border-b border-gray-200 bg-white px-4 py-3">
        <UiSelect v-model="state.format" :options="formatOptions" class="w-24" />
        <UiSelect v-model="orientation" :options="[{ value: 'landscape', label: 'Paysage' }, { value: 'portrait', label: 'Portrait' }]" class="w-32" />
        <button type="button" :class="btnSecondary" @click="titleOpen = true"><DocumentTextIcon class="size-4" /> Cartouche</button>
        <button type="button" :class="btnSecondary" @click="addText"><PlusIcon class="size-4" /> Texte</button>
        <div class="ml-auto flex items-center gap-1">
          <button type="button" :class="btnIcon" title="Dézoomer" @click="zoom = Math.max(0.5, zoom / 1.25)"><MagnifyingGlassMinusIcon class="size-5" /></button>
          <button type="button" class="rounded-md px-2 py-1 text-sm text-gray-700 hover:bg-gray-100" title="Ajuster à l’écran" @click="zoom = 1">{{ Math.round(zoom * 100) }} %</button>
          <button type="button" :class="btnIcon" title="Zoomer" @click="zoom = Math.min(4, zoom * 1.25)"><MagnifyingGlassPlusIcon class="size-5" /></button>
        </div>
        <button type="button" :class="btnSecondary" :disabled="!!exporting" @click="doExport('png')">
          <ArrowPathIcon v-if="exporting === 'png'" class="size-4 animate-spin" /><ArrowDownTrayIcon v-else class="size-4" /> PNG
        </button>
        <button type="button" :class="btnPrimary" :disabled="!!exporting" @click="doExport('pdf')">
          <ArrowPathIcon v-if="exporting === 'pdf'" class="size-4 animate-spin" /><ArrowDownTrayIcon v-else class="size-4" /> PDF
        </button>
      </div>

      <!-- Selection bar -->
      <div v-if="selected" class="flex flex-wrap items-center gap-4 border-b border-gray-200 bg-indigo-50/60 px-4 py-2 text-sm">
        <template v-if="selected.type === 'view'">
          <input v-model="selected.name" type="text" :class="[input, 'w-56']" aria-label="Nom de la vue" />
          <div class="flex items-center gap-2"><span class="text-gray-700">Échelle</span><UiSelect v-model="selected.scale" :options="scaleOptions" class="w-24" /></div>
          <UiSwitch v-model="selected.showHidden" label="Arêtes cachées" />
          <UiSwitch v-model="selected.showLabel" label="Légende" />
          <button type="button" :class="btnSecondary" @click="editorRequest = { mode: 'edit', id: selected.id }"><PencilSquareIcon class="size-4" /> Modifier les cotes</button>
        </template>
        <template v-else-if="selected.type === 'image'">
          <span class="font-medium text-gray-900">Rendu 3D</span>
          <label class="flex items-center gap-2 text-gray-700">Largeur (mm)
            <input v-model.number="selected.width" type="number" min="10" max="400" step="5" :class="[input, 'w-24']" />
          </label>
        </template>
        <template v-else>
          <input v-model="selected.text" type="text" :class="[input, 'w-96']" aria-label="Texte" />
          <UiSelect v-model="selected.size" :options="textSizes" class="w-28" />
        </template>
        <button type="button" class="ml-auto inline-flex items-center gap-1 font-medium text-red-600 hover:text-red-500" @click="removeItem(selected.id)">
          <TrashIcon class="size-4" /> Supprimer
        </button>
      </div>

      <p v-if="exportError" class="bg-red-50 px-4 py-2 text-sm text-red-700">Export : {{ exportError }}</p>

      <div class="min-h-0 flex-1 overflow-auto bg-gray-100" style="container-type: size">
        <div class="flex min-h-full min-w-full items-center justify-center p-8" style="width: max-content; min-width: 100%">
          <SheetCanvas ref="sheet" :zoom="zoom" @edit="id => (editorRequest = { mode: 'edit', id })" />
        </div>
      </div>
    </main>

    <ViewEditor :request="editorRequest" @close="editorRequest = null" />

    <!-- Title block slide-over -->
    <TransitionRoot as="template" :show="titleOpen">
      <Dialog class="relative z-20" @close="titleOpen = false">
        <TransitionChild as="template" enter="ease-in-out duration-300" enter-from="opacity-0" enter-to="opacity-100" leave="ease-in-out duration-300" leave-from="opacity-100" leave-to="opacity-0">
          <div class="fixed inset-0 bg-gray-500/75 transition-opacity" />
        </TransitionChild>
        <div class="fixed inset-0 overflow-hidden">
          <div class="pointer-events-none fixed inset-y-0 right-0 flex max-w-full pl-10">
            <TransitionChild as="template" enter="transform transition ease-in-out duration-300" enter-from="translate-x-full" enter-to="translate-x-0" leave="transform transition ease-in-out duration-300" leave-from="translate-x-0" leave-to="translate-x-full">
              <DialogPanel class="pointer-events-auto w-screen max-w-md">
                <div class="flex h-full flex-col overflow-y-auto bg-white py-6 shadow-xl">
                  <div class="flex items-start justify-between px-6">
                    <DialogTitle class="text-base font-semibold text-gray-900">Cartouche</DialogTitle>
                    <button type="button" :class="btnIcon" @click="titleOpen = false"><span class="sr-only">Fermer</span><XMarkIcon class="size-5" /></button>
                  </div>
                  <div class="mt-6 space-y-5 px-6">
                    <div>
                      <label for="tb-title" :class="label">Titre / pièce</label>
                      <input id="tb-title" v-model="state.titleBlock.title" type="text" :placeholder="state.fileName.replace(/\.stl$/i, '')" :class="[input, 'mt-2 w-full']" />
                    </div>
                    <div>
                      <label for="tb-project" :class="label">Projet</label>
                      <input id="tb-project" v-model="state.titleBlock.project" type="text" :class="[input, 'mt-2 w-full']" />
                    </div>
                    <div>
                      <label for="tb-author" :class="label">Auteur</label>
                      <input id="tb-author" v-model="state.titleBlock.author" type="text" :class="[input, 'mt-2 w-full']" />
                    </div>
                    <div class="grid grid-cols-2 gap-4">
                      <div>
                        <label for="tb-date" :class="label">Date</label>
                        <input id="tb-date" v-model="state.titleBlock.date" type="text" :class="[input, 'mt-2 w-full']" />
                      </div>
                      <div>
                        <label for="tb-scale" :class="label">Échelle</label>
                        <input id="tb-scale" v-model="state.titleBlock.scale" type="text" :placeholder="`${autoScale} (auto)`" :class="[input, 'mt-2 w-full']" />
                      </div>
                    </div>
                    <div>
                      <label for="tb-material" :class="label">Matière</label>
                      <input id="tb-material" v-model="state.titleBlock.material" type="text" placeholder="ex. Aluminium 6061" :class="[input, 'mt-2 w-full']" />
                    </div>
                  </div>
                </div>
              </DialogPanel>
            </TransitionChild>
          </div>
        </div>
      </Dialog>
    </TransitionRoot>
  </div>
</template>
