<!-- SPDX-License-Identifier: AGPL-3.0-or-later, see ADDITIONAL-TERMS -->
<script setup lang="ts">
import { Dialog, DialogPanel, DialogTitle, TransitionChild, TransitionRoot } from '@headlessui/vue'
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  CursorArrowRaysIcon,
  ArrowUturnLeftIcon,
  CubeIcon,
  DocumentIcon,
  DocumentTextIcon,
  ExclamationTriangleIcon,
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
import { formatValue } from '~/lib/dimensions'
import { FILE_UNITS, type FileUnit, FORMATS, SCALES, resetProject, source, restoreProject, saveStl, scaleLabel, type EditorRequest, type Format } from '~/composables/useProject'

const { state, geometry, saveFailed, sheetSize, selected, autoScale, addItem, removeItem, rescaleViews } = useProject()
const { t, locale, locales, setLocale } = useI18n()
const fmt = useNumberFormat()
const { siteUrl, sourceUrl } = useRuntimeConfig().public as { siteUrl: string; sourceUrl: string }

// ---- SEO: per-language title/description, canonical + hreflang, Open Graph, JSON-LD --------
const route = useRoute()
const localeHead = useLocaleHead({ seo: true })
const pageUrl = computed(() => `${siteUrl}${route.path}`)
const ogImage = `${siteUrl}/og-image.png`
useHead(() => ({
  htmlAttrs: { lang: localeHead.value.htmlAttrs?.lang },
  link: localeHead.value.link,
  meta: localeHead.value.meta,
  script: [{
    type: 'application/ld+json',
    innerHTML: JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'Plancote',
      url: pageUrl.value,
      description: t('meta.description'),
      inLanguage: localeHead.value.htmlAttrs?.lang,
      image: ogImage,
      applicationCategory: 'DesignApplication',
      operatingSystem: 'Any',
      browserRequirements: 'Requires JavaScript and WebGL',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
      license: 'https://www.gnu.org/licenses/agpl-3.0.html',
    }),
  }],
}))
useSeoMeta({
  title: () => t('meta.title'),
  description: () => t('meta.description'),
  robots: 'index, follow',
  ogType: 'website',
  ogSiteName: 'Plancote',
  ogTitle: () => t('meta.title'),
  ogDescription: () => t('meta.description'),
  ogImage,
  ogImageWidth: 1200,
  ogImageHeight: 630,
  ogImageAlt: () => t('meta.ogAlt'),
  twitterCard: 'summary_large_image',
  twitterTitle: () => t('meta.title'),
  twitterDescription: () => t('meta.description'),
  twitterImage: ogImage,
})
const localeOptions = computed(() => locales.value.map(l => ({ value: l.code, label: l.name ?? l.code })))
const currentLocale = computed({ get: () => locale.value, set: v => setLocale(v) })

// ---- 1. STL import -----------------------------------------------------------
const loadError = ref('')
const loading = ref(false)
const dragOver = ref(false)
const fileInput = ref<HTMLInputElement>()

async function loadFile(file?: File | null) {
  if (!file) return
  loadError.value = ''
  if (!/\.stl$/i.test(file.name)) {
    loadError.value = t('errors.notStl')
    return
  }
  loading.value = true
  try {
    const bytes = await file.arrayBuffer()
    source.geometry = parseStl(bytes)
    state.fileName = file.name
    applyTransform()
    saveStl(bytes)
  } catch {
    loadError.value = t('errors.unreadable')
  } finally {
    loading.value = false
  }
}

async function loadExample() {
  const res = await fetch('/example.stl')
  await loadFile(new File([await res.blob()], 'example.stl'))
}

/** Raw STL → model in mm, Z up. */
function applyTransform() {
  if (!source.geometry) return
  const g = source.geometry.clone()
  const k = FILE_UNITS[state.fileUnit]
  if (k !== 1) g.scale(k, k, k)
  if (state.upAxis === 'Y') g.rotateX(Math.PI / 2) // Y-up exporters (Fusion, Blender…) → Z-up
  g.computeBoundingBox()
  g.computeBoundingSphere()
  geometry.value = g
  pending.value = null
  pickMode.value = false
}
watch(() => [state.upAxis, state.fileUnit], applyTransform)

// Reload: bring back the last part and sheet.
onMounted(async () => {
  const stl = await restoreProject()
  if (!stl) return
  try {
    source.geometry = parseStl(stl)
    applyTransform()
  } catch {
    loadError.value = t('errors.unreadable')
  }
})

const resetOpen = ref(false)
async function doReset() {
  resetOpen.value = false
  source.geometry = null
  pending.value = null
  pickMode.value = false
  editorRequest.value = null
  loadError.value = ''
  await resetProject()
}

function onDrop(e: DragEvent) {
  dragOver.value = false
  loadFile(e.dataTransfer?.files[0])
}

const sizeText = computed(() => {
  const b = geometry.value?.boundingBox
  if (!b) return ''
  const f = (v: number) => formatValue(v, fmt.value.sep, fmt.value.unit, fmt.value.fileK)
  return `${f(b.max.x - b.min.x)} × ${f(b.max.y - b.min.y)} × ${f(b.max.z - b.min.z)} ${state.units}`
})

// ---- 2. View choice ------------------------------------------------------------
const viewer = ref<{ setView: (v: ViewSpec) => void; currentView: () => ViewSpec; clearHighlight: () => void }>()
const pickMode = ref(false)
const pending = ref<{ key: string; view: ViewSpec } | null>(null)
const VIEWS = ['top', 'front', 'back', 'left', 'right', 'bottom'] as const

function chooseView(key: (typeof VIEWS)[number]) {
  pickMode.value = false
  viewer.value?.clearHighlight()
  pending.value = { key, view: standardViews[key] }
  viewer.value?.setView(pending.value.view)
}

function onPick(n: Vec3) {
  const view = viewFromNormal(n)
  pending.value = { key: 'face', view }
  viewer.value?.setView(view)
}

function togglePick() {
  pickMode.value = !pickMode.value
  if (pickMode.value && pending.value?.key !== 'face') pending.value = null
}

const editorRequest = ref<EditorRequest | null>(null)
function createView() {
  if (pending.value) editorRequest.value = { mode: 'create', view: pending.value.view, name: t(`viewNames.${pending.value.key}`) }
}

function add3d() {
  if (!geometry.value || !viewer.value) return
  const { src, aspect } = snapshot(geometry.value, viewer.value.currentView())
  const width = Math.min(80, sheetSize.value.w * 0.28)
  addItem({ id: newId(), type: 'image', name: t('item.render3d'), x: sheetSize.value.w * 0.75, y: sheetSize.value.h * 0.4, width, aspect, src })
}

// ---- 3. Sheet ----------------------------------------------------------------------
const sheet = ref<{ svg: SVGSVGElement }>()
const zoom = ref(1)
const titleOpen = ref(false)
// Phones show one panel at a time; anything added to the sheet brings the sheet up.
const mobileTab = ref<'part' | 'sheet'>('part')
watch(() => state.items.length, (n, o) => { if (n > o) mobileTab.value = 'sheet' })
const exporting = ref<'' | 'png' | 'pdf'>('')
const exportError = ref('')

const formatOptions = (Object.keys(FORMATS) as Format[]).map(f => ({ value: f, label: f }))
const orientation = computed({
  get: () => (state.portrait ? 'portrait' : 'landscape'),
  set: v => (state.portrait = v === 'portrait'),
})
const scaleOptions = SCALES.map(s => ({ value: s, label: scaleLabel(s) }))
const unitOptions = computed(() => [{ value: 'mm' as const, label: t('system.metric') }, { value: 'in' as const, label: t('system.imperial') }])
const fileUnitOpen = ref(false)
// Changing the file unit rescales the part AND the views already on the sheet.
const fileUnit = computed({
  get: () => state.fileUnit,
  set: (u: FileUnit) => {
    rescaleViews(FILE_UNITS[u] / FILE_UNITS[state.fileUnit])
    state.fileUnit = u
  },
})
const fileUnitOptions = computed(() => (Object.keys(FILE_UNITS) as (keyof typeof FILE_UNITS)[]).map(u => ({ value: u, label: t(`units.${u}`) })))
const textSizes = computed(() => [2.5, 3.5, 5, 7].map(s => ({ value: s, label: `${s.toLocaleString(locale.value)} mm` })))

function addText() {
  addItem({ id: newId(), type: 'text', name: t('item.text'), x: 16, y: sheetSize.value.h - 16, text: t('item.defaultText'), size: 3.5 }, false)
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
    exportError.value = t('errors.export', { msg: e instanceof Error ? e.message : String(e) })
  } finally {
    state.selectedId = prev
    exporting.value = ''
  }
}

function onKey(e: KeyboardEvent) {
  if (editorRequest.value || titleOpen.value || resetOpen.value || !selected.value) return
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
  <div class="flex h-dvh flex-col md:flex-row">
    <!-- Sidebar: part + view choice -->
    <aside :class="mobileTab === 'part' ? 'flex' : 'hidden'" class="min-h-0 flex-1 flex-col bg-white md:flex md:w-80 md:flex-none md:border-r md:border-gray-200 lg:w-96">
      <div class="flex items-center gap-3 border-b border-gray-200 px-4 py-3 sm:px-6 sm:py-4">
        <img src="/favicon.svg" alt="" class="size-9 shrink-0" width="36" height="36" />
        <div class="min-w-0 flex-1">
          <h1 class="text-base font-semibold text-gray-900">Plancote</h1>
          <p class="text-xs/4 text-gray-500">{{ t('app.tagline') }}</p>
        </div>
        <UiSelect v-model="currentLocale" :options="localeOptions" :aria-label="t('app.language')" class="w-28" />
        <button type="button" :class="btnIcon" :title="t('reset.button')" @click="resetOpen = true">
          <ArrowUturnLeftIcon class="size-5" /><span class="sr-only">{{ t('reset.button') }}</span>
        </button>
      </div>

      <div class="flex-1 space-y-6 overflow-y-auto px-4 py-5 sm:px-6">
        <!-- Step 1 -->
        <section>
          <h2 class="flex items-center gap-2 text-sm font-semibold text-gray-900">
            <span class="flex size-6 items-center justify-center rounded-full bg-indigo-600 text-xs text-white">1</span>
            {{ t('step1.title') }}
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
                <span class="font-semibold text-indigo-600">{{ t('step1.choose') }}</span> {{ t('step1.orDrop') }}
              </div>
              <p class="text-xs/5 text-gray-600">{{ t('step1.hint') }}</p>
            </div>
          </div>

          <div v-else class="mt-3" @dragover.prevent @drop.prevent="onDrop">
            <div class="relative h-72 overflow-hidden rounded-lg bg-gradient-to-b from-gray-50 to-gray-200 ring-1 ring-gray-200">
              <StlViewer ref="viewer" :geometry="geometry" :pick-mode="pickMode" @pick="onPick" />
              <button type="button" class="absolute top-2 right-2 rounded-md bg-white/90 px-2 py-1 text-xs font-semibold text-gray-700 shadow-xs ring-1 ring-gray-300 hover:bg-white" @click="viewer?.setView({ dir: [-1, 1, -1], up: [0, 0, 1] })">{{ t('step1.iso') }}</button>
              <p class="pointer-events-none absolute bottom-2 left-2 rounded bg-white/80 px-2 py-0.5 text-xs text-gray-600">
                <span class="pointer-coarse:hidden">{{ t('step1.controls') }}</span>
                <span class="hidden pointer-coarse:inline">{{ t('step1.controlsTouch') }}</span>
              </p>
            </div>
            <div class="mt-2 flex items-center justify-between gap-2 text-sm">
              <div class="min-w-0">
                <p class="truncate font-medium text-gray-900" :title="state.fileName">{{ state.fileName }}</p>
                <p class="text-xs text-gray-500">{{ sizeText }}</p>
              </div>
              <button type="button" :class="btnSecondary" @click="fileInput?.click()">{{ t('step1.change') }}</button>
            </div>
            <div class="mt-3 flex items-center justify-between gap-3">
              <label for="up-axis" class="text-sm text-gray-700">{{ t('step1.upAxis') }}</label>
              <UiSelect id="up-axis" v-model="state.upAxis" :options="[{ value: 'Z', label: t('step1.axisZ') }, { value: 'Y', label: t('step1.axisY') }]" class="w-44" />
            </div>
            <div class="mt-2 flex items-center justify-between gap-3">
              <label for="units" class="text-sm text-gray-700">{{ t('step1.system') }}</label>
              <UiSelect id="units" v-model="state.units" :options="unitOptions" class="w-44" />
            </div>
            <!-- rarely needed (STL exported in cm or inches): folded so it is not mistaken for the measurement system -->
            <p class="mt-2 text-xs text-gray-500">
              {{ t('step1.fileReadAs', { unit: state.fileUnit }) }}
              <button type="button" class="font-medium text-indigo-600 hover:text-indigo-500" :aria-expanded="fileUnitOpen" @click="fileUnitOpen = !fileUnitOpen">{{ t('step1.fileUnitEdit') }}</button>
            </p>
            <div v-if="fileUnitOpen" class="mt-2 rounded-md bg-gray-50 p-3">
              <div class="flex items-center justify-between gap-3">
                <label for="file-unit" class="text-sm text-gray-700">{{ t('step1.fileUnit') }}</label>
                <UiSelect id="file-unit" v-model="fileUnit" :options="fileUnitOptions" class="w-44" />
              </div>
              <p class="mt-1 text-xs text-gray-500">{{ t('step1.fileUnitHint') }}</p>
            </div>
          </div>
          <button v-if="!geometry" type="button" class="mt-2 text-sm font-medium text-indigo-600 hover:text-indigo-500" @click="loadExample">
            {{ t('step1.example') }}
          </button>
          <p v-if="loadError" class="mt-2 text-sm text-red-600">{{ loadError }}</p>
        </section>

        <!-- Step 2 -->
        <section :class="geometry ? '' : 'pointer-events-none opacity-40'">
          <h2 class="flex items-center gap-2 text-sm font-semibold text-gray-900">
            <span class="flex size-6 items-center justify-center rounded-full bg-indigo-600 text-xs text-white">2</span>
            {{ t('step2.title') }}
          </h2>
          <div class="mt-3 grid grid-cols-3 gap-2">
            <button
              v-for="v in VIEWS"
              :key="v"
              type="button"
              :class="[
                pending?.key === v ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-gray-900 ring-gray-300 hover:bg-gray-50',
                'truncate rounded-md px-2 py-2 text-sm font-semibold shadow-xs ring-1 ring-inset',
              ]"
              @click="chooseView(v)"
            >
              {{ t(`views.${v}`) }}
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
            {{ pickMode ? t('step2.picking') : t('step2.pick') }}
          </button>
          <p v-if="pending" class="mt-3 text-sm text-gray-600">
            {{ t('step2.selection') }} <span class="font-medium text-gray-900">{{ t(`viewNames.${pending.key}`) }}</span>
          </p>
          <button type="button" :class="[btnPrimary, 'mt-3 w-full']" :disabled="!pending" @click="createView">
            <PencilSquareIcon class="size-4" /> {{ t('step2.create') }}
          </button>
          <button type="button" :class="[btnSecondary, 'mt-2 w-full']" :disabled="!geometry" @click="add3d">
            <PhotoIcon class="size-4" /> {{ t('step2.add3d') }}
          </button>
        </section>

        <!-- Step 3 -->
        <section class="rounded-lg bg-gray-50 p-4 text-sm text-gray-600">
          <h2 class="flex items-center gap-2 font-semibold text-gray-900">
            <span class="flex size-6 items-center justify-center rounded-full bg-indigo-600 text-xs text-white">3</span>
            {{ t('step3.title') }}
          </h2>
          <p class="mt-2 pointer-coarse:hidden">{{ t('step3.help') }}</p>
          <p class="mt-2 hidden pointer-coarse:block">{{ t('step3.helpTouch') }}</p>
        </section>
      </div>

      <!-- AGPL "Appropriate Legal Notices"; forks must keep the Plancote attribution (see ADDITIONAL-TERMS) -->
      <footer class="flex flex-wrap gap-x-3 border-t border-gray-200 px-4 py-3 text-xs/5 text-gray-500 sm:px-6">
        <span class="font-medium text-gray-700">Plancote</span>
        <span>© 2026 Plancote</span>
        <span>{{ t('footer.noWarranty') }}</span>
        <a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noopener" class="hover:text-indigo-600">{{ t('footer.license') }}</a>
        <a v-if="sourceUrl" :href="sourceUrl" target="_blank" rel="noopener" class="hover:text-indigo-600">{{ t('footer.source') }}</a>
      </footer>
    </aside>

    <!-- Main: sheet -->
    <main :class="mobileTab === 'sheet' ? 'flex' : 'hidden'" class="min-h-0 min-w-0 flex-1 flex-col md:flex">
      <div class="flex flex-wrap items-center gap-2 border-b border-gray-200 bg-white px-3 py-2 sm:gap-3 sm:px-4 sm:py-3">
        <UiSelect v-model="state.format" :options="formatOptions" :aria-label="t('toolbar.format')" class="w-24" />
        <UiSelect v-model="orientation" :aria-label="t('toolbar.orientation')" :options="[{ value: 'landscape', label: t('toolbar.landscape') }, { value: 'portrait', label: t('toolbar.portrait') }]" class="w-32" />
        <button type="button" :class="btnSecondary" @click="titleOpen = true"><DocumentTextIcon class="size-4" /> <span class="max-sm:sr-only">{{ t('toolbar.titleBlock') }}</span></button>
        <button type="button" :class="btnSecondary" @click="addText"><PlusIcon class="size-4" /> <span class="max-sm:sr-only">{{ t('toolbar.text') }}</span></button>
        <div class="ml-auto flex items-center gap-1">
          <button type="button" :class="btnIcon" :title="t('toolbar.zoomOut')" @click="zoom = Math.max(0.5, zoom / 1.25)"><MagnifyingGlassMinusIcon class="size-5" /></button>
          <button type="button" class="rounded-md px-2 py-1 text-sm text-gray-700 hover:bg-gray-100" :title="t('toolbar.fit')" @click="zoom = 1">{{ Math.round(zoom * 100) }} %</button>
          <button type="button" :class="btnIcon" :title="t('toolbar.zoomIn')" @click="zoom = Math.min(4, zoom * 1.25)"><MagnifyingGlassPlusIcon class="size-5" /></button>
        </div>
        <button type="button" :class="btnSecondary" :disabled="!!exporting" @click="doExport('png')">
          <ArrowPathIcon v-if="exporting === 'png'" class="size-4 animate-spin" /><ArrowDownTrayIcon v-else class="size-4" /> PNG
        </button>
        <button type="button" :class="btnPrimary" :disabled="!!exporting" @click="doExport('pdf')">
          <ArrowPathIcon v-if="exporting === 'pdf'" class="size-4 animate-spin" /><ArrowDownTrayIcon v-else class="size-4" /> PDF
        </button>
      </div>

      <!-- Selection bar -->
      <div v-if="selected" class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-gray-200 bg-indigo-50/60 px-3 py-2 text-sm sm:px-4">
        <template v-if="selected.type === 'view'">
          <input v-model="selected.name" type="text" :class="[input, 'w-full sm:w-56']" :aria-label="t('selection.viewName')" />
          <div class="flex items-center gap-2"><span class="text-gray-700">{{ t('selection.scale') }}</span><UiSelect v-model="selected.scale" :options="scaleOptions" class="w-24" /></div>
          <UiSwitch v-model="selected.showHidden" :label="t('selection.hidden')" />
          <UiSwitch v-model="selected.showLabel" :label="t('selection.label')" />
          <button type="button" :class="btnSecondary" @click="editorRequest = { mode: 'edit', id: selected.id }"><PencilSquareIcon class="size-4" /> {{ t('selection.editDims') }}</button>
        </template>
        <template v-else-if="selected.type === 'image'">
          <span class="font-medium text-gray-900">{{ t('item.render3d') }}</span>
          <label class="flex items-center gap-2 text-gray-700">{{ t('selection.width') }}
            <input v-model.number="selected.width" type="number" min="10" max="400" step="5" :class="[input, 'w-24']" />
          </label>
        </template>
        <template v-else>
          <input v-model="selected.text" type="text" :class="[input, 'w-full sm:w-96']" :aria-label="t('item.text')" />
          <UiSelect v-model="selected.size" :options="textSizes" class="w-28" />
        </template>
        <button type="button" class="ml-auto inline-flex items-center gap-1 font-medium text-red-600 hover:text-red-500" @click="removeItem(selected.id)">
          <TrashIcon class="size-4" /> {{ t('common.delete') }}
        </button>
      </div>

      <p v-if="exportError" class="bg-red-50 px-4 py-2 text-sm text-red-700">{{ exportError }}</p>
      <p v-if="saveFailed" class="bg-amber-50 px-4 py-2 text-sm text-amber-800">{{ t('save.failed') }}</p>

      <div class="min-h-0 flex-1 overflow-auto bg-gray-100 [--sheet-pad:0.75rem] sm:[--sheet-pad:2rem]" style="container-type: size">
        <div class="flex min-h-full min-w-full items-center justify-center p-(--sheet-pad)" style="width: max-content; min-width: 100%">
          <SheetCanvas ref="sheet" :zoom="zoom" @edit="id => (editorRequest = { mode: 'edit', id })" />
        </div>
      </div>
    </main>

    <!-- Phones: switch between the part and the sheet -->
    <nav class="flex border-t border-gray-200 bg-white md:hidden" :aria-label="t('nav.label')">
      <button
        v-for="tab in [{ id: 'part', icon: CubeIcon }, { id: 'sheet', icon: DocumentIcon }] as const"
        :key="tab.id"
        type="button"
        :class="[mobileTab === tab.id ? 'text-indigo-600' : 'text-gray-500', 'flex flex-1 flex-col items-center gap-0.5 py-2 text-xs font-medium']"
        :aria-current="mobileTab === tab.id ? 'page' : undefined"
        @click="mobileTab = tab.id"
      >
        <span class="relative">
          <component :is="tab.icon" class="size-6" />
          <span v-if="tab.id === 'sheet' && state.items.length" class="absolute -top-1 -right-2.5 rounded-full bg-indigo-600 px-1.5 text-[10px]/4 font-semibold text-white">{{ state.items.length }}</span>
        </span>
        {{ t(`nav.${tab.id}`) }}
      </button>
    </nav>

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
                    <DialogTitle class="text-base font-semibold text-gray-900">{{ t('toolbar.titleBlock') }}</DialogTitle>
                    <button type="button" :class="btnIcon" @click="titleOpen = false"><span class="sr-only">{{ t('common.close') }}</span><XMarkIcon class="size-5" /></button>
                  </div>
                  <div class="mt-6 space-y-5 px-6">
                    <div>
                      <label for="tb-title" :class="label">{{ t('titleBlock.titleLong') }}</label>
                      <input id="tb-title" v-model="state.titleBlock.title" type="text" :placeholder="state.fileName.replace(/\.stl$/i, '')" :class="[input, 'mt-2 w-full']" />
                    </div>
                    <div>
                      <label for="tb-project" :class="label">{{ t('titleBlock.project') }}</label>
                      <input id="tb-project" v-model="state.titleBlock.project" type="text" :class="[input, 'mt-2 w-full']" />
                    </div>
                    <div>
                      <label for="tb-author" :class="label">{{ t('titleBlock.author') }}</label>
                      <input id="tb-author" v-model="state.titleBlock.author" type="text" :class="[input, 'mt-2 w-full']" />
                    </div>
                    <div class="grid grid-cols-2 gap-4">
                      <div>
                        <label for="tb-date" :class="label">{{ t('titleBlock.date') }}</label>
                        <input id="tb-date" v-model="state.titleBlock.date" type="text" :class="[input, 'mt-2 w-full']" />
                      </div>
                      <div>
                        <label for="tb-scale" :class="label">{{ t('titleBlock.scale') }}</label>
                        <input id="tb-scale" v-model="state.titleBlock.scale" type="text" :placeholder="`${autoScale ?? t('titleBlock.multiple')} (${t('titleBlock.auto')})`" :class="[input, 'mt-2 w-full']" />
                      </div>
                    </div>
                    <div>
                      <label for="tb-material" :class="label">{{ t('titleBlock.material') }}</label>
                      <input id="tb-material" v-model="state.titleBlock.material" type="text" :placeholder="t('titleBlock.materialPlaceholder')" :class="[input, 'mt-2 w-full']" />
                    </div>
                  </div>
                </div>
              </DialogPanel>
            </TransitionChild>
          </div>
        </div>
      </Dialog>
    </TransitionRoot>

    <!-- Reset confirmation -->
    <TransitionRoot as="template" :show="resetOpen">
      <Dialog class="relative z-30" @close="resetOpen = false">
        <TransitionChild as="template" enter="ease-out duration-200" enter-from="opacity-0" enter-to="opacity-100" leave="ease-in duration-150" leave-from="opacity-100" leave-to="opacity-0">
          <div class="fixed inset-0 bg-gray-500/75 transition-opacity" />
        </TransitionChild>
        <div class="fixed inset-0 z-30 w-screen overflow-y-auto">
          <div class="flex min-h-full items-center justify-center p-4">
            <TransitionChild as="template" enter="ease-out duration-200" enter-from="opacity-0 scale-95" enter-to="opacity-100 scale-100" leave="ease-in duration-150" leave-from="opacity-100 scale-100" leave-to="opacity-0 scale-95">
              <DialogPanel class="relative w-full max-w-lg transform overflow-hidden rounded-lg bg-white px-4 pt-5 pb-4 text-left shadow-xl transition-all sm:p-6">
                <div class="sm:flex sm:items-start">
                  <div class="mx-auto flex size-12 shrink-0 items-center justify-center rounded-full bg-red-100 sm:mx-0 sm:size-10">
                    <ExclamationTriangleIcon class="size-6 text-red-600" aria-hidden="true" />
                  </div>
                  <div class="mt-3 text-center sm:mt-0 sm:ml-4 sm:text-left">
                    <DialogTitle as="h3" class="text-base font-semibold text-gray-900">{{ t('reset.title') }}</DialogTitle>
                    <p class="mt-2 text-sm text-gray-500">{{ t('reset.body') }}</p>
                  </div>
                </div>
                <div class="mt-5 sm:mt-4 sm:flex sm:flex-row-reverse">
                  <button type="button" class="inline-flex w-full justify-center rounded-md bg-red-600 px-3 py-2 text-sm font-semibold text-white shadow-xs hover:bg-red-500 sm:ml-3 sm:w-auto" @click="doReset">{{ t('reset.confirm') }}</button>
                  <button type="button" :class="[btnSecondary, 'mt-3 w-full sm:mt-0 sm:w-auto']" @click="resetOpen = false">{{ t('common.cancel') }}</button>
                </div>
              </DialogPanel>
            </TransitionChild>
          </div>
        </div>
      </Dialog>
    </TransitionRoot>
  </div>
</template>
